// Investor wallets on a project's manage pages (wallets.ts): the wallets the
// connected address owns on the site's WalletFactory, with what each holds
// and has invested here, and the steps a company runs for an investor it
// holds funds for: create the wallet, approve it, deposit from it, and pay
// money on from it. Only this site's trusted owners, addresses the
// factory lets create wallets, and addresses that already own one see the
// page (Manage.tsx). Investors who come on
// their own are unaffected: they invest from their own wallet as before.
import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { encodeFunctionData, erc20Abi, isAddress, parseEventLogs, zeroAddress, type Address } from 'viem';
import { usePublicClient } from 'wagmi';
import { projectAbi } from '../abi';
import { CLASS_NAMES, formatRate } from '../format';
import { same, useWallet } from '../queries';
import { FACTORY_REFUSED, MAX_WALLETS, WALLET_REFUSED, predictQuery, saltFor, useOwnedWallets, useWalletLabels, walletCallAbi, walletFactoryAbi, walletRowsQuery } from '../wallets';
import { count } from './actions';
import { ActionButton, Addr, AmountInput, Badge, Callout, Card, Empty, Field, Skeleton, TipButton, TipLink, checkAmount, notAWallet } from './ui';
import { useV } from './view';

/** Wallets shown before "Show more". */
const PAGE = 50;

type Mode = 'approve' | 'fund' | 'deposit' | 'payout' | 'reference';
interface Row {
  wallet: Address;
  class: number;
  balance: bigint;
}

const HELP = {
  find: 'Type a whole reference and its wallet is found in any browser: the address is worked out from it. Capitals count, so it is also tried in all capitals and in all lower case. Part of a reference, or a name, finds only the wallets named in this browser. An address, or part of one, always works.',
  page: 'A wallet here is a small contract that holds one investor’s funds. Your connected address owns it and is the only one that can move what is in it. The project treats it like any other investor: it is approved, deposits, and is paid interest and principal.',
  reference: 'A code from your own records, such as INV-0001. The wallet’s address is worked out from it, so the same code always gives the same wallet, and it can’t be changed afterwards. It also becomes the wallet’s name in this browser, which you can change. Don’t use a person’s name.',
  name: 'What this browser calls the wallet. It starts as the reference the wallet was created from. Changing it sends nothing and changes nothing about the wallet. It is saved in this browser only.',
};

export function Wallets() {
  const v = useV();
  const client = usePublicClient();
  const factory = v.walletFactory;
  const owned = useOwnedWallets(factory, v.account, v.listing.project);
  const wallets = owned.data?.wallets ?? [];
  const rows = useQuery(walletRowsQuery(client, v.listing.project, v.token.address, wallets));
  const { labelOf, save } = useWalletLabels(v.chain.id, factory);
  const [open, setOpen] = useState<{ wallet: Address; mode: Mode } | null>(null);
  const [find, setFind] = useState('');
  const [limit, setLimit] = useState(PAGE);
  // A reference typed in full finds its wallet in any browser: the address is worked out from it.
  const typed = find.trim();
  // Capitals count in a reference, so the text is also tried in all capitals and in all lower case.
  const tries = typed.length > 64 || isAddress(typed) ? [] : [...new Set([typed, typed.toUpperCase(), typed.toLowerCase()])].filter(Boolean);
  const made = useQueries({ queries: tries.map((t) => predictQuery(client, factory, v.account, t)) });

  if (!factory) return null;
  if (!v.account)
    return (
      <Card title="Investor wallets" help={HELP.page}>
        <Empty title="Connect the owner’s wallet">Investor wallets belong to the address that owns them. Connect it to see and use them.</Empty>
      </Card>
    );

  const invested = (w: Address) => v.deposits.filter((d) => !d.repaid && same(d.investor, w)).reduce((t, d) => t + d.principal, 0n);
  const toggle = (wallet: Address, mode: Mode) => setOpen(open && same(open.wallet, wallet) && open.mode === mode ? null : { wallet, mode });
  const close = () => setOpen(null);
  const all = rows.data ?? [];
  const q = find.trim().toLowerCase();
  const hit = tries.map((t, i) => ({ ref: t, row: made[i]?.data ? all.find((r) => same(r.wallet, made[i].data!.address)) : undefined })).find((h) => h.row);
  const exact = hit?.row ?? null;
  // The reference as it was entered at creation, which may differ from what was typed in capitals only.
  const ref = hit?.ref ?? typed;
  const checking = made.some((m) => m.isFetching);
  const partial = q ? all.filter((r) => r.wallet.toLowerCase().includes(q) || (labelOf(r.wallet) ?? '').toLowerCase().includes(q)) : all;
  const shown = exact ? [exact, ...partial.filter((r) => !same(r.wallet, exact.wallet))] : partial;
  const exactNamed = exact ? labelOf(exact.wallet) : null;
  const more = (owned.data?.count ?? 0n) - BigInt(wallets.length);
  const raising = !v.s.closed && !v.s.filled && !v.s.killed && !v.s.paused;
  // A long list is shown a page at a time; the filter searches all of it.
  const page = shown.slice(0, limit);

  return (
    <div className="mg-stack">
      <CreateWallet canCreate={owned.data?.canCreate ?? false} loading={owned.isPending} failed={owned.isError} wallets={wallets} labelOf={labelOf} save={save} />

      <Card
        title="Your investor wallets"
        help={HELP.page}
        subtitle={`Wallets owned by the connected address. Balances and investments shown are for this project and its ${v.token.symbol}.`}
        flush
      >
        {owned.isPending || (wallets.length > 0 && rows.isPending) ? (
          <div className="mg-pad">
            <Skeleton />
          </div>
        ) : owned.isError || rows.isError ? (
          <div className="mg-pad">
            <Callout tone="warn">The wallets couldn't be read from the network. It retries on its own; reload the page if this stays.</Callout>
          </div>
        ) : !wallets.length ? (
          <Empty title="No investor wallets yet">Create the first one above. Each investor you hold funds for gets a wallet of their own.</Empty>
        ) : (
          <>
            {more > 0n && (
              <div className="mg-pad">
                <Callout tone="warn">
                  Showing the first {String(MAX_WALLETS)} of {String(owned.data!.count)} wallets. The rest still work, but aren't listed here.
                </Callout>
              </div>
            )}
            <div className="mg-pad">
              <Field
                label="Find a wallet"
                help={HELP.find}
                hint={
                  !q
                    ? 'Type a reference, a name or an address.'
                    : exact
                      ? `${ref === typed ? '' : 'Found with other capitals. '}${ref} is the reference ${exactNamed ? `${exactNamed === ref ? 'and name ' : ''}of the first wallet below` : 'the first wallet below was created from'}.${shown.length > 1 ? ` ${shown.length} of ${all.length} shown.` : ''}`
                      : `${shown.length} of ${all.length} shown.`
                }
              >
                {(id, d) => <input id={id} aria-describedby={d} className="mg-input" type="search" value={find} onChange={(e) => { setFind(e.target.value); setLimit(PAGE); }} placeholder="INV-0001, a name, or 0x…" autoComplete="off" spellCheck={false} />}
              </Field>
              {exact && exactNamed !== ref && (
                <div className="mg-wallet-find-act">
                  <TipButton tip="Saves this reference as the wallet’s name in this browser. Nothing is sent." className="mg-btn mg-quiet mg-small" onClick={() => save(exact.wallet, ref)}>
                    {exactNamed ? 'Rename' : 'Name'} it {ref.length > 24 ? `${ref.slice(0, 24)}…` : ref}
                  </TipButton>
                  {exactNamed && <span className="mg-muted mg-small-text">Now named {exactNamed}.</span>}
                </div>
              )}
            </div>
            {shown.length === 0 ? (
              <Empty title="No wallet matches">
                {checking ? 'Checking whether that is a wallet’s reference…' : 'Part of a reference only finds wallets named in this browser. Type the whole reference to find its wallet anywhere. A reference in mixed capitals, such as Inv-0001, has to be typed exactly.'}
              </Empty>
            ) : (
              <ul className="mg-wallets">
                {page.map((r) => {
                  const label = labelOf(r.wallet);
                  const here = invested(r.wallet);
                  const mode = open && same(open.wallet, r.wallet) ? open.mode : null;
                  // The step this wallet is waiting for is the filled button.
                  const next: Mode | null = !raising ? (r.balance > 0n ? 'payout' : null) : r.class === 0 ? 'approve' : r.balance > 0n ? 'deposit' : 'fund';
                  const act = (m: Mode, text: string, tip: string) => (
                    <TipButton tip={tip} className={`mg-btn mg-small${m === next ? '' : ' mg-quiet'}`} onClick={() => toggle(r.wallet, m)}>
                      {text}
                    </TipButton>
                  );
                  return (
                    <li key={r.wallet} className="mg-wallet">
                      <div className="mg-wallet-id">
                        <span className="mg-wallet-name">
                          {label ? <strong>{label}</strong> : <span className="mg-muted">No name in this browser</span>}
                          <TipButton tip="Changes the name this browser shows for this wallet. Nothing is sent, and the wallet’s address stays the same." className="mg-link mg-small-text" onClick={() => toggle(r.wallet, 'reference')}>
                            {label ? 'Rename' : 'Add a name'}
                          </TipButton>
                        </span>
                        <span className="mg-wallet-meta">
                          <Addr a={r.wallet} />
                          {r.class === 0 ? <Badge tone="warn">Not approved here</Badge> : <Badge tone="ok">{CLASS_NAMES[r.class]} investor</Badge>}
                        </span>
                      </div>
                      <dl className="mg-wallet-figs">
                        <div>
                          <dt>In the wallet</dt>
                          <dd className="mg-num">{v.amount(r.balance)}</dd>
                        </div>
                        <div>
                          <dt>Invested here</dt>
                          <dd className="mg-num">
                            {here > 0n ? (
                              <TipLink className="mg-link" tip="Opens this wallet’s deposits and payment history." href={`#${v.listing.project}/investors/${r.wallet}`}>
                                {v.amount(here, 0)}
                              </TipLink>
                            ) : (
                              <span className="mg-muted">Nothing yet</span>
                            )}
                          </dd>
                        </div>
                      </dl>
                      <div className="mg-wallet-actions">
                        {r.class === 0 && act('approve', 'Approve', 'Approves this wallet as an investor on this project.')}
                        {act('fund', 'Add funds', `Sends ${v.token.symbol} from the connected address to this wallet, ready to deposit.`)}
                        {act('deposit', 'Deposit', 'Deposits funds the wallet holds into this project.')}
                        {act('payout', 'Pay out', 'Sends funds the wallet holds to another address, such as the investor’s own.')}
                      </div>
                      {mode && (
                        <Opened key={mode}>
                          {mode === 'approve' && <Approve row={r} label={label} onDone={close} />}
                          {mode === 'fund' && <AddMoney row={r} label={label} onDone={close} />}
                          {mode === 'deposit' && <Deposit row={r} label={label} onDone={close} />}
                          {mode === 'payout' && <PayOut row={r} label={label} onDone={close} />}
                          {mode === 'reference' && <Reference row={r} initial={label ?? ''} save={save} onDone={close} />}
                        </Opened>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {shown.length > page.length && (
              <div className="mg-pad mg-wallet-more">
                <TipButton tip="Shows the next wallets in the list." className="mg-btn mg-quiet mg-small" onClick={() => setLimit(limit + PAGE)}>
                  Show {Math.min(PAGE, shown.length - page.length)} more
                </TipButton>
                <span className="mg-muted mg-small-text">
                  {page.length} of {shown.length} shown
                </span>
              </div>
            )}
          </>
        )}
      </Card>
      <p className="mg-muted mg-small-text">
        Whoever controls the connected address controls every wallet listed here. A wallet’s name is kept in this browser only: keep your own record of which reference, or address, belongs to which investor.
      </p>
    </div>
  );
}

/** A wallet's open form, brought into view when it opens. */
function Opened({ children }: { children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    el.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, []);
  return (
    <div ref={el} className="mg-wallet-form">
      {children}
    </div>
  );
}

/**
 * Says whether an address is one of the connected address's investor wallets,
 * for the pages that list investors: "Investor wallet INV-0001", or null.
 */
export function useInvestorWalletName() {
  const v = useV();
  const owned = useOwnedWallets(v.walletFactory, v.account, v.listing.project);
  const { labelOf } = useWalletLabels(v.chain.id, v.walletFactory);
  const mine = v.walletFactory ? (owned.data?.wallets ?? []) : [];
  return (a: string) => (mine.some((w) => same(w, a)) ? `Your investor wallet${labelOf(a) ? ` ${labelOf(a)}` : ''}` : null);
}

/** "INV-0001 (0x12ab…cdef)", or the address alone. */
const named = (label: string | null, wallet: Address) => (label ? `${label} (${wallet.slice(0, 6)}…${wallet.slice(-4)})` : `${wallet.slice(0, 6)}…${wallet.slice(-4)}`);

function CreateWallet({
  canCreate,
  loading,
  failed,
  wallets,
  labelOf,
  save,
}: {
  canCreate: boolean;
  loading: boolean;
  failed: boolean;
  wallets: readonly Address[];
  labelOf: (wallet: string) => string | null;
  save: (wallet: Address, reference: string) => void;
}) {
  const v = useV();
  const client = usePublicClient();
  const [reference, setReference] = useState('');
  const ref = reference.trim();
  const tooLong = ref.length > 64;
  const predicted = useQuery(predictQuery(client, v.walletFactory, v.account, tooLong ? '' : ref));
  const at = predicted.data?.address;
  const exists = predicted.data?.exists === true;
  // A wallet made from this reference on another computer: it can be labelled here without sending anything.
  const mine = exists && at ? wallets.some((w) => same(w, at)) : false;
  const unlabelled = mine && at ? labelOf(at) !== ref : false;
  const existsText = !exists
    ? undefined
    : mine
      ? unlabelled
        ? 'You already own the wallet this reference makes. It can be given this name here, without creating anything.'
        : 'You already own a wallet with this reference. It is in the list below.'
      : 'The wallet this reference makes exists already, and the connected address doesn’t own it now. Use another reference.';
  const noRole = 'This address can’t create investor wallets yet: the wallet factory’s admin has to give it the creator role.';
  const reason = !ref
    ? 'Enter a reference.'
    : tooLong
      ? 'Use 64 characters or fewer.'
      : exists
        ? 'A wallet with this reference already exists.'
        : predicted.isError
          ? 'The wallet’s address couldn’t be worked out from the network. Check your connection and try again.'
          : !predicted.data
            ? 'Working out the wallet’s address…'
            : loading
              ? 'Checking whether this address may create wallets…'
              : !canCreate
                ? noRole
                : undefined;
  return (
    <Card title="Create an investor wallet" subtitle="One wallet for each investor you hold funds for. The connected address becomes its owner.">
      {!loading && !failed && !canCreate && (
        <Callout tone="warn" title="This address can’t create wallets yet">
          The wallet factory only lets approved addresses create wallets. Ask its admin to give <span className="mg-mono mg-break">{v.account}</span> the creator role. Wallets you already own can still be used.
        </Callout>
      )}
      <div className="mg-form">
        <Field
          label="Reference"
          help={HELP.reference}
          error={tooLong ? 'Use 64 characters or fewer.' : existsText}
          hint={
            at && !exists ? (
              <>
                Its address will be <span className="mg-mono mg-break">{at}</span>. It can be approved, and sent funds, before it is created.
              </>
            ) : (
              'A code from your own records, such as INV-0001. Not a person’s name. Capital letters count: inv-0001 is a different wallet.'
            )
          }
        >
          {(id, d) => <input id={id} aria-describedby={d} className="mg-input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="INV-0001" autoComplete="off" spellCheck={false} />}
        </Field>
        {unlabelled && at ? (
          <div className="mg-row-wrap">
            <button
              type="button"
              className="mg-btn"
              onClick={() => {
                save(at, ref);
                setReference('');
              }}
            >
              Name it {ref.length > 24 ? `${ref.slice(0, 24)}…` : ref}
            </button>
            <span className="mg-muted mg-small-text">Saved in this browser only. Nothing is sent.</span>
          </div>
        ) : (
          <ActionButton
            title="Create an investor wallet"
            tip="Creates a wallet owned by the connected address. Its address is shown under the field once you enter a reference."
            disabled={Boolean(reason)}
            reason={reason}
            run={async (ctx) => {
              const wallet = at!;
              // Saved first: a Safe only queues the transaction, and the wallet appears once its signers run it.
              save(wallet, ref);
              await ctx.send('Create the wallet', { address: v.walletFactory!, abi: walletFactoryAbi, functionName: 'createWalletDeterministic', args: [v.account!, saltFor(ref)] }, { noReason: FACTORY_REFUSED });
              ctx.done(`Wallet ${ref} created at ${wallet}. It is in the list below.`);
            }}
            onDone={() => setReference('')}
          >
            Create wallet
          </ActionButton>
        )}
      </div>
      <div className="mg-or">
        <p className="mg-muted mg-small-text">
          Or create one without a reference. Its address is only known once it is created, and can’t be worked out again from your records: note it down. You can still give it a name to show in this browser afterwards.
        </p>
        <ActionButton
          title="Create an investor wallet without a reference"
          tip="Creates a wallet owned by the connected address. The wallet factory picks its address."
          quiet
          small
          disabled={loading || !canCreate}
          reason={loading ? undefined : !canCreate ? 'Needs the creator role.' : undefined}
          run={async (ctx) => {
            const rc = await ctx.send('Create the wallet', { address: v.walletFactory!, abi: walletFactoryAbi, functionName: 'createWallet', args: [v.account!] }, { noReason: FACTORY_REFUSED });
            const made = parseEventLogs({ abi: walletFactoryAbi, eventName: 'WalletCreated', logs: rc.logs }).find((l) => same(l.address, v.walletFactory!));
            ctx.done(made ? `Wallet created at ${made.args.wallet}. Note the address: it is in the list below.` : 'Wallet created. It is in the list below.');
          }}
        >
          Create without a reference
        </ActionButton>
      </div>
    </Card>
  );
}

function Approve({ row, label, onDone }: { row: Row; label: string | null; onDone: () => void }) {
  const v = useV();
  const [cls, setCls] = useState(1);
  return (
    <div className="mg-subpanel">
      <h3>Approve {named(label, row.wallet)}</h3>
      <div className="mg-form-row">
        <Field label="Investor type" hint={v.twoClasses ? `US ${formatRate(v.config.usInterestRate)} · International ${formatRate(v.config.globalInterestRate)} per cycle` : `${formatRate(v.config.usInterestRate)} per cycle`}>
          {(id, d) => (
            <select id={id} aria-describedby={d} className="mg-input" value={cls} onChange={(e) => setCls(Number(e.target.value))}>
              <option value={1}>US</option>
              {v.twoClasses && <option value={2}>International</option>}
            </select>
          )}
        </Field>
      </div>
      <div className="mg-row-wrap">
        <ActionButton
          title="Approve the investor wallet"
          tip="Adds this wallet to the project’s allowlist, so it can deposit."
          need="MANAGER_ROLE"
          run={async (ctx) => {
            await ctx.send('Approve the investor wallet', { functionName: 'setInvestor', args: [row.wallet, cls, zeroAddress] });
            ctx.done(`Approved as ${CLASS_NAMES[cls]}.`);
          }}
          onDone={onDone}
        >
          Approve
        </ActionButton>
        <TipButton tip="Closes this form." onClick={onDone}>
          Cancel
        </TipButton>
      </div>
    </div>
  );
}

function AddMoney({ row, label, onDone }: { row: Row; label: string | null; onDone: () => void }) {
  const v = useV();
  const [text, setText] = useState('');
  const mine = useWallet(v.listing.project, v.token.address, v.account);
  const have = mine.data?.balance;
  const [amount, error] = checkAmount(v, text, { max: have, maxLabel: 'the connected address holds' });
  const reason = have === 0n ? `The connected address holds no ${v.token.symbol}.` : error ? 'Fix the amount above.' : !amount ? 'Enter an amount.' : undefined;
  return (
    <div className="mg-subpanel">
      <h3>Add funds to {named(label, row.wallet)}</h3>
      <div className="mg-form-row">
        <Field label="Amount" error={error} hint={have === undefined ? undefined : `Sent from the connected address, which holds ${v.amount(have)}. It stays in the wallet until you deposit it.`}>
          {(id, d) => <AmountInput id={id} describedBy={d} value={text} onChange={setText} max={have} />}
        </Field>
      </div>
      <div className="mg-row-wrap">
        <ActionButton
          title="Add funds to the investor wallet"
          tip={`Sends the amount of ${v.token.symbol} from the connected address to this wallet.`}
          disabled={Boolean(reason)}
          reason={reason}
          run={async (ctx) => {
            await ctx.send('Send to the wallet', { address: v.token.address, abi: erc20Abi, functionName: 'transfer', args: [row.wallet, amount!] }, { noReason: `The ${v.token.symbol} couldn’t be sent. Check that the connected address holds the amount.` });
            ctx.done(`Sent ${v.amount(amount!)} to the wallet. Deposit it next.`);
          }}
          onDone={onDone}
        >
          Add funds
        </ActionButton>
        <TipButton tip="Closes this form." onClick={onDone}>
          Cancel
        </TipButton>
      </div>
    </div>
  );
}

function Deposit({ row, label, onDone }: { row: Row; label: string | null; onDone: () => void }) {
  const v = useV();
  const [text, setText] = useState('');
  const s = v.s;
  const open = !s.closed && !s.filled && !s.killed && !s.paused;
  const remaining = s.raiseCap - s.totalRaised;
  // The contract takes less than the minimum only when it completes the raise.
  const min = remaining < v.config.minDeposit ? remaining : v.config.minDeposit;
  const max = row.balance < remaining ? row.balance : remaining;
  const [amount, error] = checkAmount(v, text, { min, max, maxLabel: row.balance < remaining ? 'the wallet holds' : 'is left to raise' });
  const project = v.listing.project;
  const reason = !open
    ? "Deposits aren't accepted right now."
    : row.class === 0
      ? 'Approve this wallet as an investor first.'
      : row.balance === 0n
        ? `The wallet holds no ${v.token.symbol}. Send it the amount to deposit first.`
        : error
          ? 'Fix the amount above.'
          : !amount
            ? 'Enter an amount.'
            : undefined;
  return (
    <div className="mg-subpanel">
      <h3>Deposit from {named(label, row.wallet)}</h3>
      {!open && <Callout tone="warn">Deposits aren't accepted right now (the raise is closed, filled, paused or stopped).</Callout>}
      <div className="mg-form-row">
        <Field label="Amount" error={error} hint={`The wallet holds ${v.amount(row.balance)}. ${row.class === 0 ? 'It isn’t approved as an investor on this project yet.' : `It invests as ${row.class === 2 ? 'an' : 'a'} ${CLASS_NAMES[row.class]} investor.`}`}>
          {(id, d) => <AmountInput id={id} describedBy={d} value={text} onChange={setText} max={max} />}
        </Field>
      </div>
      <div className="mg-row-wrap">
        <ActionButton
          title="Deposit from the investor wallet"
          tip="The wallet allows the amount, deposits it and clears what it allowed, in one transaction. The wallet is recorded as the investor."
          disabled={Boolean(reason)}
          reason={reason}
          run={async (ctx) => {
            const token = v.token.address;
            const rc = await ctx.send('Deposit from the wallet', {
              address: row.wallet,
              abi: walletCallAbi,
              functionName: 'executeBatch',
              args: [
                [token, project, token],
                [0n, 0n, 0n],
                [
                  encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [project, amount!] }),
                  encodeFunctionData({ abi: projectAbi, functionName: 'deposit', args: [amount!] }),
                  encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [project, 0n] }),
                ],
              ],
            }, { noReason: WALLET_REFUSED });
            const taken = count(rc, v, 'DepositRecorded').total;
            ctx.done(taken < amount! ? `Deposited ${v.amount(taken)}: that filled the raise. The other ${v.amount(amount! - taken)} stayed in the wallet.` : `Deposited ${v.amount(taken)} from the wallet.`);
          }}
          onDone={onDone}
        >
          Deposit
        </ActionButton>
        <TipButton tip="Closes this form." onClick={onDone}>
          Cancel
        </TipButton>
      </div>
    </div>
  );
}

const toOk0 = (dest: string, off: string | undefined) => isAddress(dest) && !off;

function PayOut({ row, label, onDone }: { row: Row; label: string | null; onDone: () => void }) {
  const v = useV();
  const walletName = useInvestorWalletName();
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [amount, error] = checkAmount(v, text, { max: row.balance, maxLabel: 'the wallet holds' });
  const dest = to.trim();
  const toOff = notAWallet(v, to) ?? (isAddress(dest) && same(dest, row.wallet) ? "That's this wallet's own address." : isAddress(dest) && same(dest, zeroAddress) ? "That's the empty address: funds sent there are lost." : undefined);
  // Paying one investor's wallet from another's is allowed, but it is more often a slip than meant.
  const other = toOk0(dest, toOff) ? walletName(dest) : null;
  const toOk = toOk0(dest, toOff);
  const reason = row.balance === 0n ? `The wallet holds no ${v.token.symbol}.` : !toOk ? (toOff ?? 'Enter the address to pay.') : error ? 'Fix the amount above.' : !amount ? 'Enter an amount.' : undefined;
  return (
    <div className="mg-subpanel">
      <h3>Pay out from {named(label, row.wallet)}</h3>
      <div className="mg-form-row">
        <Field label="Pay to" error={toOff ?? (dest && !isAddress(dest) ? "That isn't a wallet address." : undefined)} hint={other ? `That's another investor wallet: ${other.replace(/^Your/, 'your')}. Check this is meant.` : "The investor's own address, or wherever this funds is going."}>
          {(id, d) => <input id={id} aria-describedby={d} className="mg-input mg-mono" value={to} onChange={(e) => setTo(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck={false} />}
        </Field>
        <Field label="Amount" error={error} hint={`The wallet holds ${v.amount(row.balance)}.`}>
          {(id, d) => <AmountInput id={id} describedBy={d} value={text} onChange={setText} max={row.balance} />}
        </Field>
      </div>
      <div className="mg-row-wrap">
        <ActionButton
          title="Pay out from the investor wallet"
          tip="Sends the amount from the wallet to the address above."
          disabled={Boolean(reason)}
          reason={reason}
          confirm={{
            label: 'Pay out',
            body: (
              <p>
                <strong>{amount ? v.amount(amount) : ''}</strong> leaves {named(label, row.wallet)} for <strong className="mg-mono mg-break">{dest}</strong>. A payment to the wrong address can't be taken back.
                {other ? ` This address is another investor wallet (${other.replace(/^Your/, 'your')}).` : ''}
              </p>
            ),
          }}
          run={async (ctx) => {
            await ctx.send('Pay out from the wallet', { address: row.wallet, abi: walletCallAbi, functionName: 'transferToken', args: [v.token.address, dest as Address, amount!] }, { noReason: WALLET_REFUSED });
            ctx.done(`Paid ${v.amount(amount!)} to ${dest.slice(0, 6)}…${dest.slice(-4)}.`);
          }}
          onDone={onDone}
        >
          Pay out
        </ActionButton>
        <TipButton tip="Closes this form." onClick={onDone}>
          Cancel
        </TipButton>
      </div>
    </div>
  );
}

function Reference({ row, initial, save, onDone }: { row: Row; initial: string; save: (wallet: Address, reference: string) => void; onDone: () => void }) {
  const v = useV();
  const client = usePublicClient();
  const [text, setText] = useState(initial);
  const made = useQuery(predictQuery(client, v.walletFactory, v.account, text));
  const hint = !text.trim()
    ? 'Shown in this browser only. Leave it empty to remove it.'
    : !made.data
      ? 'Shown in this browser only.'
      : same(made.data.address, row.wallet)
        ? 'This is also the reference this wallet was created from.'
        : 'Shown in this browser only. It isn’t the reference this wallet was created from: on another computer, find the wallet by that reference or by its address.';
  return (
    <div className="mg-subpanel">
      <h3>
        Name for <span className="mg-mono">{`${row.wallet.slice(0, 6)}…${row.wallet.slice(-4)}`}</span>
      </h3>
      <div className="mg-form-row">
        <Field label="Name" help={HELP.name} hint={hint}>
          {(id, d) => <input id={id} aria-describedby={d} className="mg-input" value={text} maxLength={64} onChange={(e) => setText(e.target.value)} placeholder="INV-0001" autoComplete="off" spellCheck={false} />}
        </Field>
      </div>
      <div className="mg-row-wrap">
        <button
          type="button"
          className="mg-btn mg-small"
          onClick={() => {
            save(row.wallet, text);
            onDone();
          }}
        >
          Save
        </button>
        <TipButton tip="Closes this form." onClick={onDone}>
          Cancel
        </TipButton>
      </div>
    </div>
  );
}
