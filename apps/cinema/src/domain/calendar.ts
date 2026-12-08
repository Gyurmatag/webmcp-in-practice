/**
 * Dates are ISO strings ("2026-12-11"), times are minutes after midnight (1200 = 20:00). All math is in UTC, so
 * the server and every browser agree. "Today" is fixed (APP_TODAY), so the seed gives the same answers every run.
 */
export type ISODate = string;

export const TODAY: ISODate = process.env.APP_TODAY ?? '2026-12-09';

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
/** 0 = Sunday … 6 = Saturday */
export const weekday = (iso: ISODate): number => new Date(toMs(iso)).getUTCDay();
export const mondayOf = (iso: ISODate): ISODate => addDays(iso, -((weekday(iso) + 6) % 7));

/** The programme: this week, Monday to Sunday. Shows from today on can be booked. */
export const WEEK_START = mondayOf(TODAY);
export const WEEK_END = addDays(WEEK_START, 6);
export const PROGRAMME_DAYS: ISODate[] = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(WEEK_START, i));
export const BOOKABLE_DAYS: ISODate[] = PROGRAMME_DAYS.filter((d) => d >= TODAY);
export const inProgramme = (iso: ISODate) => iso >= WEEK_START && iso <= WEEK_END;

/** "Fri 11 Dec" */
export function formatDay(iso: ISODate): string {
  const d = new Date(toMs(iso));
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
/** "Friday 11 December" */
export function formatDayLong(iso: ISODate): string {
  const d = new Date(toMs(iso));
  return `${WEEKDAYS_LONG[d.getUTCDay()]} ${d.getUTCDate()} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()]}`;
}
export const weekdayName = (iso: ISODate) => WEEKDAYS_LONG[weekday(iso)]!;
export const weekdayShort = (iso: ISODate) => WEEKDAYS[weekday(iso)]!;
export const dayOfMonth = (iso: ISODate) => new Date(toMs(iso)).getUTCDate();

/** 1200 → "20:00" */
export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
/** Sorted days as a label: "Fri 11 Dec", "Fri 11 Dec – Sun 13 Dec" (no gaps) or "Thu 10 Dec and Sat 12 Dec". */
export function formatRange(days: ISODate[]): string {
  if (!days.length) return '';
  const first = days[0]!;
  const last = days[days.length - 1]!;
  if (first === last) return formatDay(first);
  if (days.every((d, i) => d === addDays(first, i))) return `${formatDay(first)} – ${formatDay(last)}`;
  return `${days.slice(0, -1).map(formatDay).join(', ')} and ${formatDay(last)}`;
}

/** Prices in forints, per seat. */
export const priceFor = (startMin: number) => (startMin < 17 * 60 ? 2490 : 2990);
export const formatHuf = (amount: number) => `${amount.toLocaleString('en-US')} HUF`;

// ---------- The auditorium: rows A–L, the same layout in all four screens ----------

export const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'] as const;
export type Row = (typeof ROWS)[number];
export const SEATS_IN_ROW: Record<Row, number> = { A: 14, B: 14, C: 15, D: 15, E: 16, F: 16, G: 17, H: 17, I: 18, J: 18, K: 18, L: 18 };
export const SEATS_PER_SCREEN = ROWS.reduce((n, r) => n + SEATS_IN_ROW[r], 0);

export const AREAS = ['front', 'middle', 'back'] as const;
export type Area = (typeof AREAS)[number];
export const AREA_ROWS: Record<Area, Row[]> = { front: ['A', 'B', 'C', 'D'], middle: ['E', 'F', 'G', 'H'], back: ['I', 'J', 'K', 'L'] };
export const areaOf = (row: Row): Area => (AREAS.find((a) => AREA_ROWS[a].includes(row)) ?? 'middle');
export const areaLabel = (area: Area) => `${area} (rows ${AREA_ROWS[area][0]}–${AREA_ROWS[area][3]})`;

/** Every seat of a screen, in order: "A1" … "L18". */
export const ALL_SEATS: string[] = ROWS.flatMap((r) => Array.from({ length: SEATS_IN_ROW[r] }, (_, i) => `${r}${i + 1}`));
export const seatRow = (seat: string) => seat.charAt(0) as Row;
export const seatNumber = (seat: string) => Number(seat.slice(1));

/** "f9", "F 9", "F-9", "row F seat 9" → "F9"; null if it is not a seat of the layout. */
export function normalizeSeat(raw: unknown): string | null {
  const m = /^\s*(?:row\s*)?([a-l])\s*(?:-|,|\s|seat)*\s*(\d{1,2})\s*$/i.exec(String(raw ?? ''));
  if (!m) return null;
  const row = m[1]!.toUpperCase() as Row;
  const n = Number(m[2]);
  return n >= 1 && n <= SEATS_IN_ROW[row] ? `${row}${n}` : null;
}

/** Sorts seats by row, then number: F10 after F9. */
export const bySeat = (a: string, b: string) => ROWS.indexOf(seatRow(a)) - ROWS.indexOf(seatRow(b)) || seatNumber(a) - seatNumber(b);

/** "F9, F10" → "F9–F10" when they are one block in a row, else "F9, H3". */
export function formatSeats(seats: string[]): string {
  const sorted = [...seats].sort(bySeat);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && seatRow(sorted[j + 1]!) === seatRow(sorted[i]!) && seatNumber(sorted[j + 1]!) === seatNumber(sorted[j]!) + 1) j++;
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : sorted[i]!);
    i = j + 1;
  }
  return parts.join(', ');
}

// ---------- Ids ----------

/** "S-1047", "s1047", "1047", "show 1047" → "S-1047" */
export function normalizeShowId(raw: unknown): string | null {
  const m = /^\s*(?:s-?|show\s*)?(\d{4})\s*$/i.exec(String(raw ?? ''));
  return m ? `S-${m[1]}` : null;
}
/** "B-2003", "b2003", "2003", "booking 2003" → "B-2003" */
export function normalizeBookingId(raw: unknown): string | null {
  const m = /^\s*(?:b-?|booking\s*)?(\d{4})\s*$/i.exec(String(raw ?? ''));
  return m ? `B-${m[1]}` : null;
}
