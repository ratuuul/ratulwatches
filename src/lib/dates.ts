/**
 * Date parser that accepts the formats the Media DB plugin can produce,
 * regardless of its `customDateFormat` setting:
 *   MM/DD/YYYY · YYYY-MM-DD · ISO datetime
 */
export function parseDate(raw: unknown): Date | null {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;

  let match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) {
    const date = new Date(Number(match[3]), Number(match[1]) - 1, Number(match[2]));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(date: Date | null, style: 'short' | 'long' = 'long'): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat('en-US', {
    month: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function toIso(date: Date | null): string | null {
  return date ? date.toISOString() : null;
}
