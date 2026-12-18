import type { YearInfo } from './types';

const YEAR_RE = /^\s*(\d{4})\s*(?:[–—-]\s*(\d{4}))?\s*$/;

/**
 * Handles single years and ranges written with en dash, em dash or hyphen.
 * Always returns the canonical en-dash label.
 */
export function parseYear(raw: unknown): YearInfo {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { value: raw, end: null, label: String(raw) };
  }
  const value = String(raw ?? '').trim();
  const match = value.match(YEAR_RE);
  if (!match) return { value: null, end: null, label: value };
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : null;
  return {
    value: start,
    end,
    label: end ? `${start}–${end}` : String(start),
  };
}

export function yearSpan(year: YearInfo): string {
  if (!year.label) return '—';
  if (year.value && year.end) {
    const span = year.end - year.value + 1;
    return `${year.label} · ${span} yrs`;
  }
  return year.label;
}
