import 'server-only';
import { ALL_SEATS, AREA_ROWS, ROWS, SEATS_IN_ROW, areaLabel, formatHuf, seatNumber, seatRow, type Area, type Row } from '@/domain/calendar';
import type { FindSeatsInput } from '@/domain/schemas';
import type { SeatOption, SeatSuggestions, Showtime } from '@/domain/types';
import { invalid } from '../errors';
import type { User } from '../session';
import { assertBookable, resolveFilm, seatStates, showsFor } from './catalog';

/**
 * find_seats: the best free seats for a group. "Best" is what people ask the box office for: near the middle of a
 * row, in the rows a little behind the middle of the hall. Read-only: it suggests, hold_seats sets seats aside.
 */

const IDEAL_ROW = 6; // G: two thirds of the way back

function score(row: Row, from: number, to: number): number {
  const n = SEATS_IN_ROW[row];
  const centre = (from + to) / 2;
  return Math.abs(centre - (n + 1) / 2) / n + (0.6 * Math.abs(ROWS.indexOf(row) - IDEAL_ROW)) / ROWS.length;
}

function where(row: Row, from: number, to: number): string {
  const pos = ((from + to) / 2 - 1) / (SEATS_IN_ROW[row] - 1);
  return `row ${row}, ${pos < 0.3 ? 'left side' : pos > 0.7 ? 'right side' : 'centre'}`;
}

/** Free blocks of `count` seats side by side, best first, no two overlapping. */
function blocks(free: Set<string>, rows: Row[], count: number): SeatOption[] {
  const candidates: { row: Row; from: number; score: number }[] = [];
  for (const row of rows)
    for (let from = 1; from + count - 1 <= SEATS_IN_ROW[row]; from++) {
      let ok = true;
      for (let i = 0; i < count && ok; i++) ok = free.has(`${row}${from + i}`);
      if (ok) candidates.push({ row, from, score: score(row, from, from + count - 1) });
    }
  candidates.sort((a, b) => a.score - b.score);
  const used = new Set<string>();
  const options: SeatOption[] = [];
  for (const c of candidates) {
    const seats = Array.from({ length: count }, (_, i) => `${c.row}${c.from + i}`);
    if (seats.some((s) => used.has(s))) continue;
    seats.forEach((s) => used.add(s));
    options.push({ seats, row: where(c.row, c.from, c.from + count - 1) });
    if (options.length === 3) break;
  }
  return options;
}

/** The best single seats, when the group doesn't need to sit together. */
function singles(free: Set<string>, rows: Row[], count: number): SeatOption[] {
  const best = [...free]
    .filter((s) => rows.includes(seatRow(s)))
    .sort((a, b) => score(seatRow(a), seatNumber(a), seatNumber(a)) - score(seatRow(b), seatNumber(b), seatNumber(b)))
    .slice(0, count);
  if (best.length < count) return [];
  return [{ seats: best, row: [...new Set(best.map(seatRow))].map((r) => `row ${r}`).join(', ') }];
}

/** Picks the one show that `film` + `when` mean, or explains which shows there are. */
async function pickShow(filmRaw: string, whenRaw: string): Promise<Showtime> {
  const f = await resolveFilm(filmRaw);
  const { label, shows, sameDays } = await showsFor(f.id, whenRaw);
  const list = (xs: Showtime[]) => xs.map((s) => `${s.time} (${s.show})`).join(', ');
  if (shows.length === 1) return shows[0]!;
  if (shows.length > 1) {
    const oneDay = new Set(shows.map((s) => s.day)).size === 1;
    const text = oneDay ? list(shows) : shows.map((s) => `${s.day} ${s.time} (${s.show})`).join(', ');
    throw invalid(`${f.title} has ${shows.length} shows in ${label}: ${text}. Say which one, e.g. "${shows[0]!.day} ${shows[0]!.time}".`);
  }
  if (sameDays.length) throw invalid(`${f.title} has no show at that time (${label}). Shows on ${sameDays[0]!.day}: ${list(sameDays.filter((s) => s.day === sameDays[0]!.day))}.`);
  throw invalid(`${f.title} has no show in ${label}. find_showtimes lists its shows.`);
}

export async function findSeats(user: User, input: FindSeatsInput): Promise<SeatSuggestions> {
  const s = await pickShow(input.film, input.when);
  assertBookable(s);
  const together = input.together ?? true;
  const area: Area | undefined = input.area;
  const rows = area ? AREA_ROWS[area] : [...ROWS];

  // Seats in the customer's own open hold count as free: a new hold replaces it.
  const states = await seatStates(s.show, user);
  const free = new Set(ALL_SEATS.filter((seat) => !states[seat] || states[seat] === 'held'));
  const freeInArea = [...free].filter((seat) => rows.includes(seatRow(seat))).length;
  const options = together ? blocks(free, rows, input.count) : singles(free, rows, input.count);

  const page = `/shows/${s.show}`;
  const what = `${input.count} seat${input.count === 1 ? '' : 's'}${together && input.count > 1 ? ' together' : ''}`;
  let next: string;
  if (options.length) {
    next = `To set seats aside, call hold_seats with show ${s.show} and one option's seats: it opens the seat map, where the customer confirms the hold. A hold is not a booking.`;
  } else if (freeInArea >= input.count && together) {
    next = `No ${what} in the ${area ?? 'hall'}: ${freeInArea} single seats are free there, but not side by side. Try another area, together: false, or another show.`;
  } else {
    next = `Only ${freeInArea} seat${freeInArea === 1 ? '' : 's'} free in the ${area ?? 'hall'}. Try another area or another show; find_showtimes shows free counts.`;
  }
  return {
    show: s.show,
    film: s.film,
    day: s.day,
    time: s.time,
    screen: s.screen,
    page,
    count: input.count,
    together,
    area: area ? areaLabel(area) : 'anywhere',
    free_in_area: freeInArea,
    price: `${formatHuf(s.price)} a seat`,
    options,
    next,
  };
}

/** Is every seat in `seats` a real seat of the hall? Returns the normalised list or throws a fixable error. */
export function checkSeats(raw: string[], normalize: (s: unknown) => string | null): string[] {
  const out: string[] = [];
  for (const r of raw) {
    const seat = normalize(r);
    if (!seat) {
      const m = /^\s*([a-l])\s*-?\s*(\d{1,3})\s*$/i.exec(String(r));
      if (m) throw invalid(`There is no seat ${m[1]!.toUpperCase()}${Number(m[2])}: row ${m[1]!.toUpperCase()} has seats 1–${SEATS_IN_ROW[m[1]!.toUpperCase() as Row]}.`);
      throw invalid(`"${r}" is not a seat. Seats are a row letter A–L and a number, e.g. "F9".`);
    }
    if (!out.includes(seat)) out.push(seat);
  }
  return out;
}
