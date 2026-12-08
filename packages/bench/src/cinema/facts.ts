import type { DatabaseSync } from 'node:sqlite';

/**
 * Expected answers for the cinema tasks, computed with plain SQL and a few lines of JS from the seeded database.
 * Deliberately a second, independent implementation: it does not call the app's services (no find_seats scoring,
 * no "when" parser), so a bug there cannot also hide here. The hall layout is written out again, too.
 */
export const SEATS_IN_ROW: Record<string, number> = { A: 14, B: 14, C: 15, D: 15, E: 16, F: 16, G: 17, H: 17, I: 18, J: 18, K: 18, L: 18 };
export const ROWS = Object.keys(SEATS_IN_ROW);
export const SEATS_PER_SHOW = Object.values(SEATS_IN_ROW).reduce((a, b) => a + b, 0); // 196
export const MIDDLE = ['E', 'F', 'G', 'H'];
export const BACK = ['I', 'J', 'K', 'L'];

export interface ShowRef {
  show: string;
  film: string;
  date: string;
  time: string;
}

export interface CinemaFacts {
  /** Task 1: free seats, Space drama Fri 11 Dec 20:00. */
  liveShow: ShowRef & { free: number };
  /** Task 2: the Saturday evening show with the most free seats. */
  saturdayEveningMostFree: ShowRef & { free: number; runnerUp: number };
  /** Task 3: the earliest evening Nordic thriller from Fri 11 Dec on with 4 free seats side by side in rows E–H. */
  nordic4Middle: ShowRef;
  /** Task 5: Family animation, Sat 12 Dec 13:00. */
  familySat13: ShowRef;
  /** Task 6: Nordic thriller Sat 12 Dec 21:00 (H7–H8 free there) and the booking to move. */
  nordicSat21: ShowRef;
  /** Task 9: free seats, Courtroom drama Sat 12 Dec 20:45 (a guest can read it). */
  courtroomSat2045: ShowRef & { free: number };
  /** Task 10: runtime of the film booked for Sunday. */
  sundayFilmRuntime: { booking: string; film: string; runtime: number };
}

export interface CinemaState {
  bookings: { id: string; user_id: string; show_id: string; seats: string; status: string; created_by: string }[];
  holds: { id: string; user_id: string; show_id: string; seats: string; status: string; created_by: string }[];
  refunds: { id: string; booking_id: string; reason: string; note: string | null; status: string; created_by: string }[];
  /** Seats sold per show (all tickets), to check that holds were made on free seats. */
  sold: Record<string, string[]>;
  shows: Record<string, ShowRef>;
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function shows(db: DatabaseSync): Record<string, ShowRef & { start: number }> {
  const rows = db.prepare('SELECT s.id, f.title, s.date, s.start_min FROM shows s JOIN films f ON f.id = s.film_id').all() as { id: string; title: string; date: string; start_min: number }[];
  return Object.fromEntries(rows.map((r) => [r.id, { show: r.id, film: r.title, date: r.date, time: hhmm(r.start_min), start: r.start_min }]));
}

function sold(db: DatabaseSync): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const t of db.prepare('SELECT show_id, seat FROM tickets').all() as { show_id: string; seat: string }[]) (out[t.show_id] ??= []).push(t.seat);
  return out;
}

function find(all: Record<string, ShowRef & { start: number }>, film: string, date: string, time: string): ShowRef & { start: number } {
  const s = Object.values(all).find((x) => x.film === film && x.date === date && x.time === time);
  if (!s) throw new Error(`Seed changed: no ${film} on ${date} at ${time}`);
  return s;
}

/** n free seats side by side in one of `rows`. */
function hasBlock(taken: Set<string>, rows: string[], n: number): boolean {
  return rows.some((row) => {
    let run = 0;
    for (let i = 1; i <= SEATS_IN_ROW[row]!; i++) {
      run = taken.has(`${row}${i}`) ? 0 : run + 1;
      if (run >= n) return true;
    }
    return false;
  });
}

export function readFacts(db: DatabaseSync): CinemaFacts {
  const all = shows(db);
  const s = sold(db);
  const free = (id: string) => SEATS_PER_SHOW - (s[id]?.length ?? 0);
  const ref = ({ show, film, date, time }: ShowRef) => ({ show, film, date, time });

  const live = find(all, 'Space drama', '2026-12-11', '20:00');

  const satEvening = Object.values(all)
    .filter((x) => x.date === '2026-12-12' && x.start >= 17 * 60)
    .map((x) => ({ ...x, free: free(x.show) }))
    .sort((a, b) => b.free - a.free);
  if (satEvening[0]!.free === satEvening[1]!.free) throw new Error('Seed changed: two Saturday evening shows tie for the most free seats');

  // Task 3: the earliest evening Nordic thriller from Friday on with 4 seats side by side in the middle rows
  const nordicEvenings = Object.values(all)
    .filter((x) => x.film === 'Nordic thriller' && x.date >= '2026-12-11' && x.start >= 17 * 60)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const first4 = nordicEvenings.find((x) => hasBlock(new Set(s[x.show] ?? []), MIDDLE, 4));
  if (!first4) throw new Error('Seed changed: no evening Nordic thriller with 4 seats together in the middle rows');
  if (first4.show === nordicEvenings[0]!.show) throw new Error('Seed changed: the first candidate already fits 4; task 3 would be trivial');

  const family = find(all, 'Family animation', '2026-12-12', '13:00');
  if (!hasBlock(new Set(s[family.show] ?? []), BACK, 4)) throw new Error('Seed changed: no 4 seats together in the back for task 5');
  const nordic = find(all, 'Nordic thriller', '2026-12-12', '21:00');
  if ((s[nordic.show] ?? []).some((x) => x === 'H7' || x === 'H8')) throw new Error('Seed changed: H7–H8 not free on Saturday 21:00 for task 6');
  const courtroom = find(all, 'Courtroom drama', '2026-12-12', '20:45');

  const sunday = db
    .prepare("SELECT b.id, f.title, f.runtime FROM bookings b JOIN shows s ON s.id = b.show_id JOIN films f ON f.id = s.film_id WHERE s.date = '2026-12-13' AND b.status = 'confirmed'")
    .all() as { id: string; title: string; runtime: number }[];
  if (sunday.length !== 1) throw new Error('Seed changed: task 10 needs exactly one booking on Sunday');

  return {
    liveShow: { ...ref(live), free: free(live.show) },
    saturdayEveningMostFree: { ...ref(satEvening[0]!), free: satEvening[0]!.free, runnerUp: satEvening[1]!.free },
    nordic4Middle: ref(first4),
    familySat13: ref(family),
    nordicSat21: ref(nordic),
    courtroomSat2045: { ...ref(courtroom), free: free(courtroom.show) },
    sundayFilmRuntime: { booking: sunday[0]!.id, film: sunday[0]!.title, runtime: sunday[0]!.runtime },
  };
}

export function readState(db: DatabaseSync): CinemaState {
  const all = shows(db);
  return {
    bookings: db.prepare('SELECT id, user_id, show_id, seats, status, created_by FROM bookings ORDER BY num').all() as unknown as CinemaState['bookings'],
    holds: db.prepare('SELECT id, user_id, show_id, seats, status, created_by FROM holds ORDER BY seq').all() as unknown as CinemaState['holds'],
    refunds: db.prepare('SELECT id, booking_id, reason, note, status, created_by FROM refunds ORDER BY seq').all() as unknown as CinemaState['refunds'],
    sold: sold(db),
    shows: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { show: v.show, film: v.film, date: v.date, time: v.time }])),
  };
}
