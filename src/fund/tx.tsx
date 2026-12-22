// Sending transactions from the wallet pages: switch the wallet to the site's
// network if needed, simulate first (so a call the contract would refuse
// never opens the wallet), pad the gas estimate, send, and wait. A toast shows
// each step in plain words (one toast per job, several can stack), keeps a
// link to every transaction the job sent, and a transaction still pending
// survives a reload.
// A Safe (any contract wallet) doesn't send straight away: the other signers
// approve it in Safe{Wallet} first, so the toast says so instead of waiting.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BaseError, TransactionReceiptNotFoundError, WaitForTransactionReceiptTimeoutError, erc20Abi, type Abi, type Address, type Chain, type Hash, type TransactionReceipt } from 'viem';
import { useAccount, useConfig, usePublicClient } from 'wagmi';
import { switchChain, writeContract } from 'wagmi/actions';
import { projectAbi, projectFactoryAbi } from './abi';
import { explain, isAllowanceRefusal } from './errors';
import { gasLimit } from './gas';
import { useRefreshProject } from './queries';
import { isUnreachable } from './stickyFallback';

export interface Call {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
  /** BNB to send, for the pool's fee on the payable upkeep calls (the excess is refunded). */
  value?: bigint;
}

interface Toast {
  id: number;
  label: string;
  status: 'switch' | 'wallet' | 'submitted' | 'confirmed' | 'failed' | 'safe' | 'unconfirmed';
  /** Every transaction the job has sent, in order. */
  hashes: Hash[];
  detail?: string;
  /** A confirmation that says something the reader has to see: it stays until closed. */
  keep?: boolean;
}

interface SendOptions {
  /** The project to re-read once it's confirmed. */
  project: Address;
  /** Formats token amounts in error messages. */
  amount?: (v: unknown) => string;
  /**
   * The call takes this much of a token: allow it first when the project
   * can't already. The call is checked before that, so a refusal for any
   * other reason shows without asking for an approval it would waste.
   */
  approve?: { token: Address; amount: bigint; label: string };
  /** The toast to show it in (from newToast), so a job of several transactions keeps one toast. */
  toast?: number;
  /** Said instead of the balance-and-allowance guess when the call fails without a reason (errors.ts explain). */
  noReason?: string;
}

/** Resolves with the receipt, or null when a Safe has queued it for its other signers. */
type Send = (label: string, call: Call, opts: SendOptions) => Promise<TransactionReceipt | null>;
/** Show what a run of transactions did, or why it stopped (in its toast, keeping its links). `keep` holds a success open until it's closed. */
type Note = (label: string, detail: string, failed?: boolean, toast?: number, keep?: boolean) => void;

const TxContext = createContext<{ send: Send; note: Note } | null>(null);

/** Calls that pay every due cycle first, and so cost more the longer the wallet waits (gas.ts). */
const PAYS_DUE_CYCLES = new Set(['payDue', 'payoffNext']);
const PENDING_KEY = 'fund-pending-tx';
/** At most this many toasts stack; the oldest go first. */
const MAX_TOASTS = 6;
/** The indexer takes a few seconds to catch up with a confirmed transaction. */
const INDEXER_LAG_MS = 6_000;
/**
 * How long a sent transaction is followed before the toast says it's still
 * unconfirmed (viem's default gives up after 3 minutes and calls it failed).
 * It may still go through after that, so it's never reported as failed, and a
 * reload follows it again.
 */
const CONFIRM_WAIT_MS = 10 * 60_000;
/**
 * A transaction the network still hasn't mined this long after it was sent
 * was dropped, for all practical purposes: a reload stops following it, so
 * its toast doesn't come back on every page for good.
 */
const GIVE_UP_MS = 24 * 60 * 60_000;
/**
 * An account that has delegated to a smart-account contract (EIP-7702, as
 * MetaMask's smart accounts do) has this code: 0xef0100 and the contract's
 * address. It still signs and sends like any other account, unlike a Safe.
 */
const DELEGATED_ACCOUNT = /^0xef0100[0-9a-f]{40}$/i;

let toastSeq = 0;
/** A toast for a job of one or more transactions: pass it to each send and to the closing note. */
export const newToast = () => ++toastSeq;

/** The wallet replaced the transaction before it was mined: cancelled it, or used its place for another. */
class Replaced extends Error {
  constructor(reason: 'cancelled' | 'replaced') {
    super(
      reason === 'cancelled'
        ? 'You cancelled it in your wallet before it was confirmed. Nothing was changed.'
        : 'Your wallet sent another transaction in its place, so this one never ran. Nothing was changed by it.',
    );
  }
}

/** Sent, but not confirmed within CONFIRM_WAIT_MS, or the network stopped answering meanwhile: it may still go through. */
class Unconfirmed extends Error {
  constructor() {
    super('It may still go through, so check it with the link before sending it again. Reloading this page follows it again.');
  }
}

/** Sent over GIVE_UP_MS ago and never mined: no longer followed. */
class Dropped extends Error {
  constructor() {
    super("The network hasn't confirmed it in a day, so it was most likely dropped and this page has stopped following it. Check it with the link before sending it again.");
  }
}

/** A sent transaction that reverted on chain, with its block so it can be replayed to say why. */
class Reverted extends Error {
  constructor(
    readonly blockNumber: bigint,
    readonly gasUsed: bigint,
  ) {
    super("The transaction didn't go through. Nothing was changed.");
  }
}

interface Pending {
  hash: Hash;
  label: string;
  project: Address;
  chainId: number;
  /** When it was sent (ms). Records from before this was kept have none, and count from the first reload that finds them. */
  sent?: number;
  /** The call, so a reload can replay it to say why it failed. Only the contracts this file knows the ABIs of. */
  call?: { abi: keyof typeof ABIS; address: Address; functionName: string; args: string; value?: string; account: Address };
}

/** The ABIs a pending call can be replayed with after a reload. */
const ABIS = { project: projectAbi, factory: projectFactoryAbi, token: erc20Abi } as const;
// Arguments go to browser storage as JSON, which has no bigint.
const packArgs = (args: readonly unknown[] = []) => JSON.stringify(args, (_, v) => (typeof v === 'bigint' ? { $big: v.toString() } : v));
const unpackArgs = (text: string): unknown[] => JSON.parse(text, (_, v) => (v && typeof v === 'object' && typeof v.$big === 'string' ? BigInt(v.$big) : v));
/** Amounts can't be formatted after a reload (the token isn't known here): a message that needs one gives way to the plain one. */
const noAmounts = (): string => {
  throw new Error('no amounts');
};

// Browser storage can be unavailable (private windows, blocked site data).
function readPending(): Pending | null {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
  } catch {
    return null;
  }
}
function writePending(p: Pending | null) {
  try {
    if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Only the reload resume is lost.
  }
}

export function TxProvider({ chain, children }: { chain: Chain; children: ReactNode }) {
  const config = useConfig();
  const client = usePublicClient();
  const { address, chainId } = useAccount();
  const refresh = useRefreshProject();
  const [toasts, setToasts] = useState<Toast[]>([]);
  // The action each job's toast belongs to (its approval step shows another label).
  const jobs = useRef(new Map<number, string>());
  const close = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  /** Show a step in a job's toast: a new toast goes on top, and a hash is added to its links. */
  const show = useCallback((id: number, label: string, status: Toast['status'], extra: { hash?: Hash; detail?: string; replaces?: Hash; keep?: boolean } = {}) => {
    setToasts((ts) => {
      const old = ts.find((t) => t.id === id);
      // A sped-up transaction is mined under a new hash: its link takes the old one's place.
      const hashes = (old?.hashes ?? []).filter((h) => h !== extra.replaces);
      const next: Toast = { id, label, status, detail: extra.detail, keep: extra.keep, hashes: extra.hash && !hashes.includes(extra.hash) ? [...hashes, extra.hash] : hashes };
      // Once an action goes through, its earlier failed tries have nothing left to say.
      const job = (t: Toast) => jobs.current.get(t.id) ?? t.label;
      const kept = status === 'confirmed' ? ts.filter((t) => t.id === id || t.status !== 'failed' || job(t) !== (jobs.current.get(id) ?? label)) : ts;
      return old ? kept.map((t) => (t.id === id ? next : t)) : [next, ...kept].slice(0, MAX_TOASTS);
    });
  }, []);
  // Contract wallets (Safes) by address, so each is looked up once.
  const contractWallets = useRef(new Map<string, boolean>());

  const finish = useCallback(
    async (id: number, label: string, hash: Hash, project: Address) => {
      show(id, label, 'submitted', { hash });
      // Its outcome is known (mined, or replaced in the wallet), so a reload has nothing left to follow.
      let settled = true;
      try {
        // The wallet can replace a pending transaction. The wait then returns the replacement's receipt.
        const replaced: { by?: { reason: 'cancelled' | 'replaced' | 'repriced'; hash: Hash } } = {};
        const receipt = await client!.waitForTransactionReceipt({
          hash,
          timeout: CONFIRM_WAIT_MS,
          onReplaced: (r) => {
            replaced.by = { reason: r.reason, hash: r.transaction.hash };
          },
        });
        if (replaced.by) {
          // Only a speed-up is still this transaction. A cancel (or anything else at its nonce) succeeded as something else.
          if (replaced.by.reason !== 'repriced') throw new Replaced(replaced.by.reason);
          show(id, label, 'submitted', { hash: replaced.by.hash, replaces: hash });
        }
        if (receipt.status !== 'success') throw new Reverted(receipt.blockNumber, receipt.gasUsed);
        show(id, label, 'confirmed');
        return receipt;
      } catch (e) {
        const lost = e instanceof BaseError && Boolean(e.walk(isUnreachable));
        if (!lost && !(e instanceof WaitForTransactionReceiptTimeoutError)) throw e;
        settled = false;
        throw new Unconfirmed();
      } finally {
        if (settled) writePending(null);
        refresh(project);
        // Again once the indexer has caught up, so lists and history show it.
        setTimeout(() => refresh(project, true), INDEXER_LAG_MS);
      }
    },
    [client, refresh, show],
  );

  // A transaction sent before a reload: show it until it confirms.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !client) return;
    resumed.current = true;
    const p = readPending();
    if (p && p.chainId === chain.id) {
      const id = newToast();
      const follow = async () => {
        if (!p.sent) writePending({ ...p, sent: Date.now() });
        else if (Date.now() - p.sent > GIVE_UP_MS) {
          // Mined after all? Then it is reported like any other. Only a clear "no receipt" ends it: a node that can't answer doesn't.
          const mined = await client.getTransactionReceipt({ hash: p.hash }).then(
            () => true,
            (e) => (e instanceof TransactionReceiptNotFoundError ? false : null),
          );
          if (mined === false) {
            writePending(null);
            throw new Dropped();
          }
        }
        return finish(id, p.label, p.hash, p.project);
      };
      follow().catch(async (e) => {
        let detail = explain(e);
        // Replayed at its block, a reverted transaction names the refusal, as it does without a reload (sendOne).
        if (e instanceof Reverted && p.call) {
          try {
            const c = p.call;
            await client.simulateContract({ address: c.address, abi: ABIS[c.abi] as Abi, functionName: c.functionName, args: unpackArgs(c.args), value: c.value ? BigInt(c.value) : undefined, account: c.account, blockNumber: e.blockNumber });
          } catch (why) {
            try {
              detail = `Nothing was changed. ${explain(why, noAmounts)}`;
            } catch {
              // The plain message stays.
            }
          }
        }
        show(id, p.label, e instanceof Unconfirmed || e instanceof Dropped ? 'unconfirmed' : 'failed', { detail, ...(e instanceof Replaced ? { replaces: p.hash } : { hash: p.hash }) });
      });
    }
  }, [client, chain.id, finish, show]);

  const sendOne = useCallback(
    async (id: number, label: string, call: Call, project: Address, amount?: (v: unknown) => string, noReason?: string) => {
      let hash: Hash | undefined;
      let gas = 0n;
      try {
        if (!address) throw new Error('Connect your wallet first.');
        if (chainId !== chain.id) {
          show(id, label, 'switch');
          await switchChain(config, { chainId: chain.id });
        }
        show(id, label, 'wallet');
        const request = { ...call, account: address };
        await client!.simulateContract(request);
        const estimate = await client!.estimateContractGas(request);
        gas = gasLimit(estimate, PAYS_DUE_CYCLES.has(call.functionName));
        if (!contractWallets.current.has(address)) {
          const code = await client!.getCode({ address });
          contractWallets.current.set(address, Boolean(code) && !DELEGATED_ACCOUNT.test(code!));
        }
        const safe = contractWallets.current.get(address);
        const sent = await writeContract(config, { ...request, chainId: chain.id, gas });
        if (safe) {
          // The hash is the Safe's own, not a network transaction yet. The
          // page re-reads the chain regularly, so it updates once it runs.
          show(id, label, 'safe');
          return null;
        }
        hash = sent;
        const abi = (Object.keys(ABIS) as (keyof typeof ABIS)[]).find((k) => ABIS[k] === call.abi);
        writePending({
          hash,
          label,
          project,
          chainId: chain.id,
          sent: Date.now(),
          ...(abi ? { call: { abi, address: call.address, functionName: call.functionName, args: packArgs(call.args), value: call.value?.toString(), account: address } } : {}),
        });
        return await finish(id, label, hash, project);
      } catch (e) {
        let detail = explain(e, amount, noReason);
        // Replayed at its block, a reverted transaction names the refusal (a cycle came due while the wallet waited, say).
        if (e instanceof Reverted && address) {
          try {
            await client!.simulateContract({ ...call, account: address, blockNumber: e.blockNumber });
            // It would succeed now, so it ran out of gas: it had more to do by the time it ran.
            if (gas && e.gasUsed * 100n >= gas * 97n)
              detail = 'Nothing was changed. More had come due by the time your wallet sent it, so it needed more gas than it was given. Try again.';
          } catch (why) {
            detail = `Nothing was changed. ${explain(why, amount, noReason)}`;
          }
        }
        // Not confirmed in time isn't a failure: it may still go through, and the job stops rather than send more.
        if (e instanceof Unconfirmed) show(id, label, 'unconfirmed', { detail: e.message });
        // A replaced transaction's hash never reaches the chain, so its link goes.
        else show(id, label, 'failed', { detail, ...(e instanceof Replaced ? { replaces: hash } : { hash }) });
        throw e;
      }
    },
    [address, chainId, chain.id, config, client, finish, show],
  );

  const send = useCallback<Send>(
    async (label, call, { project, amount, approve, toast, noReason }) => {
      const id = toast ?? newToast();
      jobs.current.set(id, label);
      if (approve && address) {
        const [allowance, balance] = await Promise.all([
          client!.readContract({ address: approve.token, abi: erc20Abi, functionName: 'allowance', args: [address, call.address] }),
          client!.readContract({ address: approve.token, abi: erc20Abi, functionName: 'balanceOf', args: [address] }),
        ]).catch((e) => {
          show(id, label, 'failed', { detail: explain(e, amount) });
          throw e;
        });
        // Short of the token, the call fails like a missing approval would: say so instead of asking for one.
        if (balance < approve.amount) {
          const fmt = amount ?? String;
          const detail = `This wallet has ${fmt(balance)}; this needs ${fmt(approve.amount)}.`;
          show(id, label, 'failed', { detail });
          throw new Error(detail);
        }
        if (allowance < approve.amount) {
          try {
            await client!.simulateContract({ ...call, account: address });
          } catch (e) {
            if (!isAllowanceRefusal(e)) {
              show(id, label, 'failed', { detail: explain(e, amount, noReason) });
              throw e;
            }
          }
          const approved = await sendOne(id, approve.label, { address: approve.token, abi: erc20Abi, functionName: 'approve', args: [call.address, approve.amount] }, project, amount);
          // A Safe queues the approval for its signers; the call waits until it has run.
          if (!approved) return null;
        }
      }
      return sendOne(id, label, call, project, amount, noReason);
    },
    [address, client, sendOne, show],
  );

  const note = useCallback<Note>((label, detail, failed, toast, keep) => show(toast ?? newToast(), label, failed ? 'failed' : 'confirmed', { detail, keep }), [show]);

  return (
    <TxContext.Provider value={{ send, note }}>
      {children}
      {createPortal(
        <div className="fund-toast-region" role="status" aria-live="polite">
          {toasts.map((t) => (
            <TxToast key={t.id} toast={t} chain={chain} onClose={close} />
          ))}
        </div>,
        document.body,
      )}
    </TxContext.Provider>
  );
}

export function useSend(): Send {
  const ctx = useContext(TxContext);
  if (!ctx) throw new Error('useSend outside TxProvider');
  return ctx.send;
}

export function useTxNote(): Note {
  const ctx = useContext(TxContext);
  if (!ctx) throw new Error('useTxNote outside TxProvider');
  return ctx.note;
}

const STATUS_TEXT: Record<Exclude<Toast['status'], 'switch'>, string> = {
  wallet: 'Confirm in your wallet…',
  submitted: 'Sent. Waiting for the network to confirm it…',
  confirmed: 'Confirmed.',
  failed: "Didn't go through.",
  unconfirmed: 'Not confirmed yet.',
  safe: 'Sent to your Safe. The other signers need to approve it in Safe{Wallet}. This page updates once it runs.',
};

function TxToast({ toast, chain, onClose }: { toast: Toast; chain: Chain; onClose: (id: number) => void }) {
  // Confirmations clear themselves; failures and Safe notices stay until closed.
  useEffect(() => {
    if (toast.status !== 'confirmed' || toast.keep) return;
    const t = setTimeout(() => onClose(toast.id), 8000);
    return () => clearTimeout(t);
  }, [toast, onClose]);

  const explorer = chain.blockExplorers?.default;
  const status = toast.status === 'switch' ? `Switch your wallet to ${chain.name}…` : STATUS_TEXT[toast.status];
  return (
    <div className={`fund-toast fund-toast-${toast.status}`}>
      <div>
        <strong>{toast.label}</strong>
        <p>
          {status}
          {toast.detail && ` ${toast.detail}`}
        </p>
        {explorer && toast.hashes.length > 0 && (
          <span className="fund-toast-links">
            {toast.hashes.length === 1 ? (
              <a href={`${explorer.url}/tx/${toast.hashes[0]}`} target="_blank" rel="noopener">
                View on {explorer.name}
              </a>
            ) : (
              <>
                On {explorer.name}:
                {toast.hashes.map((h, i) => (
                  <a key={h} href={`${explorer.url}/tx/${h}`} target="_blank" rel="noopener">
                    transaction {i + 1}
                  </a>
                ))}
              </>
            )}
          </span>
        )}
      </div>
      {toast.status !== 'wallet' && toast.status !== 'switch' && (
        <button type="button" className="fund-toast-close" aria-label="Close" onClick={() => onClose(toast.id)}>
          ×
        </button>
      )}
    </div>
  );
}
