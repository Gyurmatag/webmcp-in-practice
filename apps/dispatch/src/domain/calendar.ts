/**
 * Dates are ISO strings ("2026-12-10"), times are whole hours (8 … 18). All math is in UTC so the
 * server and every browser agree. "Today" is fixed (APP_TODAY) so the seed gives the same answers.
 */
export type ISODate = string;

export const TODAY: ISODate = process.env.APP_TODAY ?? '2026-12-09';
export const DAY_START = 8;
export const DAY_END = 18;
export const WORKDAY_HOURS = DAY_END - DAY_START;
/** How far ahead anything can be planned. */
export const HORIZON_DAYS = 28;

export const SKILLS = ['electrical', 'gas', 'hvac'] as const;
export type Skill = (typeof SKILLS)[number];
export const REGIONS = ['North', 'South', 'East', 'West'] as const;
export type Region = (typeof REGIONS)[number];
export const PRIORITIES = ['urgent', 'normal', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const STATUSES = ['unassigned', 'scheduled', 'done', 'cancelled'] as const;
export type JobStatus = (typeof STATUSES)[number];
export const ABSENCE_REASONS = ['sick', 'training'] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number];

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const toMs = (iso: ISODate) => Date.parse(`${iso}T00:00:00Z`);
const fromMs = (ms: number): ISODate => new Date(ms).toISOString().slice(0, 10);

export function isISODate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(toMs(value)) && fromMs(toMs(value)) === value;
}
export const addDays = (iso: ISODate, days: number): ISODate => fromMs(toMs(iso) + days * DAY_MS);
export const daysBetween = (from: ISODate, to: ISODate): number => Math.round((toMs(to) - toMs(from)) / DAY_MS);
/** 0 = Sunday … 6 = Saturday */
export const weekday = (iso: ISODate): number => new Date(toMs(iso)).getUTCDay();
export const isWorkday = (iso: ISODate): boolean => weekday(iso) >= 1 && weekday(iso) <= 5;
export const mondayOf = (iso: ISODate): ISODate => addDays(iso, -((weekday(iso) + 6) % 7));
export const weekDays = (monday: ISODate): ISODate[] => [0, 1, 2, 3, 4].map((i) => addDays(monday, i));

export const THIS_MONDAY = mondayOf(TODAY);
export const NEXT_MONDAY = addDays(THIS_MONDAY, 7);
export const HORIZON_END = addDays(TODAY, HORIZON_DAYS);

/** "Thu 10 Dec" */
export function formatDay(iso: ISODate): string {
  const d = new Date(toMs(iso));
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
/** "Thursday 10 Dec 2026" */
export function formatDayLong(iso: ISODate): string {
  const d = new Date(toMs(iso));
  return `${WEEKDAYS_LONG[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export const weekdayName = (iso: ISODate) => WEEKDAYS_LONG[weekday(iso)]!;
export const monthName = (month: number) => MONTHS[month]!;
/** "13:00" */
export const hhmm = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
export const timeRange = (start: number, end: number) => `${hhmm(start)}–${hhmm(end)}`;
/** "Mon 7 Dec – Fri 11 Dec" or "Thu 10 Dec" */
export function formatRange(days: ISODate[]): string {
  if (!days.length) return '';
  const first = days[0]!;
  const last = days[days.length - 1]!;
  return first === last ? formatDay(first) : `${formatDay(first)} – ${formatDay(last)}`;
}

/** Technician and job ids: "T-3", "Technician 3", "3" → "T-3"; "J-1042", "1042", "job 1042" → "J-1042". */
export function normalizeTechnicianId(raw: unknown): string | null {
  const m = /^\s*(?:t-?|tech(?:nician)?\s*)?(\d{1,2})\s*$/i.exec(String(raw ?? ''));
  return m ? `T-${Number(m[1])}` : null;
}
export function normalizeJobId(raw: unknown): string | null {
  const m = /^\s*(?:j-?|job\s*)?(\d{4})\s*$/i.exec(String(raw ?? ''));
  return m ? `J-${m[1]}` : null;
}
export const technicianLabel = (id: string) => `Technician ${id.replace(/^T-/, '')}`;
export const jobNumber = (id: string) => id.replace(/^J-/, '');
