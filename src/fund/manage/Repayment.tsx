// Repayment: the line of deposits waiting to be repaid (first in, first out),
// adding repayment money, and pool principal coming back once its lock ends.
import { useState } from 'react';
import { POOL_PAUSED } from '../errors';
import { CLASS_NAMES, formatTime, shortAddress } from '../format';
import { feeFor, feeNote } from './actions';
import { DO, H } from './help';
import { useIxLpWithdrawals } from './ix';
import { InfoTip } from './Tip';
import { ActionButton, AmountInput, Badge, Bar, Callout, Card, Dated, Empty, Field, Line, Stat, TipButton, TipLink, When, checkAmount, relative } from './ui';
import { same } from '../queries';
import { owedPrincipal, useV, type View } from './view';

export function Repayment() {
  return (
    <div className="mg-stack">
      <Queue />
      <div className="mg-grid-2">
        <AddRepayment />
        <PoolPrincipal />
      </div>
    </div>
  );
}

function Queue() {
  const v = useV();
  const s = v.s;
  const open = v.deposits.filter((x) => !x.repaid);
  const head = v.head && !v.head.repaid ? v.head : null;
  const overdue = new Set(v.u.overdue.map(String));
  let running = 0n;
  return (
    <Card title="Repayment line" help={H.repaymentLine} subtitle="Principal is repaid strictly first in, first out, from the repayment fund: before maturity whenever the fund covers the next deposit.">
      {s.fullyRepaid ? (
        <Callout tone="ok" title="Fully repaid">
          Every deposit has been repaid.
        </Callout>
      ) : !head ? (
        <Empty title="No outstanding deposits" />
      ) : (
        <>
          <div className="mg-grid-3">
            <Stat label="Repayment fund" help="Funds set aside to repay investors’ principal, in deposit order." value={v.amount(s.payoffPool)} />
            <Stat label={`Next: deposit #${head.id}`} help="The next deposit in line to be repaid, and who it belongs to." value={v.amount(head.principal)} sub={`${CLASS_NAMES[head.class]} · ${shortAddress(head.investor)}`} />
            <Stat label="Matures" help="When this deposit reaches the end of its term. After that it’s late until repaid or renewed." tone={head.maturity <= v.now ? 'bad' : undefined} value={formatTime(head.maturity, v.withTime)} sub={relative(head.maturity, v.now)} />
          </div>
          <div>
            <Line k="Cover for the next repayment" v={<span className="mg-num">{s.payoffPool >= head.principal ? 'Covered' : `${v.amount(head.principal - s.payoffPool)} short`}</span>} />
            <Bar value={s.payoffPool} total={head.principal} tone={s.payoffPool >= head.principal ? 'ok' : head.maturity <= v.now ? 'bad' : 'warn'} label="Repayment fund against the next deposit" />
          </div>
          <div className="mg-row-wrap">
            <ActionButton
              title={`Repay deposit #${head.id}`}
              tip={DO.repay}
              // payoffNext pays the deposit's due cycles first, which fails while it's the one waiting.
              disabled={s.payoffPool < head.principal || s.blockedFrom === head.id}
              reason={s.payoffPool < head.principal ? "The repayment fund doesn't cover it yet." : 'Its interest is waiting for funds. Pay investors first.'}
              run={async (ctx) => {
                await ctx.send(`Repay deposit #${head.id}`, { functionName: 'payoffNext' });
                ctx.done(`Deposit #${head.id} repaid.`);
              }}
            >
              Repay #{String(head.id)}
            </ActionButton>
            {s.blockedFrom !== head.id && <span className="mg-muted mg-small-text">Its due interest is paid first.</span>}
          </div>
        </>
      )}
      {open.length > 0 && (
        <div className="mg-table-wrap">
          <table className="mg-table">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Investor</th>
                <th scope="col" className="mg-right">
                  Principal
                </th>
                <th scope="col" className="mg-right">
                  Fund needed <InfoTip about="fund needed">{H.fundNeeded}</InfoTip>
                </th>
                <th scope="col">Maturity</th>
                <th scope="col">
                  <span className="mg-sr">Covered</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {open.map((x, i) => {
                running += x.principal;
                const covered = s.payoffPool >= running;
                return (
                  <tr key={String(x.id)}>
                    <td>
                      {i + 1}. <span className="mg-muted">#{String(x.id)}</span>
                    </td>
                    <td>
                      <TipLink className="mg-link mg-mono" tip="Opens this investor’s deposits and payment history." href={`#${v.listing.project}/investors/${x.investor}`}>
                        {shortAddress(x.investor)}
                      </TipLink>
                    </td>
                    <td className="mg-right mg-num">{v.amount(x.principal, 0)}</td>
                    <td className="mg-right mg-num mg-muted">{v.amount(running, 0)}</td>
                    <td>
                      {overdue.has(String(x.id)) ? <When t={x.maturity} prefix="Matured " className="mg-text-bad" /> : <Dated t={x.maturity} />}
                      {x.renewed && <small className="mg-muted"> (renewed)</small>}
                    </td>
                    <td className="mg-right">{covered && <Badge tone="ok">covered</Badge>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AddRepayment() {
  const v = useV();
  const [amount, setAmount] = useState('');
  const [a, err] = checkAmount(v, amount);
  const operations = v.can('OPERATIONS_ROLE');
  const extra = a ? overFund(v, a) : 0n;
  return (
    <Card title="Add repayment funds" help={H.addRepayment} subtitle={`Property income or sale proceeds go straight to the repayment fund${operations ? ', recorded as from Operations' : ''}.`}>
      <Field label="Amount" error={err}>
        {(id, d) => <AmountInput id={id} describedBy={d} value={amount} onChange={setAmount} />}
      </Field>
      <ActionButton
        title="Add to the repayment fund"
        tip={DO.addRepayment}
        disabled={!a || v.s.fullyRepaid}
        reason={v.s.fullyRepaid ? 'Every deposit has been repaid.' : 'Enter an amount.'}
        confirm={extra > 0n ? { label: 'Add it anyway', body: <OverFund extra={extra} /> } : undefined}
        run={async (ctx) => {
          await ctx.send(`Add ${v.amount(a!)} to the repayment fund`, { functionName: 'depositPayoff', args: [a!] }, { pulls: a! });
          ctx.done(`Added ${v.amount(a!)} to the repayment fund.`);
        }}
        onDone={() => setAmount('')}
      >
        Add to the repayment fund
      </ActionButton>
      {!v.s.fullyRepaid && <p className="mg-muted mg-small-text">Earnings can also go here through a split (Surplus & development).</p>}
    </Card>
  );
}

function PoolPrincipal() {
  const v = useV();
  const u = v.u;
  const fee = feeFor(v, 'withdraw');
  // The indexer keeps every request: when each was made, and the ones already claimed.
  const history = useIxLpWithdrawals(v.listing.project);
  const claimed = history.data?.filter((w) => w.claimed_time !== null).length ?? 0;
  // What has unlocked is the Unlocked figure, until it's requested; the list shows what's still locked.
  const locked = u.poolEntries?.filter((e) => e.unlock > v.now) ?? [];
  return (
    <Card title="Pool principal coming back" help={H.poolPrincipal} subtitle="When the pool lock ends, principal is withdrawn back into earnings. The pool may queue it while the funds are lent out.">
      <div className="mg-row-wrap">
        <Stat label="Locked" help={H.locked} value={v.amount(u.lockedPrincipal, 0)} />
        <Stat label="Unlocked" help={H.unlocked} value={v.amount(u.unlockedPrincipal, 0)} tone={u.unlockedPrincipal > 0n ? 'ok' : undefined} />
      </div>
      {locked.length > 0 && <UnlockDates entries={locked} />}
      <ActionButton
        title="Ask the pool for unlocked principal"
        tip={DO.requestPrincipal}
        disabled={u.unlockedPrincipal === 0n || u.poolPaused}
        reason={u.unlockedPrincipal === 0n ? 'Nothing has unlocked yet.' : POOL_PAUSED}
        run={async (ctx) => {
          await ctx.send('Ask the pool for unlocked principal', { functionName: 'requestMaturedPrincipal' });
          ctx.done('Withdrawal requested. Claim it once the pool funds it.');
        }}
      >
        Request withdrawal
      </ActionButton>
      {u.requests === null ? (
        <p className="mg-muted">The pool's withdrawal requests can't be read right now.</p>
      ) : u.requests.length ? (
        <ul className="mg-rows">
          {u.requests.map((r) => {
            const requested = r.requested ?? history.data?.find((w) => BigInt(w.request_id) === r.id)?.requested_time ?? null;
            return (
              <li key={String(r.id)}>
                <span className="mg-grow">
                  Request #{String(r.id)} · <span className="mg-num">{v.amount(r.amount)}</span>
                  <small className="mg-block mg-muted">
                    {r.ready ? 'Funded by the pool: ready to claim.' : 'Waiting for the pool to fund it.'}
                    {requested !== null && (
                      <>
                        {' '}
                        <When t={BigInt(requested)} prefix="Requested " />
                      </>
                    )}
                  </small>
                </span>
                <ActionButton
                  small
                  title={`Claim pool withdrawal #${r.id}`}
                  tip={DO.claim}
                  note={r.ready ? feeNote(v, fee) : undefined}
                  disabled={!r.ready || fee === null || u.poolPaused}
                  reason={!r.ready ? 'Not funded yet.' : u.poolPaused ? POOL_PAUSED : "The pool's BNB fee can't be priced right now."}
                  run={async (ctx) => {
                    await ctx.send(`Claim pool withdrawal #${r.id}`, { functionName: 'claimLpWithdrawal', args: [r.id], value: fee || undefined });
                    ctx.done('Claimed into earnings.');
                  }}
                >
                  Claim
                </ActionButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mg-muted">No open withdrawal requests.</p>
      )}
      {claimed > 0 && <p className="mg-muted mg-small-text">{claimed} claimed earlier.</p>}
    </Card>
  );
}

/** How much of `adding` would put the repayment fund above everything investors are still owed. */
export function overFund(v: View, adding: bigint) {
  const over = v.s.payoffPool + adding - owedPrincipal(v);
  return over > 0n ? (over < adding ? over : adding) : 0n;
}

/** The warning before the repayment fund takes more than is owed: the contract accepts it and can't give it back. */
export function OverFund({ extra }: { extra: bigint }) {
  const v = useV();
  const owed = owedPrincipal(v);
  return (
    <p>
      {owed > 0n ? `Investors are still owed ${v.amount(owed)} of principal` : 'No investor is owed principal right now'} and the repayment fund already holds {v.amount(v.s.payoffPool)}. {v.amount(extra)} of this is more
      than the fund needs. It can't be moved back out: it stays in the fund for later deposits, and returns to earnings only once the raise has ended and every deposit is repaid.
    </p>
  );
}

/** How many locked pool deposits show before "Show all". */
const UNLOCKS_SHOWN = 5;

/** The project's deposits still locked in the pool and when each unlocks, by the pool's own dates. */
function UnlockDates({ entries }: { entries: NonNullable<View['u']['poolEntries']> }) {
  const v = useV();
  const [all, setAll] = useState(false);
  const shown = all ? entries : entries.slice(0, UNLOCKS_SHOWN);
  return (
    <div className="mg-subpanel">
      <h3>
        Unlock dates <InfoTip about="unlock dates">{H.unlockDates}</InfoTip>
      </h3>
      <ul className="mg-rows">
        {shown.map((e) => (
          <li key={`${e.token}:${e.unlock}`}>
            <span className="mg-grow">
              <span className="mg-num">{v.amount(e.value, 0)}</span>
              {!same(e.token, v.token.address) && <span className="mg-muted"> in LEMX, valued when locked</span>}
            </span>
            <span>
              Unlocks <Dated t={e.unlock} />
            </span>
          </li>
        ))}
      </ul>
      {entries.length > UNLOCKS_SHOWN && (
        <TipButton className="mg-btn mg-quiet mg-small mg-start" tip={all ? DO.fewerUnlocks : DO.allUnlocks} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${entries.length}`}
        </TipButton>
      )}
    </div>
  );
}
