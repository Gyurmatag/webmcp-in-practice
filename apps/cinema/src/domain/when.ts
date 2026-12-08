import { BOOKABLE_DAYS, PROGRAMME_DAYS, TODAY, WEEK_END, WEEK_START, addDays, formatDay, formatRange, hhmm, inProgramme, isISODate, weekday, weekdayName, type ISODate } from './calendar';

/**
 * Free-text times, as people and agents say them: "Friday 20:00", "Friday evening", "tonight", "tomorrow
 * afternoon", "Sat 12 Dec 8pm", "this weekend", "after 18:00". Parsed in code and validated strictly; anything we
 * can't read is an error that says what works. The programme is this week, Monday 7 to Sunday 13 December.
 * A range of days ("Friday to Sunday", "Fri 11 Dec – Sun 13 Dec", "between Friday and Sunday") includes the days
 * in between.
 */
export interface When {
  /** Days, in order. */
  days: ISODate[];
  /** Window in minutes after midnight, e.g. 1020–1440 for "evening". */
  from: number;
  to: number;
  /** An exact start ("20:00"), if one was given. */
  at?: number;
  /** "Fri 11 Dec, 20:00" */
  label: string;
}

export class WhenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WhenError';
  }
}

const EXAMPLES = 'Try "Friday 20:00", "Friday evening", "tonight", "tomorrow afternoon" or "this weekend".';
const PROGRAMME = `The programme runs ${formatDay(WEEK_START)} – ${formatDay(WEEK_END)}`;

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
const FILLER = new Set(['on', 'at', 'in', 'the', 'of', 'for', 'and', 'this', 'starting', 'start', 'around', 'a', 'an', 'show', 'showing', 'screening', 'o', 'clock', 'oclock', 'to', 'through', 'till', 'until', '-', '–', 'any', 'time', 'week']);

function weekdayNumber(word: string): number | null {
  for (const [re, n] of WEEKDAY_WORDS) if (re.test(word)) return n;
  return null;
}

function toMinutes(h: string, m: string | undefined, ampm: string | undefined): number {
  let hour = Number(h);
  const min = m === undefined ? 0 : Number(m);
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;
  if (hour > 24 || min > 59 || (hour === 24 && min > 0)) throw new WhenError(`"${h}${m ? `:${m}` : ''}" is not a time of day. ${EXAMPLES}`);
  return hour * 60 + min;
}

function dateFromDayMonth(day: number, monthIndex: number, year?: number): ISODate {
  const iso = `${year ?? Number(TODAY.slice(0, 4))}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (!isISODate(iso)) throw new WhenError(`There is no ${day} ${MONTH_WORDS[monthIndex]}. ${EXAMPLES}`);
  return iso;
}

const TIME = String.raw`(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?`;

/** Parses `raw`; without a day it means today to Sunday (the shows that can still be booked). */
export function parseWhen(raw: string | undefined | null): When {
  let s = ` ${String(raw ?? '').toLowerCase().replace(/[,;§]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const original = String(raw ?? '').trim();
  const days: ISODate[] = [];
  let from = 0;
  let to = 24 * 60;
  let at: number | undefined;
  const take = (re: RegExp, fn: (...m: string[]) => void) => {
    s = s.replace(re, (...m: string[]) => {
      fn(...m);
      return ' ';
    });
  };
  // Every day expression pushes its day(s) and leaves a marker "§first:last§" (indexes into `days`), so ranges
  // between two of them ("Friday to Sunday", "tomorrow through the weekend") can be filled in afterwards.
  const push = (...d: ISODate[]) => {
    const first = days.length;
    days.push(...d);
    return ` §${first}:${days.length - 1}§ `;
  };
  const takeDays = (re: RegExp, fn: (...m: string[]) => ISODate[]) => {
    s = s.replace(re, (...m: string[]) => push(...fn(...m)));
  };
  /** Every day from `first` to `last`, both inside the programme (so at most 7). */
  const span = (first: ISODate, last: ISODate): ISODate[] => {
    for (const d of [first, last]) if (!inProgramme(d)) throw new WhenError(`${formatDay(d)} is outside the programme. ${PROGRAMME}.`);
    if (last < first) throw new WhenError(`"${original}" ends before it starts. ${EXAMPLES}`);
    const out: ISODate[] = [];
    for (let d = first; d <= last && out.length < 7; d = addDays(d, 1)) out.push(d);
    return out;
  };
  const month = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*`;
  const DASH = String.raw`(?:-|–|—)`;

  // Date ranges: "11-13 Dec", "December 11–13"
  takeDays(new RegExp(String.raw`\b(\d{1,2})\s*${DASH}\s*(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${month}(?:\s+(\d{4}))?\b`, 'g'), (_m, a, b, mon, y) =>
    span(dateFromDayMonth(Number(a), MONTH_WORDS.indexOf(mon!), y ? Number(y) : undefined), dateFromDayMonth(Number(b), MONTH_WORDS.indexOf(mon!), y ? Number(y) : undefined)),
  );
  takeDays(new RegExp(String.raw`\b${month}\s+(\d{1,2})\s*${DASH}\s*(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?\b`, 'g'), (_m, mon, a, b, y) =>
    span(dateFromDayMonth(Number(a), MONTH_WORDS.indexOf(mon!), y ? Number(y) : undefined), dateFromDayMonth(Number(b), MONTH_WORDS.indexOf(mon!), y ? Number(y) : undefined)),
  );
  // ISO dates
  takeDays(/\b(\d{4}-\d{2}-\d{2})(?:t[\d:]+z?)?\b/g, (_m, d) => {
    if (!isISODate(d!)) throw new WhenError(`"${d}" is not a valid date. ${EXAMPLES}`);
    return [d!];
  });
  // "11 Dec", "11th of December", "Dec 11"
  takeDays(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${month}(?:\s+(\d{4}))?\b`, 'g'), (_m, d, mon, y) => [
    dateFromDayMonth(Number(d), MONTH_WORDS.indexOf(mon!), y ? Number(y) : undefined),
  ]);
  takeDays(new RegExp(String.raw`\b${month}\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?\b`, 'g'), (_m, mon, d, y) => [
    dateFromDayMonth(Number(d), MONTH_WORDS.indexOf(mon!), y ? Number(y) : undefined),
  ]);

  // The weekend, and relative days
  take(/\bnext week\b/g, () => {
    throw new WhenError(`${PROGRAMME}; next week's programme isn't out yet.`);
  });
  takeDays(/\b(?:this |the )?weekend\b/g, () => [addDays(WEEK_START, 5), addDays(WEEK_START, 6)]);
  takeDays(/\bday after tomorrow\b/g, () => [addDays(TODAY, 2)]);
  takeDays(/\btonight\b/g, () => {
    from = 17 * 60;
    return [TODAY];
  });
  takeDays(/\btoday\b/g, () => [TODAY]);
  takeDays(/\btomorrow\b/g, () => [addDays(TODAY, 1)]);

  // A weekday right next to a date ("Fri 11 Dec", "11 Dec, Friday") must agree with it, and adds nothing.
  const WEEKDAY = '(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)';
  const agree = (word: string, first: string) => {
    const d = days[Number(first)]!;
    if (weekday(d) !== weekdayNumber(word)) throw new WhenError(`${formatDay(d)} is a ${weekdayName(d)}, not a ${word}. ${EXAMPLES}`);
  };
  s = s.replace(new RegExp(String.raw`\b${WEEKDAY}\s+(§(\d+):\d+§)`, 'g'), (_m, word: string, marker: string, first: string) => (agree(word, first), ` ${marker} `));
  s = s.replace(new RegExp(String.raw`(§(\d+):\d+§)\s+${WEEKDAY}\b`, 'g'), (_m, marker: string, first: string, word: string) => (agree(word, first), ` ${marker} `));
  // Other weekdays: always this week's (Monday to Sunday)
  takeDays(new RegExp(String.raw`\b(?:(next|this|coming)\s+)?${WEEKDAY}\b`, 'g'), (_m, prefix, word) => {
    const iso = addDays(WEEK_START, (weekdayNumber(word!)! + 6) % 7);
    if (prefix === 'next' && iso <= TODAY) throw new WhenError(`${PROGRAMME}; next ${word} isn't in it yet.`);
    return [iso];
  });

  // Ranges between two day expressions: every day from the first to the second. A part of the day may sit between
  // ("Friday evening to Sunday evening"); a time on each side would be a window across days, which isn't supported.
  const MARK = String.raw`§(\d+):(\d+)§`;
  const BETWEEN = String.raw`((?:\s+(?:morning|afternoon|evening|night|late))*)`;
  const range = (a: string, b: string, between = '') => {
    days.push(...span(days[Number(a)]!, days[Number(b)]!));
    return ` ${between} `;
  };
  if (new RegExp(String.raw`${MARK}\s+${TIME}\s*(?:${DASH}|to|through|thru|till|until)\s*(?:the\s+)?${MARK}\s+${TIME}`).test(s)) {
    throw new WhenError(`Give the days and the time window separately, e.g. "Friday to Sunday 18:00-21:00". ${EXAMPLES}`);
  }
  s = s.replace(new RegExp(String.raw`(?:\bfrom\s+)?${MARK}${BETWEEN}\s*(?:${DASH}|\bto\b|\bthrough\b|\bthru\b|\btill\b|\buntil\b)\s*(?:the\s+)?${MARK}`, 'g'), (_m, a: string, _a2: string, between: string, _b1: string, b: string) => range(a, b, between));
  s = s.replace(new RegExp(String.raw`\bbetween\s+${MARK}${BETWEEN}\s+and\s+(?:the\s+)?${MARK}`, 'g'), (_m, a: string, _a2: string, between: string, _b1: string, b: string) => range(a, b, between));
  // "from Friday", "Friday onwards": that day to Sunday
  s = s.replace(new RegExp(String.raw`\bfrom\s+${MARK}(?:\s+on(?:wards)?\b)?|${MARK}\s+on(?:wards)?\b`, 'g'), (_m, a1?: string, _a2?: string, b1?: string) => {
    days.push(...span(days[Number(a1 ?? b1)]!, WEEK_END));
    return ' ';
  });
  s = s.replace(/§\d+:\d+§/g, ' ');

  // Parts of the day
  take(/\bmorning\b/g, () => ((from = 0), (to = 12 * 60)));
  take(/\bafternoon\b/g, () => ((from = 12 * 60), (to = 17 * 60)));
  take(/\bevening\b/g, () => ((from = 17 * 60), (to = 24 * 60)));
  take(/\b(late|night)\b/g, () => ((from = 21 * 60), (to = 24 * 60)));
  take(/\b(noon|midday)\b/g, () => (at = 12 * 60));

  // Time ranges, "after" / "before", single times
  take(new RegExp(String.raw`\b(?:from\s+|between\s+)?${TIME}\s*(?:-|–|to|until|and)\s*${TIME}\b`, 'g'), (_m, h1, m1, a1, h2, m2, a2) => {
    from = toMinutes(h1!, m1, a1 ?? a2);
    to = toMinutes(h2!, m2, a2);
  });
  take(new RegExp(String.raw`\b(?:after|from)\s+${TIME}\b`, 'g'), (_m, h, m, a) => (from = toMinutes(h!, m, a)));
  take(new RegExp(String.raw`\b(?:before|until|by)\s+${TIME}\b`, 'g'), (_m, h, m, a) => (to = toMinutes(h!, m, a)));
  take(/\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/g, (_m, h, m, a) => (at = toMinutes(h!, m, a)));
  take(/\b(\d{1,2})\s*(am|pm)\b/g, (_m, h, a) => (at = toMinutes(h!, undefined, a)));
  take(/\b(?:at|@)\s*(\d{1,2})(?:h)?\b/g, (_m, h) => (at = toMinutes(h!, undefined, Number(h) < 10 ? 'pm' : undefined)));
  take(/\b(\d{1,2})h\b/g, (_m, h) => (at = toMinutes(h!, undefined, undefined)));

  const leftover = s
    .split(/[\s'’]+/)
    .filter(Boolean)
    .filter((w) => !FILLER.has(w));
  if (leftover.length) throw new WhenError(`Could not read "${original}" (unclear: "${leftover.join(' ')}"). ${EXAMPLES}`);

  let result = [...new Set(days)].sort();
  for (const d of result) if (!inProgramme(d)) throw new WhenError(`${formatDay(d)} is outside the programme. ${PROGRAMME}.`);
  if (!result.length) result = [...BOOKABLE_DAYS];
  if (from >= to) throw new WhenError(`"${original}" is an empty time window. ${EXAMPLES}`);

  const window = at !== undefined ? `, ${hhmm(at)}` : from !== 0 || to !== 24 * 60 ? `, ${hhmm(from)}–${to === 24 * 60 ? '24:00' : hhmm(to)}` : '';
  const label = (days.length ? formatRange(result) : `${formatDay(result[0]!)} – ${formatDay(result[result.length - 1]!)}`) + window;
  return { days: result, from, to, ...(at !== undefined ? { at } : {}), label };
}

/** Is a show at `start` (minutes) on `day` inside the window? An exact time matches only that start. */
export function matchesWhen(when: When, day: ISODate, start: number): boolean {
  if (!when.days.includes(day)) return false;
  if (when.at !== undefined) return start === when.at;
  return start >= when.from && start < when.to;
}

export const PROGRAMME_LABEL = `${formatDay(WEEK_START)} – ${formatDay(WEEK_END)}`;
export const ALL_PROGRAMME_DAYS = PROGRAMME_DAYS;
