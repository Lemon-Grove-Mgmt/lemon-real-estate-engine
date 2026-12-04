// Numbers on the wallet pages, in the words the plan's glossary uses
// (docs/WALLET_PLAN.md): full amounts with separators, rates per cycle, and
// lengths of time from the contract's seconds.
import { formatUnits, parseUnits } from 'viem';

/** The contract's "none" (type(uint256).max) for blockedFrom and nextDue. */
export const NONE = 2n ** 256n - 1n;

/** Token amount → "12,345.67", cut (not rounded) to `dp` decimals. An amount too small for `dp` shows its first two significant digits ("0.000021"), never 0. */
export function formatAmount(value: bigint, decimals: number, dp = 2): string {
  const [int, frac = ''] = formatUnits(value, decimals).split('.');
  let cut = frac.slice(0, dp).replace(/0+$/, '');
  if (!cut && int === '0' && value > 0n) cut = frac.slice(0, frac.search(/[1-9]/) + 2).replace(/0+$/, '');
  return BigInt(int).toLocaleString('en-US') + (cut ? `.${cut}` : '');
}

/**
 * What was typed in an amount field, shown the way amounts are written on
 * these pages: digits, commas between thousands, a period before decimals.
 * The commas are put where they belong whatever was typed ("10500",
 * "10,500" and "1,05,00" all show as "10,500"; "1000,500" as "1,000,500"),
 * so the field always reads as the number that will be sent. A comma is
 * never a decimal: only a period is. Anything else typed or pasted (spaces,
 * a currency sign, a second period) is dropped.
 */
export function groupAmount(typed: string): string {
  const [int, ...rest] = typed.replace(/[^\d.]/g, '').split('.');
  const whole = int.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, ',');
  return rest.length ? `${whole || '0'}.${rest.join('')}` : whole;
}

/**
 * For an amount input's onChange: the field's text with its commas put right
 * (groupAmount), and the caret kept after the same digit it was after, so
 * typing or deleting in the middle of a number doesn't jump to the end.
 */
export function typedAmount(el: HTMLInputElement): string {
  const next = groupAmount(el.value);
  const kept = (text: string) => text.replace(/[^\d.]/g, '').length;
  const before = kept(el.value.slice(0, el.selectionStart ?? el.value.length));
  let at = 0;
  for (let seen = 0; at < next.length && seen < before; at++) if (/[\d.]/.test(next[at])) seen++;
  // After React has written the new text, which puts the caret at the end.
  requestAnimationFrame(() => {
    if (document.activeElement === el && el.value === next) el.setSelectionRange(at, at);
  });
  return next;
}

/**
 * Typed amount → token units: 0 when empty, null when it isn't a number or
 * has more decimals than the token (parseUnits would round those, sometimes up).
 */
export function parseAmount(text: string, decimals: number): bigint | null {
  const typed = text.trim();
  if (!typed) return 0n;
  // Commas only group thousands (groupAmount keeps them in place as it's typed).
  const clean = typed.replace(/,/g, '');
  if (!/^\d*\.?\d*$/.test(clean) || !/\d/.test(clean)) return null;
  if ((clean.split('.')[1] ?? '').length > decimals) return null;
  try {
    return parseUnits(clean, decimals);
  } catch {
    return null;
  }
}

/** Token amount → "10,000.5" in full, for an amount input. */
export const fieldAmount = (v: bigint, decimals: number) => formatAmount(v, decimals, decimals);

/** The contracts' rate scale: 1e8 = 100%. */
export const PCT = 100_000_000n;

/** "≈ 26.4% a year" for cycles of a day or more (5-minute sandbox cycles would read absurdly). */
export function perYear(rate: bigint, cycle: bigint): string | null {
  if (cycle < 86_400n) return null;
  const y = (Number(rate) / 1e6) * ((365 * 86400) / Number(cycle));
  return `≈ ${y >= 1000 ? Math.round(y).toLocaleString('en-US') : +y.toFixed(2)}% a year`;
}

/** 1e8-precision rate → "2.5" (percent, without the sign, for "{rate}% per cycle"). */
export function ratePercent(rate: bigint): string {
  return (Number(rate) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 4 });
}

/** 1e8-precision rate → "2.5%". */
export const formatRate = (rate: bigint) => `${ratePercent(rate)}%`;

/** Investor class (Project.Class) → the page's word for it. */
export const CLASS_NAMES = ['None', 'US', 'International'] as const;

const UNITS = [
  ['year', 365 * 86400],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
] as const;

/** Seconds → "30 days", "5 years", "5 minutes": the largest unit that divides it exactly. */
export function formatDuration(seconds: bigint | number): string {
  const sec = Number(seconds);
  const [name, size] = UNITS.find(([, size]) => sec >= size && sec % size === 0) ?? UNITS[UNITS.length - 1];
  const n = sec / size;
  return `${n.toLocaleString('en-US')} ${name}${n === 1 ? '' : 's'}`;
}

/**
 * Unix time → "Nov 30" ("Nov 30, 2027" in another year), with the time of
 * day when cycles are shorter than a day.
 */
export function formatTime(unix: bigint, withTime: boolean): string {
  const date = new Date(Number(unix) * 1000);
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
