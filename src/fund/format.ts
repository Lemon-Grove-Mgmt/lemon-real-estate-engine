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
 * What was typed, as digits with a decimal point, or null when it can't be
 * read safely. A comma is a thousands separator only in groups of three
 * ("10,000.50"); otherwise it's the decimal comma most of the world types,
 * and the only one a phone's keypad offers there ("10000,50", "10.000,50").
 * Stripping every comma would read "10000,50" as 1,000,050. A group never
 * starts with 0, so "0,125" is a decimal and not 125.
 */
function plainNumber(typed: string): string | null {
  if (!typed.includes(',')) return /^\d*\.?\d*$/.test(typed) ? typed : null;
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(typed)) return typed.replace(/,/g, '');
  if (/^[1-9]\d{0,2}(\.\d{3})+,\d*$/.test(typed)) return typed.replace(/\./g, '').replace(',', '.');
  if (/^\d*,\d*$/.test(typed)) return typed.replace(',', '.');
  return null;
}

/**
 * Typed amount → token units: 0 when empty, null when it isn't a number or
 * has more decimals than the token (parseUnits would round those, sometimes up).
 */
export function parseAmount(text: string, decimals: number): bigint | null {
  const typed = text.trim();
  if (!typed) return 0n;
  const clean = plainNumber(typed);
  if (clean === null || !/\d/.test(clean)) return null;
  if ((clean.split('.')[1] ?? '').length > decimals) return null;
  try {
    return parseUnits(clean, decimals);
  } catch {
    return null;
  }
}

/** Token amount → "10000.5", for an input (no separators). */
export const plainAmount = (v: bigint, decimals: number) => formatAmount(v, decimals, decimals).replace(/,/g, '');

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
