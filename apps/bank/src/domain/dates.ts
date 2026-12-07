/** ISO dates (YYYY-MM-DD) and month helpers. Everything is UTC and relative to APP_TODAY. */
export const APP_TODAY: string = process.env.APP_TODAY ?? '2026-12-09';

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export function toDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

export function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

export function monthStart(year: number, month0: number): string {
  return toIso(new Date(Date.UTC(year, month0, 1)));
}

export function monthEnd(year: number, month0: number): string {
  return toIso(new Date(Date.UTC(year, month0 + 1, 0)));
}

/** "2026-11" → { year: 2026, month0: 10 } */
export function parseMonthKey(key: string): { year: number; month0: number } {
  const [y, m] = key.split('-').map(Number);
  return { year: y!, month0: m! - 1 };
}

export function monthKey(year: number, month0: number): string {
  return `${year}-${String(month0 + 1).padStart(2, '0')}`;
}

export function monthLabel(key: string): string {
  const { year, month0 } = parseMonthKey(key);
  return `${MONTH_NAMES[month0]} ${year}`;
}

export function todayParts(today = APP_TODAY) {
  const d = toDate(today);
  return { year: d.getUTCFullYear(), month0: d.getUTCMonth(), day: d.getUTCDate() };
}

export function formatDate(iso: string): string {
  const d = toDate(iso);
  return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]!.slice(0, 3)} ${d.getUTCFullYear()}`;
}
