import {
  DAY_END,
  DAY_START,
  NEXT_MONDAY,
  THIS_MONDAY,
  TODAY,
  addDays,
  formatDay,
  formatRange,
  hhmm,
  isISODate,
  isWorkday,
  timeRange,
  weekDays,
  weekday,
  weekdayName,
  type ISODate,
} from './calendar';

/**
 * Free-text time expressions, as people and agents say them: "Thursday afternoon", "Thu 13:00",
 * "2026-12-10 13:00", "tomorrow morning", "Monday next week", "next week", "after 12:00".
 * Parsed in code and validated strictly; anything we can't read is an error that says what works.
 */
export interface When {
  /** Days, in order. Ranges ("next week") are Monday to Friday. */
  days: ISODate[];
  /** Window of hours, e.g. 12–18 for "afternoon". */
  from: number;
  to: number;
  /** An exact start hour ("13:00"), if one was given. */
  at?: number;
  /** "Thu 10 Dec, 12:00–18:00" */
  label: string;
}

export class WhenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WhenError';
  }
}

const EXAMPLES = 'Try "Thursday afternoon", "Thu 13:00", "2026-12-10", "tomorrow morning" or "next week".';

const WEEKDAY_WORDS: [RegExp, number][] = [
  [/^mon(day)?$/, 1],
  [/^tue(s|sday)?$/, 2],
  [/^wed(nesday)?$/, 3],
  [/^thu(r|rs|rsday)?$/, 4],
  [/^fri(day)?$/, 5],
  [/^sat(urday)?$/, 6],
  [/^sun(day)?$/, 0],
];
const MONTH_WORDS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FILLER = new Set(['on', 'at', 'in', 'the', 'of', 'for', 'and', 'starting', 'start', 'around', 'a', 'slot', 'day', 'o', 'clock', 'oclock', 'to', 'through', 'till', 'until', '-', '–']);

function weekdayNumber(word: string): number | null {
  for (const [re, n] of WEEKDAY_WORDS) if (re.test(word)) return n;
  return null;
}

function toHour(h: string, m: string | undefined, ampm: string | undefined): number {
  let hour = Number(h);
  if (m !== undefined && Number(m) !== 0) throw new WhenError(`Jobs start on the full hour: use ${hhmm(hour)} or ${hhmm(hour + 1)}.`);
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;
  if (hour > 23) throw new WhenError(`"${h}${m ? `:${m}` : ''}" is not a time of day. ${EXAMPLES}`);
  return hour;
}

function dateFromDayMonth(day: number, monthIndex: number, year?: number): ISODate {
  const thisYear = Number(TODAY.slice(0, 4));
  const make = (y: number) => `${y}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  let iso = make(year ?? thisYear);
  // "5 Jan" without a year means the next one
  if (!year && iso < TODAY && monthIndex < Number(TODAY.slice(5, 7)) - 1) iso = make(thisYear + 1);
  if (!isISODate(iso)) throw new WhenError(`There is no ${day} ${MONTH_WORDS[monthIndex]}. ${EXAMPLES}`);
  return iso;
}

const TIME = String.raw`(\d{1,2})(?::(\d{2}))?\s*(am|pm)?`;

export function parseWhen(raw: string | undefined | null, fallback: 'today' | 'this_week' | 'two_weeks' = 'today'): When {
  let s = ` ${String(raw ?? '').toLowerCase().replace(/[,.;]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const original = String(raw ?? '').trim();
  let days: ISODate[] = [];
  let from = DAY_START;
  let to = DAY_END;
  let at: number | undefined;
  const take = (re: RegExp, fn: (...m: string[]) => void) => {
    s = s.replace(re, (...m: string[]) => {
      fn(...m);
      return ' ';
    });
  };

  // ISO dates
  take(/\b(\d{4}-\d{2}-\d{2})(?:t[\d:]+z?)?\b/g, (_m, d) => {
    if (!isISODate(d!)) throw new WhenError(`"${d}" is not a valid date. ${EXAMPLES}`);
    days.push(d!);
  });
  // "10 Dec", "10th of December 2026", "Dec 10", "December 10th"
  const month = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*`;
  take(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${month}(?:\s+(\d{4}))?\b`, 'g'), (_m, d, mon, y) => {
    days.push(dateFromDayMonth(Number(d), MONTH_WORDS.indexOf(mon!), y ? Number(y) : undefined));
  });
  take(new RegExp(String.raw`\b${month}\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?\b`, 'g'), (_m, mon, d, y) => {
    days.push(dateFromDayMonth(Number(d), MONTH_WORDS.indexOf(mon!), y ? Number(y) : undefined));
  });

  // Week ranges
  let weekScope: 'this' | 'next' | null = null;
  let bothWeeks = false;
  take(/\b(this week and next( week)?|next (two|2) weeks|(the )?two weeks|this and next week)\b/g, () => {
    bothWeeks = true;
  });
  take(/\b(this|next|coming) week\b/g, (_m, which) => {
    weekScope = which === 'this' ? 'this' : 'next';
  });

  // Relative days
  take(/\bday after tomorrow\b/g, () => days.push(addDays(TODAY, 2)));
  take(/\btoday\b/g, () => days.push(TODAY));
  take(/\btomorrow\b/g, () => days.push(addDays(TODAY, 1)));
  take(/\byesterday\b/g, () => days.push(addDays(TODAY, -1)));

  // Weekdays, with an optional "next" / "this" in front
  // A date given with its weekday ("Monday 14 Dec") names one day: the weekday must match it.
  const dated = [...days];
  let hadWeekday = false;
  take(/\b(?:(next|this|coming)\s+)?(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\b/g, (_m, prefix, word) => {
    const n = weekdayNumber(word!)!;
    hadWeekday = true;
    if (dated.length) {
      if (dated.some((d) => weekday(d) === n)) return;
      throw new WhenError(`${formatDay(dated[0]!)} is a ${weekdayName(dated[0]!)}, not a ${word}. ${EXAMPLES}`);
    }
    if (n === 0 || n === 6) throw new WhenError('Technicians work Monday to Friday, 08:00–18:00. Pick a weekday.');
    const scope = prefix === 'this' ? 'this' : prefix ? 'next' : null;
    let iso: ISODate;
    if (scope === 'this' || (!scope && weekScope === 'this')) iso = addDays(THIS_MONDAY, n - 1);
    else if (scope === 'next' || weekScope === 'next') iso = addDays(NEXT_MONDAY, n - 1);
    else iso = addDays(TODAY, (n - weekday(TODAY) + 7) % 7); // the next one, today included
    days.push(iso);
  });

  // Parts of the day
  take(/\b(evening|night|tonight)\b/g, () => {
    throw new WhenError('Technicians work 08:00–18:00. Try "afternoon" or a time like 15:00.');
  });
  take(/\bmorning\b/g, () => ((from = DAY_START), (to = 12)));
  take(/\bafternoon\b/g, () => ((from = 12), (to = DAY_END)));
  take(/\b(all|whole|full) day\b/g, () => ((from = DAY_START), (to = DAY_END)));
  take(/\b(noon|midday)\b/g, () => (at = 12));

  // Time ranges, "after" / "before", and single times
  take(new RegExp(String.raw`\b(?:from\s+|between\s+)?${TIME}\s*(?:-|–|to|until|and)\s*${TIME}\b`, 'g'), (_m, h1, m1, a1, h2, m2, a2) => {
    from = toHour(h1!, m1, a1 ?? a2);
    to = toHour(h2!, m2, a2);
  });
  take(new RegExp(String.raw`\b(?:after|from)\s+${TIME}\b`, 'g'), (_m, h, m, a) => (from = toHour(h!, m, a)));
  take(new RegExp(String.raw`\b(?:before|until|by)\s+${TIME}\b`, 'g'), (_m, h, m, a) => (to = toHour(h!, m, a)));
  take(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/g, (_m, h, m, a) => (at = toHour(h!, m, a)));
  take(/\b(\d{1,2})\s*(am|pm)\b/g, (_m, h, a) => (at = toHour(h!, undefined, a)));
  take(/\b(?:at|@)\s*(\d{1,2})(?:h)?\b/g, (_m, h) => (at = toHour(h!, undefined, undefined)));
  take(/\b(\d{1,2})h\b/g, (_m, h) => (at = toHour(h!, undefined, undefined)));

  // Whatever is left must be filler
  const leftover = s
    .split(/[\s'’]+/)
    .filter(Boolean)
    .filter((w) => !FILLER.has(w));
  if (leftover.length) throw new WhenError(`Could not read "${original}" (unclear: "${leftover.join(' ')}"). ${EXAMPLES}`);

  // Days
  if (!days.length) {
    if (bothWeeks) days = [...weekDays(THIS_MONDAY), ...weekDays(NEXT_MONDAY)];
    else if (weekScope === 'this') days = weekDays(THIS_MONDAY);
    else if (weekScope === 'next') days = weekDays(NEXT_MONDAY);
    else if (at !== undefined || from !== DAY_START || to !== DAY_END) days = [TODAY];
    else if (fallback === 'this_week') days = weekDays(THIS_MONDAY).filter((d) => d >= TODAY);
    else if (fallback === 'two_weeks') days = [...weekDays(THIS_MONDAY), ...weekDays(NEXT_MONDAY)].filter((d) => d >= TODAY);
    else days = [TODAY];
  } else if (days.length === 2 && (!hadWeekday || dated.length === 2) && days[0]! < days[1]!) {
    // "2026-12-10 to 2026-12-14": every workday in between
    const range: ISODate[] = [];
    for (let d = days[0]!; d <= days[1]!; d = addDays(d, 1)) if (isWorkday(d)) range.push(d);
    days = range;
  }
  days = [...new Set(days)].sort();
  if (days.length === 1 && !isWorkday(days[0]!)) throw new WhenError(`${formatRange(days)} is a weekend. Technicians work Monday to Friday.`);
  days = days.filter(isWorkday);

  // Hours
  if (at !== undefined) {
    if (at < DAY_START || at >= DAY_END) throw new WhenError(`Technicians work 08:00–18:00, so a job can start from 08:00 to 17:00, not ${hhmm(at)}.`);
    from = at;
  }
  if (from < DAY_START || to > DAY_END || from >= to)
    throw new WhenError(`Technicians work 08:00–18:00; "${timeRange(from, to)}" is outside that. ${EXAMPLES}`);

  const window = at !== undefined ? `, ${hhmm(at)}` : from !== DAY_START || to !== DAY_END ? `, ${timeRange(from, to)}` : '';
  return { days, from, to, ...(at !== undefined ? { at } : {}), label: `${formatRange(days)}${window}` };
}
