import 'server-only';
import { SEATS_PER_SCREEN, TODAY, formatDay, formatHuf, hhmm, normalizeShowId, type ISODate } from '@/domain/calendar';
import type { FindShowtimesInput } from '@/domain/schemas';
import type { Film, Review, SeatState, ShowDetail, Showtime } from '@/domain/types';
import { matchesWhen, parseWhen } from '@/domain/when';
import { getDb } from '../db';
import { conflict, invalid, notFound } from '../errors';
import type { User } from '../session';

/** Films, the programme and the seat map of one show. Read-only; guests can use all of it. */

interface ShowRow {
  id: string;
  num: number;
  film_id: string;
  title: string;
  runtime: number;
  rating: string;
  screen: string;
  date: ISODate;
  start_min: number;
  price: number;
  sold: number;
}

const SHOW_SQL = `
  SELECT s.id, s.num, s.film_id, f.title, f.runtime, f.rating, sc.label AS screen, s.date, s.start_min, s.price,
         (SELECT COUNT(*) FROM tickets t WHERE t.show_id = s.id) AS sold
  FROM shows s JOIN films f ON f.id = s.film_id JOIN screens sc ON sc.id = s.screen_id`;

/** Seats set aside by open holds, per show. */
export async function heldSeats(): Promise<Map<string, { user_id: string; hold: string; seats: string[] }[]>> {
  const rows = await getDb().all<{ id: string; user_id: string; show_id: string; seats: string }>("SELECT id, user_id, show_id, seats FROM holds WHERE status = 'open'");
  const map = new Map<string, { user_id: string; hold: string; seats: string[] }[]>();
  for (const r of rows) map.set(r.show_id, [...(map.get(r.show_id) ?? []), { user_id: r.user_id, hold: r.id, seats: r.seats.split(',') }]);
  return map;
}

function toShowtime(row: ShowRow, held: number): Showtime {
  return {
    show: row.id,
    film_id: row.film_id,
    film: row.title,
    date: row.date,
    day: formatDay(row.date),
    time: hhmm(row.start_min),
    start: row.start_min,
    screen: row.screen,
    free: SEATS_PER_SCREEN - row.sold - held,
    total: SEATS_PER_SCREEN,
    price: row.price,
    past: row.date < TODAY,
  };
}

export async function films(): Promise<Film[]> {
  return getDb().all<Film>('SELECT id, title, runtime, rating, genre, description FROM films ORDER BY sort');
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|a|an|film|movie|for|show|showing)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "space drama", "The Space Drama", "space-drama", "concert" → the film. Ambiguous or unknown → an error that lists the films. */
export async function resolveFilm(raw: string): Promise<Film> {
  const all = await films();
  const q = words(raw);
  const list = all.map((f) => f.title).join(', ');
  if (!q) throw invalid(`film is required. Films this week: ${list}.`);
  const exact = all.find((f) => words(f.title) === q || words(f.id) === q);
  if (exact) return exact;
  const partial = all.filter((f) => words(f.title).includes(q) || q.includes(words(f.title)));
  if (partial.length === 1) return partial[0]!;
  if (partial.length > 1) throw invalid(`"${raw}" matches ${partial.map((f) => f.title).join(' and ')}. Say which one.`);
  throw invalid(`No film called "${raw}" this week. Films: ${list}.`);
}

export async function film(id: string): Promise<Film & { reviews: Review[] }> {
  const f = (await films()).find((x) => x.id === id) ?? (await resolveFilm(id).catch(() => null));
  if (!f) throw notFound(`No film "${id}". Films: ${(await films()).map((x) => x.title).join(', ')}.`);
  const reviews = await getDb().all<Review>('SELECT author, stars, text FROM reviews WHERE film_id = ? ORDER BY id', f.id);
  return { ...f, reviews };
}

/** The whole programme with free-seat counts. */
export async function programme(): Promise<Showtime[]> {
  const held = await heldSeats();
  const rows = await getDb().all<ShowRow>(`${SHOW_SQL} ORDER BY s.date, s.start_min, s.screen_id`);
  return rows.map((r) => toShowtime(r, (held.get(r.id) ?? []).reduce((n, h) => n + h.seats.length, 0)));
}

const MAX_SHOWTIMES = 12;

/** find_showtimes: shows that match film / when / seats, soonest first. Only shows that can still be booked. */
export async function findShowtimes(input: FindShowtimesInput) {
  const when = parseWhen(input.when);
  const f = input.film ? await resolveFilm(input.film) : null;
  const all = (await programme()).filter((s) => !s.past && matchesWhen(when, s.date, s.start) && (!f || s.film_id === f.id) && (!input.seats || s.free >= input.seats));
  const shown = all.slice(0, MAX_SHOWTIMES);
  return {
    when: when.label,
    ...(f ? { film: f.title } : {}),
    ...(input.seats ? { seats: input.seats } : {}),
    found: all.length,
    showtimes: shown.map((s) => ({ show: s.show, film: s.film, day: s.day, time: s.time, screen: s.screen, free: s.free })),
    ...(all.length > shown.length ? { more: `${all.length - shown.length} more. Narrow it down with film or when.` } : {}),
    note: all.length
      ? 'free = seats still free. Each show has a seat map at /shows/<show>; find_seats suggests the best seats.'
      : `Nothing matches${f ? ` for ${f.title}` : ''} in ${when.label}. Try another day or time, or fewer seats.`,
  };
}

/** Shows of one film that match `when` (find_seats picks exactly one). */
export async function showsFor(filmId: string, raw: string): Promise<{ label: string; shows: Showtime[]; sameDays: Showtime[] }> {
  const when = parseWhen(raw);
  const all = (await programme()).filter((s) => s.film_id === filmId);
  return {
    label: when.label,
    shows: all.filter((s) => matchesWhen(when, s.date, s.start)),
    sameDays: all.filter((s) => when.days.includes(s.date)),
  };
}

async function showRow(id: string): Promise<ShowRow> {
  const showId = normalizeShowId(id);
  const row = showId ? await getDb().first<ShowRow>(`${SHOW_SQL} WHERE s.id = ?`, showId) : null;
  if (!row) throw notFound(`No show ${id}. Show ids look like S-1047; find_showtimes lists them.`);
  return row;
}

export async function show(id: string): Promise<Showtime> {
  const row = await showRow(id);
  const held = (await heldSeats()).get(row.id) ?? [];
  return toShowtime(row, held.reduce((n, h) => n + h.seats.length, 0));
}

export function assertBookable(s: Showtime): void {
  if (s.past) throw conflict(`${s.film} on ${s.day} at ${s.time} (${s.show}) has already been shown. Pick a show from today on.`);
}

/** Seat states of one show, as `user` sees them: their tickets, their hold, everyone else's seats. */
export async function seatStates(showId: string, user: User): Promise<Record<string, Exclude<SeatState, 'free'>>> {
  const db = getDb();
  const states: Record<string, Exclude<SeatState, 'free'>> = {};
  const tickets = await db.all<{ seat: string; user_id: string | null }>(
    'SELECT t.seat, b.user_id FROM tickets t LEFT JOIN bookings b ON b.id = t.booking_id WHERE t.show_id = ?',
    showId,
  );
  for (const t of tickets) states[t.seat] = t.user_id === user.id ? 'mine' : 'taken';
  for (const h of (await heldSeats()).get(showId) ?? []) for (const s of h.seats) states[s] = h.user_id === user.id ? 'held' : 'taken';
  return states;
}

export async function showDetail(id: string, user: User, hold: ShowDetail['hold']): Promise<ShowDetail> {
  const row = await showRow(id);
  const base = await show(row.id);
  return { ...base, runtime: row.runtime, rating: row.rating, seats: await seatStates(row.id, user), hold: hold && hold.show === row.id ? hold : null };
}

export const priceLabel = (s: Pick<Showtime, 'price'>) => `${formatHuf(s.price)} a seat`;
