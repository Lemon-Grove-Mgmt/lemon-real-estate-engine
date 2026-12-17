// Investor wallets on a project's manage pages (wallets.ts): the wallets the
// connected address owns on the site's WalletFactory, with what each holds
// and has invested here, and the steps a company runs for an investor it
// holds funds for: create the wallet, approve it, deposit from it, and pay
// money on from it. Only this site's trusted owners and addresses that
// already own a wallet see the page (Manage.tsx). Investors who come on
// their own are unaffected: they invest from their own wallet as before.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { encodeFunctionData, erc20Abi, isAddress, parseEventLogs, zeroAddress, type Address } from 'viem';
import { usePublicClient } from 'wagmi';
import { projectAbi } from '../abi';
import { CLASS_NAMES, formatRate } from '../format';
import { same, useWallet } from '../queries';
import { predictQuery, saltFor, useOwnedWallets, useWalletLabels, walletCallAbi, walletFactoryAbi, walletRowsQuery } from '../wallets';
import { count } from './actions';
import { ActionButton, Addr, AmountInput, Badge, Callout, Card, Empty, Field, Skeleton, TipButton, TipLink, checkAmount, notAWallet } from './ui';
import { useV } from './view';

type Mode = 'approve' | 'fund' | 'deposit' | 'payout' | 'reference';
interface Row {
  wallet: Address;
  class: number;
  balance: bigint;
}

const HELP = {
  page: 'A wallet here is a small contract that holds one investor’s money. Your connected address owns it and is the only one that can move what is in it. The project treats it like any other investor: it is approved, deposits, and is paid interest and principal.',
  reference: 'A code from your own records, such as INV-0001. The wallet’s address is worked out from it, so the same code always gives the same wallet. It is saved in this browser only. Don’t use a person’s name.',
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

  if (!factory) return null;
  if (!v.account)
    return (
      <Card title="Investor wallets" help={HELP.page}>
        <Empty title="Connect the owner’s wallet">Investor wallets belong to the address that owns them. Connect it to see and use them.</Empty>
      </Card>
    );

  const invested = (w: Address) => v.deposits.filter((d) => !d.repaid && same(d.investor, w)).reduce((t, d) => t + d.principal, 0n);
  const current = open && rows.data?.find((r) => same(r.wallet, open.wallet));
  const toggle = (wallet: Address, mode: Mode) => setOpen(open && same(open.wallet, wallet) && open.mode === mode ? null : { wallet, mode });

  return (
    <div className="mg-stack">
      <CreateWallet canCreate={owned.data?.canCreate ?? false} loading={owned.isPending} onCreated={save} />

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
          <div className="mg-table-wrap">
            <table className="mg-table">
              <thead>
                <tr>
                  <th scope="col">Reference</th>
                  <th scope="col">Wallet</th>
                  <th scope="col">Investor type here</th>
                  <th scope="col" className="mg-right">
                    In the wallet
                  </th>
                  <th scope="col" className="mg-right">
                    Invested here
                  </th>
                  <th scope="col">
                    <span className="mg-sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(rows.data ?? []).map((r) => {
                  const label = labelOf(r.wallet);
                  const here = invested(r.wallet);
                  return (
                    <tr key={r.wallet}>
                      <td>
                        {label ? <strong>{label}</strong> : <span className="mg-muted">No reference in this browser</span>}{' '}
                        <TipButton tip="Saves the reference this browser shows for this wallet. Nothing is sent." onClick={() => toggle(r.wallet, 'reference')}>
                          {label ? 'Change' : 'Add'}
                        </TipButton>
                      </td>
                      <td>
                        <Addr a={r.wallet} />
                      </td>
                      <td>{r.class === 0 ? <Badge tone="warn">Not approved</Badge> : <Badge tone="ok">{CLASS_NAMES[r.class]}</Badge>}</td>
                      <td className="mg-right mg-num">{v.amount(r.balance)}</td>
                      <td className="mg-right mg-num">
                        {here > 0n ? (
                          <TipLink className="mg-link" tip="Opens this wallet’s deposits and payment history." href={`#${v.listing.project}/investors/${r.wallet}`}>
                            {v.amount(here, 0)}
                          </TipLink>
                        ) : (
                          <span className="mg-muted">—</span>
                        )}
                      </td>
                      <td>
                        <span className="mg-row-wrap">
                          {r.class === 0 && (
                            <TipButton tip="Approves this wallet as an investor on this project." onClick={() => toggle(r.wallet, 'approve')}>
                              Approve
                            </TipButton>
                          )}
                          <TipButton tip={`Sends ${v.token.symbol} from the connected address to this wallet, ready to deposit.`} onClick={() => toggle(r.wallet, 'fund')}>
                            Add money
                          </TipButton>
                          <TipButton tip="Deposits money the wallet holds into this project." onClick={() => toggle(r.wallet, 'deposit')}>
                            Deposit
                          </TipButton>
                          <TipButton tip="Sends money the wallet holds to another address, such as the investor’s own." onClick={() => toggle(r.wallet, 'payout')}>
                            Pay out
                          </TipButton>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {open && current && (
          <div className="mg-pad">
            {open.mode === 'approve' && <Approve row={current} label={labelOf(current.wallet)} onDone={() => setOpen(null)} />}
            {open.mode === 'fund' && <AddMoney row={current} label={labelOf(current.wallet)} onDone={() => setOpen(null)} />}
            {open.mode === 'deposit' && <Deposit row={current} label={labelOf(current.wallet)} onDone={() => setOpen(null)} />}
            {open.mode === 'payout' && <PayOut row={current} label={labelOf(current.wallet)} onDone={() => setOpen(null)} />}
            {open.mode === 'reference' && <Reference row={current} initial={labelOf(current.wallet) ?? ''} save={save} onDone={() => setOpen(null)} />}
          </div>
        )}
      </Card>
      <p className="mg-muted mg-small-text">
        Whoever controls the connected address controls every wallet listed here. References are kept in this browser only: keep your own record of which reference belongs to which investor.
      </p>
    </div>
  );
}

/** "INV-0001 (0x12ab…cdef)", or the address alone. */
const named = (label: string | null, wallet: Address) => (label ? `${label} (${wallet.slice(0, 6)}…${wallet.slice(-4)})` : `${wallet.slice(0, 6)}…${wallet.slice(-4)}`);

function CreateWallet({ canCreate, loading, onCreated }: { canCreate: boolean; loading: boolean; onCreated: (wallet: Address, reference: string) => void }) {
  const v = useV();
  const client = usePublicClient();
  const [reference, setReference] = useState('');
  const ref = reference.trim();
  const tooLong = ref.length > 64;
  const predicted = useQuery(predictQuery(client, v.walletFactory, v.account, tooLong ? '' : ref));
  const exists = predicted.data?.exists === true;
  const reason = !ref
    ? 'Enter a reference.'
    : tooLong
      ? 'Use 64 characters or fewer.'
      : exists
        ? 'A wallet with this reference already exists.'
        : !predicted.data
          ? 'Working out the wallet’s address…'
          : !canCreate
            ? 'This address can’t create investor wallets yet: the wallet factory’s admin has to give it the creator role.'
            : undefined;
  return (
    <Card title="Create an investor wallet" subtitle="One wallet for each investor you hold funds for. The connected address becomes its owner.">
      {!loading && !canCreate && (
        <Callout tone="warn" title="This address can’t create wallets yet">
          The wallet factory only lets approved addresses create wallets. Ask its admin to give {v.account} the creator role. Wallets you already own can still be used.
        </Callout>
      )}
      <div className="mg-form">
        <Field
          label="Reference"
          help={HELP.reference}
          error={tooLong ? 'Use 64 characters or fewer.' : exists ? 'A wallet with this reference already exists.' : undefined}
          hint={
            predicted.data && !exists ? (
              <>
                Its address will be <span className="mg-mono">{predicted.data.address}</span>. It can be approved, and sent money, before it is created.
              </>
            ) : (
              'A code from your own records, such as INV-0001. Not a person’s name.'
            )
          }
        >
          {(id, d) => <input id={id} aria-describedby={d} className="mg-input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="INV-0001" autoComplete="off" spellCheck={false} />}
        </Field>
        <ActionButton
          title="Create an investor wallet"
          tip="Creates a wallet owned by the connected address. Its address is shown under the field once you enter a reference."
          disabled={Boolean(reason)}
          reason={reason}
          run={async (ctx) => {
            const wallet = predicted.data!.address;
            await ctx.send('Create the wallet', { address: v.walletFactory!, abi: walletFactoryAbi, functionName: 'createWalletDeterministic', args: [v.account!, saltFor(ref)] });
            onCreated(wallet, ref);
            ctx.done(`Wallet ${ref} created at ${wallet}. Approve it as an investor next.`);
          }}
          onDone={() => setReference('')}
        >
          Create wallet
        </ActionButton>
      </div>
      <div className="mg-or">
        <p className="mg-muted mg-small-text">
          Or create one without a reference. Its address is only known once it is created, and can’t be worked out again from your records: note it down. You can still give it a reference to show in this browser afterwards.
        </p>
        <ActionButton
          title="Create an investor wallet without a reference"
          tip="Creates a wallet owned by the connected address. The wallet factory picks its address."
          quiet
          small
          disabled={!canCreate}
          reason={!canCreate ? 'The connected address needs the wallet factory’s creator role.' : undefined}
          run={async (ctx) => {
            const rc = await ctx.send('Create the wallet', { address: v.walletFactory!, abi: walletFactoryAbi, functionName: 'createWallet', args: [v.account!] });
            const made = rc ? parseEventLogs({ abi: walletFactoryAbi, eventName: 'WalletCreated', logs: rc.logs }).find((l) => same(l.address, v.walletFactory!)) : undefined;
            ctx.done(made ? `Wallet created at ${made.args.wallet}. Note the address, then approve it as an investor.` : 'Wallet created. It is in the list below.');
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
      <h3>Add money to {named(label, row.wallet)}</h3>
      <div className="mg-form-row">
        <Field label="Amount" error={error} hint={have === undefined ? undefined : `Sent from the connected address, which holds ${v.amount(have)}. It stays in the wallet until you deposit it.`}>
          {(id, d) => <AmountInput id={id} describedBy={d} value={text} onChange={setText} max={have} />}
        </Field>
      </div>
      <div className="mg-row-wrap">
        <ActionButton
          title="Add money to the investor wallet"
          tip={`Sends the amount of ${v.token.symbol} from the connected address to this wallet.`}
          disabled={Boolean(reason)}
          reason={reason}
          run={async (ctx) => {
            await ctx.send('Send to the wallet', { address: v.token.address, abi: erc20Abi, functionName: 'transfer', args: [row.wallet, amount!] });
            ctx.done(`Sent ${v.amount(amount!)} to the wallet. Deposit it next.`);
          }}
          onDone={onDone}
        >
          Add money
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
        <Field label="Amount" error={error} hint={`The wallet holds ${v.amount(row.balance)}. It invests as ${row.class === 0 ? 'an approved investor, once approved' : `a ${CLASS_NAMES[row.class]} investor`}.`}>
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
            });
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

function PayOut({ row, label, onDone }: { row: Row; label: string | null; onDone: () => void }) {
  const v = useV();
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [amount, error] = checkAmount(v, text, { max: row.balance, maxLabel: 'the wallet holds' });
  const dest = to.trim();
  const toOff = notAWallet(v, to) ?? (isAddress(dest) && same(dest, row.wallet) ? "That's this wallet's own address." : undefined);
  const toOk = isAddress(dest) && !toOff;
  const reason = row.balance === 0n ? `The wallet holds no ${v.token.symbol}.` : !toOk ? (toOff ?? 'Enter the address to pay.') : error ? 'Fix the amount above.' : !amount ? 'Enter an amount.' : undefined;
  return (
    <div className="mg-subpanel">
      <h3>Pay out from {named(label, row.wallet)}</h3>
      <div className="mg-form-row">
        <Field label="Pay to" error={toOff ?? (dest && !isAddress(dest) ? "That isn't a wallet address." : undefined)} hint="The investor's own address, or wherever this money is going.">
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
                <strong>{amount ? v.amount(amount) : ''}</strong> leaves {named(label, row.wallet)} for <strong className="mg-mono">{dest}</strong>. A payment to the wrong address can't be taken back.
              </p>
            ),
          }}
          run={async (ctx) => {
            await ctx.send('Pay out from the wallet', { address: row.wallet, abi: walletCallAbi, functionName: 'transferToken', args: [v.token.address, dest as Address, amount!] });
            ctx.done(`Paid ${v.amount(amount!)} to ${dest.slice(0, 8)}….`);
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
  const [text, setText] = useState(initial);
  return (
    <div className="mg-subpanel">
      <h3>Reference for {row.wallet}</h3>
      <div className="mg-form-row">
        <Field label="Reference" help={HELP.reference} hint="Shown in this browser only. Leave it empty to remove it.">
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
