// An investor's position cards, on the listing and on /portfolio/.
import { useState } from 'react';
import { parseEventLogs, type Address } from 'viem';
import { projectAbi } from './abi';
import { CLASS_NAMES, formatAmount, formatRate, formatTime } from './format';
import { collectPlan, type Position, type PositionStatus } from './positions';
import type { Deposit, ProjectData } from './queries';
import { usePublicClient } from 'wagmi';
import { payCountThatFits } from './gas';
import { newToast, useSend } from './tx';
import { Row, plural, type Tone } from './ui';

const STATUS: Record<PositionStatus, { label: string; tone: Tone }> = {
  current: { label: 'Interest up to date', tone: 'ok' },
  due: { label: 'Interest due', tone: 'warn' },
  waiting: { label: 'Waiting on the reserve', tone: 'bad' },
  matured: { label: 'Matured', tone: 'neutral' },
  repaid: { label: 'Repaid', tone: 'neutral' },
};

export interface PositionContext {
  project: Address;
  token: { decimals: number; symbol: string };
  cycleDuration: bigint;
  data: ProjectData;
  deposits: readonly Deposit[];
  now: bigint;
}

export function PositionCard({ p, ctx }: { p: Position; ctx: PositionContext }) {
  const send = useSend();
  const client = usePublicClient();
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState<bigint | null>(null);
  const { project, token, cycleDuration, data, deposits, now } = ctx;
  const d = p.deposit;
  const amount = (v: bigint) => `${formatAmount(v, token.decimals)} ${token.symbol}`;
  const withTime = cycleDuration < 86400n;
  const status = STATUS[p.status];
  const plan = p.owed > 0n ? collectPlan(d.id, deposits, data, cycleDuration, now) : null;
  const affordable = plan !== null && plan.needed <= plan.available;

  async function collect() {
    if (!plan) return;
    setBusy(true);
    setPaid(null);
    let total = 0n;
    try {
      // Older deposits are paid first. With many of them, or many cycles owed, that's more than
      // one transaction can hold, so it goes in as many as it takes, under one toast.
      const toast = newToast();
      const end = plan.from + plan.count;
      for (let from = plan.from, part = 1; from < end; part++) {
        const count = client ? await payCountThatFits(client, project, from, end - from) : end - from;
        const receipt = await send(
          part === 1 ? `Collect interest on deposit #${d.id}` : `Collect interest on deposit #${d.id} (part ${part})`,
          { address: project, abi: projectAbi, functionName: 'payDue', args: [from, count] },
          { project, amount: (v) => amount(BigInt(v as bigint)), toast },
        );
        if (!receipt) return;
        const logs = parseEventLogs({ abi: projectAbi, logs: receipt.logs });
        total += logs.reduce((t, l) => (l.eventName === 'InterestPaid' && l.args.depositId === d.id ? t + l.args.amount : t), 0n);
        // A deposit ahead is waiting for money: nothing after it can be paid yet.
        if (logs.some((l) => l.eventName === 'InterestWaiting')) break;
        from += count;
      }
      setPaid(total);
    } catch {
      // The toast says why. What earlier parts paid still shows.
      if (total > 0n) setPaid(total);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="fp-pos" aria-labelledby={`fp-pos-${d.id}`}>
      <div className="fp-pos-head">
        <h3 id={`fp-pos-${d.id}`}>Deposit #{String(d.id)}</h3>
        <span className={`fp-status fp-${status.tone}`}>{status.label}</span>
      </div>
      <p className="fp-pos-amount">
        <strong>{amount(d.principal)}</strong> at {formatRate(d.rate)} per cycle · {CLASS_NAMES[d.class]}
      </p>
      <dl className="fp-list">
        <Row label="Interest received" value={amount(p.received)} sub={`${plural(d.cyclesPaid, 'cycle')} paid`} />
        {p.owed > 0n && <Row label="Interest due now" value={amount(p.owed)} sub={plural(p.cyclesOwed, 'cycle')} tone="warn" />}
        {!d.repaid && <Row label="Next cycle due" value={formatTime(p.nextCycle, withTime)} />}
        <Row label={now >= BigInt(d.maturity) ? 'Matured' : 'Matures'} value={formatTime(BigInt(d.maturity), withTime)} sub={d.renewed ? 'Renewed' : undefined} />
        {!d.repaid && (
          <Row
            label="Repayment line"
            value={p.ahead === 0n ? 'Next to be repaid' : `${plural(p.ahead, 'deposit')} ahead`}
            sub={`Repayment fund: ${amount(data.state.payoffPool)} of ${amount(p.principalAhead + d.principal)}`}
          />
        )}
      </dl>
      {paid !== null && <p className="fp-ok fp-done">Paid {amount(paid)} to this wallet.</p>}
      {plan && (
        <div className="fp-collect">
          <button type="button" className="fp-btn" disabled={!affordable || busy} onClick={collect}>
            {busy ? 'Collecting…' : 'Collect interest due'}
          </button>
          {!affordable ? (
            <p className="fp-muted">
              Payments go oldest first, and the interest reserve can't cover every payment up to yours yet ({amount(plan.needed)} needed,{' '}
              {amount(plan.available)} available).
            </p>
          ) : (
            plan.older > 0 && (
              <p className="fp-muted">
                Payments go oldest first, so this also pays {plural(plan.older, 'older deposit')} and the network fee is higher.
              </p>
            )
          )}
        </div>
      )}
    </article>
  );
}
