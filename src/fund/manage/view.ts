// One project's live state for /manage/, read from the chain only, and the
// rules that turn it into the project's health and its Needs attention list.
// The rules are the fund dashboard's (real-estate-fund dashboard/src/data/
// derive.ts), on the engine's reads.
import { queryOptions, useQuery } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { zeroAddress, type Address, type Chain, type PublicClient } from 'viem';
import { useAccount, usePublicClient } from 'wagmi';
import { projectAbi } from '../abi';
import { NONE, PCT, formatAmount } from '../format';
import { cyclesOwed } from '../positions';
import {
  depositsQuery,
  isTrustedOwner,
  poolTakes,
  projectQuery,
  rolesQuery,
  upkeepQuery,
  useLinkCheck,
  type Deposit,
  type Listing,
  type ProjectData,
  type Roles,
  type Trust,
  type UpkeepData,
} from '../queries';
import { ROLE_LABEL, type Role } from '../roles';
import { plural, useChainNow } from '../ui';

/** A role an action needs. The owner is a single wallet rather than a role holder list. */
export type Need = Role | 'OWNER';
export const NEED_LABEL: Record<Need, string> = { OWNER: 'Owner', ...ROLE_LABEL };

/** A project page re-reads the chain this often (the investor pages every 30 s). */
const REFRESH_MS = 12_000;
const NO_SWAP = `0x${'0'.repeat(64)}`;

/** Totals the dashboard shows that the other wallet pages don't read. */
const ledgerQuery = (client: PublicClient | undefined, project: Address, enabled: boolean) =>
  queryOptions({
    queryKey: ['fund-ledger', project],
    enabled: enabled && Boolean(client),
    refetchInterval: REFRESH_MS,
    queryFn: async () => {
      const [monthlyMgmtFee, compoundMinPrice, usPaid, globalPaid, usRepaid, globalRepaid, owner, pendingOwner, companyWallet, pendingCompanyWallet, mgmtFeeWallet, pendingMgmtFeeWallet] =
        await client!.multicall({
          allowFailure: false,
          contracts: [
            { address: project, abi: projectAbi, functionName: 'monthlyMgmtFee' },
            { address: project, abi: projectAbi, functionName: 'compoundMinPrice' },
            { address: project, abi: projectAbi, functionName: 'interestPaidByClass', args: [1] },
            { address: project, abi: projectAbi, functionName: 'interestPaidByClass', args: [2] },
            { address: project, abi: projectAbi, functionName: 'principalRepaidByClass', args: [1] },
            { address: project, abi: projectAbi, functionName: 'principalRepaidByClass', args: [2] },
            { address: project, abi: projectAbi, functionName: 'owner' },
            { address: project, abi: projectAbi, functionName: 'pendingOwner' },
            { address: project, abi: projectAbi, functionName: 'companyWallet' },
            { address: project, abi: projectAbi, functionName: 'pendingCompanyWallet' },
            { address: project, abi: projectAbi, functionName: 'mgmtFeeWallet' },
            { address: project, abi: projectAbi, functionName: 'pendingMgmtFeeWallet' },
          ],
        });
      const orNull = (a: Address) => (a === zeroAddress ? null : a);
      return {
        monthlyMgmtFee,
        compoundMinPrice,
        interestPaid: { us: usPaid, global: globalPaid },
        principalRepaid: { us: usRepaid, global: globalRepaid },
        /** The project's wallets and any handover waiting, readable without a wallet connected. */
        wallets: {
          owner,
          pendingOwner: orNull(pendingOwner),
          companyWallet,
          pendingCompanyWallet: orNull(pendingCompanyWallet),
          mgmtFeeWallet,
          pendingMgmtFeeWallet: orNull(pendingMgmtFeeWallet),
        },
      };
    },
  });

export type State = ProjectData['state'];
export type Ledger = Awaited<ReturnType<NonNullable<ReturnType<typeof ledgerQuery>['queryFn']>>>;

export interface View {
  listing: Listing;
  chain: Chain;
  account?: Address;
  token: { address: Address; decimals: number; symbol: string };
  cycle: bigint;
  s: State;
  config: ProjectData['config'];
  nextDue: bigint;
  payCursor: bigint;
  deposits: readonly Deposit[];
  /** The connected wallet's roles and the project's wallets; null without a wallet. */
  roles: Roles | null;
  /** The pool and lens reads, with deposits past maturity always known. */
  u: UpkeepData & { overdue: readonly bigint[] };
  ledger: Ledger;
  /** The chain's time. */
  now: bigint;
  /** Times of day matter when cycles are shorter than a day (the sandbox). */
  withTime: boolean;
  /**
   * Show the International class: its rate differs, or it has principal
   * outstanding. A project created with equal rates reads as one class.
   */
  twoClasses: boolean;
  /** "12,345.67 tUSDT". */
  amount: (v: bigint | string, dp?: number) => string;
  /** Cycles owed by each unrepaid deposit with any owed. */
  owed: Map<bigint, bigint>;
  /** Interest owed across those deposits. */
  backlog: bigint;
  /** The next deposit in the repayment line. */
  head: Deposit | null;
  perCycle: (d: Deposit) => bigint;
  can: (need: Need | null) => boolean;
  /** Whether this site lists projects a wallet owns (its trusted owners). */
  trustsOwner: (wallet: string) => boolean;
  /** The site's WalletFactory for investor wallets, if it has one. */
  walletFactory: Address | null;
}

export type ViewState = { status: 'loading' } | { status: 'untrusted'; reason: string } | { status: 'error'; error: unknown } | { status: 'ready'; v: View };

export function useView(listing: Listing, trust: Trust, chain: Chain): ViewState {
  const client = usePublicClient();
  const { address: account } = useAccount();
  const { project } = listing;
  const link = useLinkCheck(trust, project);
  const trusted = link.data?.trusted === true;
  const state = useQuery({ ...projectQuery(client, trust.lens, project, trusted), refetchInterval: REFRESH_MS });
  const deposits = useQuery({ ...depositsQuery(client, project, trusted), refetchInterval: REFRESH_MS });
  const roles = useQuery({ ...rolesQuery(client, project, account, trusted), refetchInterval: REFRESH_MS });
  const upkeep = useQuery({ ...upkeepQuery(client, trust.lens, project, trusted), refetchInterval: REFRESH_MS });
  const ledger = useQuery(ledgerQuery(client, project, trusted));
  const now = useChainNow(state.data?.clockOffset);

  if (link.data && !link.data.trusted) return { status: 'untrusted', reason: link.data.reason };
  const error = link.error ?? state.error ?? deposits.error ?? upkeep.error ?? ledger.error;
  if (error && !(state.data && deposits.data && upkeep.data && ledger.data)) return { status: 'error', error };
  if (!link.data?.trusted || !state.data || !deposits.data || !upkeep.data || !ledger.data || (account && roles.isPending)) return { status: 'loading' };

  const { token, cycleDuration } = link.data;
  const s = state.data.state;
  const perCycle = (d: Deposit) => (d.principal * d.rate) / PCT;
  const owed = new Map<bigint, bigint>();
  let backlog = 0n;
  for (const d of deposits.data) {
    if (d.id < s.nextPayoffId) continue;
    const n = cyclesOwed(d, cycleDuration, now);
    if (n > 0n) {
      owed.set(d.id, n);
      backlog += n * perCycle(d);
    }
  }
  // Deposits past maturity and not repaid: from the lens, or from the deposits if it couldn't be read.
  const overdue = upkeep.data.overdue ?? deposits.data.filter((d) => d.id >= s.nextPayoffId && !d.repaid && d.maturity <= now).map((d) => d.id);
  const r = account ? (roles.data ?? null) : null;
  const can = (need: Need | null) => !need || (!!r && (need === 'OWNER' ? r.isOwner : r.roles.includes(need)));
  return {
    status: 'ready',
    v: {
      listing,
      chain,
      account,
      trustsOwner: (wallet) => isTrustedOwner(trust, wallet),
      walletFactory: trust.walletFactory ?? null,
      token,
      cycle: cycleDuration,
      s,
      config: state.data.config,
      nextDue: state.data.nextDue,
      payCursor: state.data.payCursor,
      deposits: deposits.data,
      roles: r,
      u: { ...upkeep.data, overdue },
      ledger: ledger.data,
      now,
      withTime: cycleDuration < 86400n,
      twoClasses: state.data.config.usInterestRate !== state.data.config.globalInterestRate || s.globalPrincipal > 0n,
      amount: (v, dp = 2) => `${formatAmount(BigInt(v), token.decimals, dp)} ${token.symbol}`,
      owed,
      backlog,
      head: s.nextPayoffId < s.depositCount ? (deposits.data[Number(s.nextPayoffId)] ?? null) : null,
      perCycle,
      can,
    },
  };
}

export const ViewContext = createContext<View>(null as never);
export const useV = () => useContext(ViewContext);

// ---------- Health and the Needs attention list ----------

export type Health = 'ok' | 'due' | 'attention' | 'late' | 'repaid';
export const HEALTH_LABEL: Record<Health, string> = { ok: 'On track', due: 'Payments due', attention: 'Needs attention', late: 'Late', repaid: 'Fully repaid' };

export type Section = 'overview' | 'raise' | 'investors' | 'wallets' | 'earnings' | 'surplus' | 'repayment' | 'activity' | 'settings';

/** Actions a task runs in one click (no input needed). */
export type QuickAction =
  | 'sweep'
  | 'payInvestors'
  | 'deployPrincipal'
  | 'payoffNext'
  | 'finalizeCompound'
  | 'depositHeldLemx'
  | 'requestMaturedPrincipal'
  | 'claimLpWithdrawal'
  | 'acceptOwnership'
  | 'acceptCompanyWallet'
  | 'acceptMgmtFeeWallet';

export interface Task {
  id: string;
  severity: 'critical' | 'action' | 'info';
  title: string;
  detail: string;
  amount?: bigint;
  /** One-click action (open to any wallet unless `need` is set). */
  quick?: { action: QuickAction; label: string; arg?: bigint };
  /** Where the full flow lives. */
  section: Section;
  need: Need | null;
}

export interface Derived {
  health: Health;
  /** Payments are current: nextDue is still ahead (the contract's PaymentsLate rule). */
  current: boolean;
  /** A due cycle is waiting for money (blockedFrom is set). */
  waiting: boolean;
  /** The waiting cycle is covered now (reserve plus earnings): the next payment run pays it. */
  covered: boolean;
  /**
   * The cycle a payment run would try first, when the interest reserve and
   * earnings can't cover it: the run would pay nothing, so Pay investors waits
   * for money. `short` is how much more it needs.
   */
  stuck: { id: bigint; short: bigint } | null;
  /**
   * Adding this pays everything due now (every interest cycle, the management
   * fees on them and those deferred) and leaves the reserves at their targets,
   * which the contract fills before it pays deferred fees. 0 when nothing is
   * due or what's held covers it.
   */
  catchUp: bigint;
  compounding: boolean;
  tasks: Task[];
}

/** Below one cent of the token: reads as empty and raises no task (deployPrincipal can leave 1 wei). */
export const dust = (v: View) => 10n ** BigInt(Math.max(v.token.decimals - 2, 0));

export function healthOf(s: State, x: { current: boolean; overdue: boolean }): Health {
  if (s.fullyRepaid) return 'repaid';
  if (s.blockedFrom !== NONE || x.overdue) return 'late';
  if (!x.current && s.depositCount > 0n) return 'due';
  if (s.mgmtFeeDeferred > 0n || (s.interestReserve < s.interestTarget && s.monthlyInterestOwed > 0n)) return 'attention';
  return 'ok';
}

/** What Collect would bring in: earnings the pool has credited, plus the project's share of interest still in Loans. */
export const toCollect = (u: UpkeepData) => u.poolEarnings + u.poolWaiting;

/** The next of the project's pool deposits to unlock, by the pool's own date; null when none is still locked or the pool can't list them. */
export const nextUnlock = (u: UpkeepData, now: bigint) => u.poolEntries?.find((e) => e.unlock > now) ?? null;

/** Principal investors are still owed: every deposit not yet repaid. */
export const owedPrincipal = (v: { deposits: readonly Deposit[] }) => v.deposits.reduce((t, d) => (d.repaid ? t : t + d.principal), 0n);

/** LEMX per token from the price feed (USD per LEMX, 8 decimals), 18 decimals; 0 when there's no price. */
export const lemxMarket = (u: UpkeepData) => (u.lemxPrice ? 10n ** 26n / u.lemxPrice : 0n);

/** LEMX is known to have no market to buy it on, so a purchase would be refused. */
export const noLemxMarket = (u: UpkeepData) => u.lemxMarket === false;
export const NO_LEMX_MARKET = "LEMX has no market to buy it on right now.";

/** Slices in the LEMX purchase: those done plus those its remaining USDT still covers. */
export function swapSlices(swap: NonNullable<UpkeepData['swap']>) {
  const left = swap.amountPerSwap > 0n ? (swap.srcLeft + swap.amountPerSwap - 1n) / swap.amountPerSwap : 0n;
  return { done: swap.completed, total: swap.completed + left };
}

export function derive(v: View): Derived {
  const { s, u, now } = v;
  const t: Task[] = [];
  const current = v.nextDue > now;
  const waiting = s.blockedFrom !== NONE;
  // A payment run starts at the waiting deposit, or else at the sweep cursor
  // (as payDue requires), and stops at the first cycle it can't pay in full.
  const firstOwed = [...v.owed.keys()].reduce<bigint | undefined>((a, id) => (id >= v.payCursor && (a === undefined || id < a) ? id : a), undefined);
  const next = waiting ? v.deposits[Number(s.blockedFrom)] : firstOwed !== undefined ? v.deposits[Number(firstOwed)] : undefined;
  const have = s.interestReserve + s.netEarnings;
  const stuck = next && (waiting || !current) && v.perCycle(next) > have ? { id: next.id, short: v.perCycle(next) - have } : null;
  const covered = waiting && !stuck;
  // Everything due: interest, the fees on those cycles and those deferred. The
  // reserves' targets count too: after a run the contract refills the interest
  // reserve, then the management reserve, and only then pays deferred fees from
  // it. (s.mgmtTarget already holds the deferred fees.)
  let fees = 0n;
  for (const [id, n] of v.owed) fees += (n * v.deposits[Number(id)].principal * v.config.mgmtRate) / PCT;
  const due = v.backlog + fees + s.mgmtFeeDeferred;
  const needs = due ? v.backlog + fees + s.interestTarget + s.mgmtTarget : 0n;
  const held = s.interestReserve + s.netEarnings + s.mgmtReserve;
  const catchUp = needs > held ? needs - held : 0n;
  const compounding = s.activeSwapId !== NO_SWAP;
  const amount = v.amount;
  // While a payment is owed, its item speaks for the deferred fees and the low
  // reserve too (adding catchUp settles all three), so those don't get their own.
  const owing = waiting || !!stuck;
  const everything = catchUp
    ? `Adding ${amount(catchUp)} pays everything due${s.mgmtFeeDeferred ? `, including ${amount(s.mgmtFeeDeferred)} of deferred fees,` : ''} and refills the reserves. `
    : '';
  const collectable = toCollect(u);
  const collect = collectable > 0n ? ({ action: 'sweep', label: 'Collect earnings' } as const) : undefined;

  // Payments: what investors are owed comes first.
  if (covered)
    t.push({
      id: 'waiting',
      severity: 'critical',
      title: `Interest payment waiting (deposit #${s.blockedFrom}): the funds are in`,
      detail: 'The interest reserve and earnings cover it now. Pay investors to catch up, oldest deposit first.',
      amount: v.backlog || undefined,
      quick: { action: 'payInvestors', label: 'Pay investors' },
      section: 'earnings',
      need: null,
    });
  else if (waiting && stuck)
    t.push({
      id: 'waiting',
      severity: 'critical',
      title: `Interest payment waiting for funds (deposit #${s.blockedFrom})`,
      detail: `Its next cycle needs ${amount(stuck.short)} more than the interest reserve and earnings hold. ${everything}Collect pool earnings or add funds, then pay investors. Nothing is skipped or forgiven.`,
      amount: v.backlog || undefined,
      quick: collect,
      section: 'earnings',
      need: null,
    });
  else if (!current && s.depositCount > 0n && !s.fullyRepaid)
    t.push({
      id: 'pay',
      severity: 'action',
      title: v.owed.size ? `Interest due on ${plural(v.owed.size, 'deposit')}` : 'Payment run needed',
      detail: stuck
        ? `The interest reserve and earnings are ${amount(stuck.short)} short of deposit #${stuck.id}'s next cycle, so a payment run would pay nothing. ${everything}`.trim()
        : v.owed.size
          ? 'Pay investors pays every due cycle, oldest deposit first. Splitting earnings and development withdrawals wait until it has run.'
          : "Nothing is owed, but a payment run has to confirm it before earnings can be split or development funds withdrawn.",
      amount: v.backlog || undefined,
      // A run that can't pay the first cycle in line pays nothing, so it isn't offered then.
      quick: stuck ? collect : { action: 'payInvestors', label: 'Pay investors' },
      section: 'earnings',
      need: null,
    });

  // The next deposit in line, and matured ones, as one item: later deposits
  // are repaid after the head, oldest first. A matured, unrepaid deposit is
  // late even when the repayment fund covers it, until it's repaid.
  const head = v.head;
  const headOverdue = !!head && !head.repaid && BigInt(head.maturity) <= now;
  const otherOverdue = u.overdue.filter((id) => !head || id !== head.id);
  // A long raise can have hundreds past maturity: name the first few.
  const ids = (xs: readonly bigint[]) => (xs.length > 6 ? `${xs.slice(0, 5).map((x) => `#${x}`).join(', ')} and ${xs.length - 5} more` : xs.map((x) => `#${x}`).join(', '));
  const pastMaturity = `${otherOverdue.length === 1 ? 'Deposit' : 'Deposits'} ${ids(otherOverdue)} ${otherOverdue.length === 1 ? 'is' : 'are'} past maturity`;
  // payoffNext pays the deposit's due cycles first, which fails while it's the one waiting.
  const headBlocked = !!head && waiting && s.blockedFrom === head.id;
  const funded = !!head && s.payoffPool >= head.principal;
  if (head && !head.repaid && funded && !headBlocked)
    t.push({
      id: 'payoff',
      severity: headOverdue ? 'critical' : 'action',
      title: headOverdue ? `Deposit #${head.id} is past maturity, and the repayment fund covers it` : `The repayment fund covers deposit #${head.id}`,
      detail: `Repay the next deposit in line. Its due interest is paid first.${otherOverdue.length ? ` ${pastMaturity} too, and repaid after it.` : ''}`,
      amount: head.principal,
      quick: { action: 'payoffNext', label: 'Repay' },
      section: 'repayment',
      need: null,
    });
  else if (head && headOverdue) {
    const matured = [head.id, ...otherOverdue];
    const total = matured.reduce((sum, id) => sum + v.deposits[Number(id)].principal, 0n);
    const short = total > s.payoffPool ? total - s.payoffPool : 0n;
    const many = matured.length > 1;
    t.push({
      id: 'overdue',
      severity: 'critical',
      title: many ? `${matured.length} deposits have matured and aren't repaid` : `Deposit #${head.id} has matured and isn't repaid`,
      detail: funded
        ? `The repayment fund covers deposit #${head.id}, but its interest is waiting for funds, which has to be paid before it can be repaid.${otherOverdue.length ? ` ${pastMaturity} too, and repaid after it.` : ''}`
        : `The repayment fund is ${amount(short)} short. Add repayment funds, split earnings to repayment, or renew ${many ? 'them' : 'the deposit'}.${many ? ` They're repaid oldest first: ${ids(matured)}.` : ''}`,
      amount: funded ? undefined : short,
      section: 'repayment',
      need: null,
    });
  } else if (otherOverdue.length)
    // The head isn't due yet (it was renewed, say), but later deposits are.
    t.push({
      id: 'overdue-more',
      severity: 'critical',
      title: `${plural(otherOverdue.length, 'matured deposit')} waiting to be repaid`,
      detail: `${pastMaturity}. Repayment goes oldest first${head ? `, so deposit #${head.id} comes first` : ''}.`,
      section: 'repayment',
      need: null,
    });

  // Money that can move now.
  if (u.poolPaused)
    t.push({
      id: 'pool-paused',
      severity: 'info',
      title: 'The Loans pool is paused',
      detail: 'Placing principal, collecting earnings, pool withdrawals and locking LEMX wait until it resumes. Paying investors, adding funds, splits and repayments still work.',
      section: 'earnings',
      need: null,
    });
  if (collectable > 0n && !waiting)
    t.push({
      id: 'sweep',
      severity: 'action',
      title: 'Pool earnings ready to collect',
      detail: `${u.poolWaiting ? `About ${amount(u.poolWaiting)} of it is still in Loans, and collecting pulls it in first. ` : ''}Collecting fills the interest reserve, then the management reserve, and the rest becomes earnings.`,
      amount: collectable,
      quick: { action: 'sweep', label: 'Collect' },
      section: 'earnings',
      need: null,
    });
  if (s.undeployedPrincipal >= dust(v)) {
    const ready = poolTakes(s.undeployedPrincipal, u.poolMinimum, u.poolFee);
    t.push(
      ready
        ? {
            id: 'deploy',
            severity: 'action',
            title: 'Principal ready to place in the pool',
            detail: "Lend raised principal into the liquidity pool so it starts earning.",
            amount: s.undeployedPrincipal,
            quick: { action: 'deployPrincipal', label: 'Place it' },
            section: 'raise',
            need: null,
          }
        : {
            id: 'deploy-wait',
            severity: 'info',
            title: "Principal waiting for the pool's minimum",
            detail: `It's below the pool's minimum deposit${u.poolMinimum !== null ? ` (${amount(u.poolMinimum)}${u.poolFee ? ', after its fee' : ''})` : ''}${
              s.closed || s.filled ? '. Nothing more can be raised, so it stays here and moves to earnings once every deposit is repaid.' : ', and goes in once more is raised.'
            }`,
            amount: s.undeployedPrincipal,
            section: 'raise',
            need: null,
          },
    );
  }
  if (u.unlockedPrincipal > 0n)
    t.push({
      id: 'unlocked',
      severity: 'action',
      title: 'Pool principal has unlocked',
      detail: 'Ask the pool for it. Once the pool funds the withdrawal, claim it into earnings.',
      amount: u.unlockedPrincipal,
      quick: { action: 'requestMaturedPrincipal', label: 'Request it' },
      section: 'repayment',
      need: null,
    });
  for (const r of u.requests ?? [])
    t.push(
      r.ready
        ? {
            id: `claim-${r.id}`,
            severity: 'action',
            title: `Pool withdrawal #${r.id} to claim`,
            detail: 'The pool has funded it. Claiming adds it to earnings.',
            amount: r.amount,
            quick: { action: 'claimLpWithdrawal', label: 'Claim', arg: r.id },
            section: 'repayment',
            need: null,
          }
        : {
            id: `claim-${r.id}`,
            severity: 'info',
            title: `Pool withdrawal #${r.id} requested`,
            detail: "It's waiting for the pool to fund it (the funds are lent out). Nothing to do yet.",
            amount: r.amount,
            section: 'repayment',
            need: null,
          },
    );

  // Compounding.
  if (compounding && u.swap) {
    const n = swapSlices(u.swap);
    const market = lemxMarket(u);
    t.push(
      u.swap.done
        ? { id: 'finalize', severity: 'action', title: 'LEMX purchase finished', detail: 'Collect the LEMX bought into the project. Locking it in the pool is a separate step.', quick: { action: 'finalizeCompound', label: 'Finish' }, section: 'surplus', need: null }
        : market > 0n && market < v.ledger.compoundMinPrice
        ? {
            id: 'compounding',
            severity: 'action',
            title: `Buying LEMX: the market is below the floor (${n.done} of ${n.total} slices filled)`,
            detail: 'The price feed puts LEMX under the floor, so slices are likely being skipped. Lower the floor to keep buying, or wait for the price to come back.',
            amount: s.compoundInFlight,
            section: 'surplus',
            need: null,
          }
        : {
            id: 'compounding',
            severity: 'info',
            title: `Buying LEMX: ${n.done} of ${n.total} slices filled`,
            detail: 'The purchase buys LEMX in slices, at or above the floor price.',
            amount: s.compoundInFlight,
            section: 'surplus',
            need: null,
          },
    );
  } else if (s.lemxHeld > 0n)
    t.push(
      u.lemxLockable === null
        ? { id: 'held', severity: 'info', title: 'LEMX waiting to be locked', detail: "The pool can't be read right now, so the page can't tell whether it's enough to lock. Try again later.", section: 'surplus', need: null }
        : u.lemxLockable
        ? { id: 'held', severity: 'action', title: 'LEMX waiting to be locked', detail: 'It was collected from a LEMX purchase and isn’t in the pool yet. Lock it now.', quick: { action: 'depositHeldLemx', label: 'Lock LEMX' }, section: 'surplus', need: null }
        : { id: 'held', severity: 'info', title: 'LEMX waiting to be locked', detail: "It's below the pool's minimum deposit. It can be locked once a later purchase adds to it.", section: 'surplus', need: null },
    );

  // The manager's decisions, once investors are current.
  if (current && !waiting) {
    if (s.netEarnings > 0n)
      t.push({
        id: 'split',
        severity: 'action',
        title: 'Earnings ready to split',
        detail: `Split earnings between ${[...(s.fullyRepaid ? [] : ['repaying investors']), 'development funds', ...(noLemxMarket(u) ? [] : ['buying LEMX'])].join(', ').replace(/, ([^,]*)$/, ' and $1')}.`,
        amount: s.netEarnings,
        section: 'surplus',
        need: 'MANAGER_ROLE',
      });
    if (s.devBalance > 0n && s.mgmtFeeDeferred === 0n && !s.paused)
      t.push({ id: 'dev', severity: 'action', title: 'Development funds available', detail: 'Withdraw them to the company wallet.', amount: s.devBalance, section: 'surplus', need: 'MANAGER_ROLE' });
    if (s.compoundPending > 0n && !compounding)
      t.push(
        noLemxMarket(u)
          ? { id: 'compound', severity: 'info', title: 'Funds set aside to buy LEMX', detail: `${NO_LEMX_MARKET} The purchase can start once it has one.`, amount: s.compoundPending, section: 'surplus', need: null }
          : { id: 'compound', severity: 'action', title: 'Funds set aside to buy LEMX', detail: lemxMarket(u) > 0n ? 'Start the LEMX purchase.' : 'Start the LEMX purchase once the price feed has a LEMX price again.', amount: s.compoundPending, section: 'surplus', need: 'MANAGER_ROLE' },
      );
  }

  // Warnings.
  if (s.mgmtFeeDeferred > 0n && !owing)
    t.push({ id: 'deferred', severity: 'info', title: 'Management fees deferred', detail: "Fees the management reserve couldn't cover. They're paid from it first, once payments are current and it has funds; until then development withdrawals wait. Add funds or pool earnings refill it.", amount: s.mgmtFeeDeferred, section: 'earnings', need: null });
  if (s.interestReserve < s.interestTarget && !s.fullyRepaid && s.monthlyInterestOwed > 0n && !owing)
    t.push({
      id: 'reserve',
      severity: 'info',
      title: 'Interest reserve below target',
      detail: `Holding ${amount(s.interestReserve)} of its ${amount(s.interestTarget)} target (two cycles of interest). Pool earnings or added funds refill it.`,
      amount: s.interestTarget - s.interestReserve,
      section: 'earnings',
      need: null,
    });

  // Handovers waiting on the connected wallet.
  const r = v.roles;
  if (r?.isPendingOwner)
    t.push({ id: 'accept-owner', severity: 'action', title: 'Ownership offered to you', detail: 'Accept to become the project owner.', quick: { action: 'acceptOwnership', label: 'Accept ownership' }, section: 'settings', need: null });
  if (r?.isCompanyWallet && r.pendingCompanyWallet)
    t.push({ id: 'accept-company', severity: 'action', title: 'Company wallet change waiting on you', detail: `Accept moving the company wallet to ${r.pendingCompanyWallet}.`, quick: { action: 'acceptCompanyWallet', label: 'Accept' }, section: 'settings', need: null });
  if (r?.isFeeWallet && r.pendingMgmtFeeWallet)
    t.push({ id: 'accept-fee', severity: 'action', title: 'Fee wallet change waiting on you', detail: `Accept moving the management fee wallet to ${r.pendingMgmtFeeWallet}.`, quick: { action: 'acceptMgmtFeeWallet', label: 'Accept' }, section: 'settings', need: null });

  const rank = { critical: 0, action: 1, info: 2 };
  t.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { health: healthOf(s, { current, overdue: headOverdue || otherOverdue.length > 0 }), current, waiting, covered, stuck, catchUp, compounding, tasks: t };
}

export const DerivedContext = createContext<Derived>(null as never);
export const useD = () => useContext(DerivedContext);
