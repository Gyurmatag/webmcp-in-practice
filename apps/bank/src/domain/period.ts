import { APP_TODAY, MONTH_NAMES, addDays, monthEnd, monthKey, monthStart, toDate, toIso, todayParts } from './dates';

export interface Period {
  from: string;
  to: string;
  /** Normalized label, e.g. "2026-11-01..2026-11-30" */
  label: string;
}

export class PeriodError extends Error {}

const EXAMPLES = '"last month", "November", "2026-10", "last 30 days", "this year" or "2026-10-01..2026-10-31"';

function period(from: string, to: string, today: string): Period {
  const clampedTo = to > today ? today : to;
  if (from > today) throw new PeriodError(`period starts after today (${today}). Use a past range, e.g. ${EXAMPLES}`);
  if (from > clampedTo) throw new PeriodError(`period start ${from} is after its end ${clampedTo}`);
  return { from, to: clampedTo, label: `${from}..${clampedTo}` };
}

function monthIndex(word: string): number {
  const w = word.toLowerCase();
  if (w.length < 3) return -1;
  return MONTH_NAMES.findIndex((m) => m.toLowerCase().startsWith(w));
}

/** A month name without a year means its most recent occurrence up to today. */
function monthRange(month0: number, year: number | undefined, today: string): [string, string] {
  const t = todayParts(today);
  const y = year ?? (month0 <= t.month0 ? t.year : t.year - 1);
  return [monthStart(y, month0), monthEnd(y, month0)];
}

/** Parse one endpoint: a date, a month key or a month name. Returns its [start, end]. */
function endpoint(raw: string, today: string): [string, string] | null {
  const s = raw.trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toDate(s).getTime())) return [s, s];
  const ym = /^(\d{4})-(\d{2})$/.exec(s);
  if (ym) {
    const month0 = Number(ym[2]) - 1;
    if (month0 < 0 || month0 > 11) return null;
    return [monthStart(Number(ym[1]), month0), monthEnd(Number(ym[1]), month0)];
  }
  const named = /^([a-z]+)\.?(?:\s+(\d{4}))?$/.exec(s);
  if (named) {
    const m = monthIndex(named[1]!);
    if (m >= 0) return monthRange(m, named[2] ? Number(named[2]) : undefined, today);
  }
  return null;
}

/**
 * Accept raw, human input ("last month", "11:00 to 15:00" style ranges) and resolve it
 * strictly against APP_TODAY. Throws PeriodError with an example the agent can use.
 */
export function parsePeriod(raw: string | undefined, today: string = APP_TODAY, fallback = 'all'): Period {
  const input = (raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ') || fallback;
  const t = todayParts(today);

  switch (input) {
    case 'all':
    case 'all time':
    case 'any':
    case 'everything':
      return period('2000-01-01', today, today);
    case 'today':
      return period(today, today, today);
    case 'yesterday':
      return period(addDays(today, -1), addDays(today, -1), today);
    case 'this month':
    case 'current month':
    case 'month to date':
      return period(monthStart(t.year, t.month0), today, today);
    case 'last month':
    case 'previous month':
    case 'past month': {
      const d = new Date(Date.UTC(t.year, t.month0 - 1, 1));
      return period(toIso(d), monthEnd(d.getUTCFullYear(), d.getUTCMonth()), today);
    }
    case 'this week':
    case 'last week': {
      const dow = (toDate(today).getUTCDay() + 6) % 7; // Monday = 0
      const monday = addDays(today, -dow - (input === 'last week' ? 7 : 0));
      return period(monday, addDays(monday, 6), today);
    }
    case 'this year':
    case 'year to date':
    case 'ytd':
      return period(`${t.year}-01-01`, today, today);
    case 'last year':
    case 'previous year':
      return period(`${t.year - 1}-01-01`, `${t.year - 1}-12-31`, today);
  }

  const lastN = /^(?:last|past|previous) (\d{1,3}) (day|week|month)s?$/.exec(input);
  if (lastN) {
    const n = Number(lastN[1]);
    if (n < 1) throw new PeriodError(`"${raw}" must cover at least one ${lastN[2]}`);
    if (lastN[2] === 'month') {
      const d = new Date(Date.UTC(t.year, t.month0 - n, t.day + 1));
      return period(toIso(d), today, today);
    }
    return period(addDays(today, -(n * (lastN[2] === 'week' ? 7 : 1)) + 1), today, today);
  }

  const quarter = /^q([1-4])(?: (\d{4}))?$/.exec(input);
  if (quarter) {
    const q = Number(quarter[1]) - 1;
    const y = quarter[2] ? Number(quarter[2]) : t.year;
    return period(monthStart(y, q * 3), monthEnd(y, q * 3 + 2), today);
  }

  const since = /^since (.+)$/.exec(input);
  if (since) {
    const start = endpoint(since[1]!, today);
    if (start) return period(start[0], today, today);
  }

  const range = /^(?:from )?(.+?) ?(?:\.\.|–|—| to | - |-(?=\s)| until )\s?(.+)$/.exec(input);
  if (range) {
    const a = endpoint(range[1]!, today);
    const b = endpoint(range[2]!, today);
    if (a && b) return period(a[0], b[1], today);
  }

  const single = endpoint(input, today);
  if (single) return period(single[0], single[1], today);

  throw new PeriodError(`could not understand period "${raw}". Try ${EXAMPLES}`);
}

/** Resolve raw month input ("October", "2026-10", "last month") to a month key "2026-10". */
export function parseMonth(raw: string, today: string = APP_TODAY): string {
  const p = parsePeriod(raw, today, '');
  const from = toDate(p.from);
  const key = monthKey(from.getUTCFullYear(), from.getUTCMonth());
  const end = monthEnd(from.getUTCFullYear(), from.getUTCMonth());
  const coversOneMonth = p.from === monthStart(from.getUTCFullYear(), from.getUTCMonth()) && (p.to === end || p.to === today);
  if (!coversOneMonth) throw new PeriodError(`"${raw}" is not a single month. Use a month such as "October" or "2026-10"`);
  return key;
}
