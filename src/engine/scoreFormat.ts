/**
 * Shared score, decimal, tie-break, and rank formatting utilities.
 *
 * Ensures consistent ASCII dot (`.`) decimal separators and exact half-point
 * precision across parsers, UI tables, CSV/HTML/TXT exports, and print views.
 * Never emits Unicode vulgar fraction halves (`½`, U+00BD) or mixed commas.
 */

const HALF_FRACTION_GLYPHS = '[½\u00BD]';
const SLASH_HALF_PATTERN = '1\\s*[/⁄]\\s*2';

export function parseNumericScore(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : NaN;
  }
  if (value === null || value === undefined) return NaN;

  const raw = String(value)
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .trim();

  if (!raw) return NaN;

  // Match optional sign + optional integer + half fraction glyph or 1/2
  const halfMatch = raw.match(
    new RegExp(`^([+-])?\\s*(?:(\\d+)\\s*)?(?:${HALF_FRACTION_GLYPHS}|${SLASH_HALF_PATTERN})$`)
  );
  if (halfMatch) {
    const sign = halfMatch[1] === '-' ? -1 : 1;
    const whole = halfMatch[2] ? Number(halfMatch[2]) : 0;
    return sign * (whole + 0.5);
  }

  // Standardize decimal comma to dot and strip spaces around sign
  const normalized = raw.replace(/\s+/g, '').replace(',', '.');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) {
    return NaN;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function normalizeHalfPointScore(value: unknown): number {
  const parsed = parseNumericScore(value);
  if (!Number.isFinite(parsed)) return NaN;

  const snappedHalf = Math.round(parsed * 2) / 2;
  if (Math.abs(parsed - snappedHalf) < 1e-6) {
    return Object.is(snappedHalf, -0) ? 0 : snappedHalf;
  }

  const rounded = Math.round(parsed * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatScore(value: unknown, fallback = '0.0'): string {
  const normalized = normalizeHalfPointScore(value);
  if (!Number.isFinite(normalized)) return fallback;
  return normalized.toFixed(1);
}

export function formatDecimalNumber(value: unknown, decimals?: number): string {
  if (value === null || value === undefined || value === '') return '';
  const parsed = typeof value === 'number'
    ? (Number.isFinite(value) ? value : NaN)
    : parseNumericScore(value);
  if (!Number.isFinite(parsed)) {
    return String(value).replace(/,/g, '.');
  }
  const clean = Object.is(parsed, -0) ? 0 : parsed;
  if (typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0) {
    return clean.toFixed(decimals);
  }
  return String(clean);
}

export function formatTieBreakValue(value: number, tieName: string): string {
  const numeric = Number.isFinite(Number(value)) ? Number(value) : 0;
  const clean = Object.is(numeric, -0) ? 0 : numeric;
  const text = String(tieName || '').trim();
  const idMatch = text.match(/\[([0-9]+)\]\s*$/);
  const id = idMatch ? Number(idMatch[1]) : 0;

  // Sonneborn-Berger (SB, SB/C1, SB/C2, SB:GP/C1) and Average of Opponents' Buchholz (AOB) -> 2 decimals
  if (
    id === 85 ||
    id === 77 ||
    /Sonneborn|Average of Opponents'?\s+Buchholz|\bSB(?:[:/\-\s]|$)|\bAOB(?:[:/\-\s]|$)/i.test(text)
  ) {
    return clean.toFixed(2);
  }

  // Buchholz family (BH, BH/C1, BH/C2, BH/M1, BH/M2, FB), Progressive (PS), Koya (KS) -> 1 decimal
  if (
    id === 84 ||
    id === 86 ||
    id === 87 ||
    /Buchholz|\bBH(?:[:/\-\s]|$)|\bFB(?:[:/\-\s]|$)|Progressive|\bPS(?:[:/\-\s]|$)|Koya|\bKS(?:[:/\-\s]|$)/i.test(text)
  ) {
    return clean.toFixed(1);
  }

  // Rating-based criteria (ARO, TPR, PTP, APRO, APPO) -> FIDE half-up integer
  if (
    id === 80 ||
    id === 88 ||
    /Average Rating of Opponents|Performance Tie-Break|\bARO(?:[:/\-\s]|$)|\bTPR(?:[:/\-\s]|$)|\bPTP(?:[:/\-\s]|$)|\bAPRO(?:[:/\-\s]|$)|\bAPPO(?:[:/\-\s]|$)/i.test(text)
  ) {
    return String(Math.floor(clean + 0.5));
  }

  // Integer / ordinal criteria (DE, WIN, WON, BPG, BWG, REP, etc.)
  const rounded = Math.round(clean);
  if (Math.abs(clean - rounded) < 1e-9) {
    return String(Object.is(rounded, -0) ? 0 : rounded);
  }
  return clean.toFixed(1);
}

export function formatStandingRank(rank: number, isTied: boolean): string {
  const numericRank = Number.isFinite(Number(rank)) && Number(rank) > 0 ? Math.trunc(Number(rank)) : 1;
  return isTied ? `${numericRank}=` : String(numericRank);
}
