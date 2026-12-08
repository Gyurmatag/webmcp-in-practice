import 'server-only';
import { createHash } from 'node:crypto';
import { bySeat, formatHuf, formatSeats, normalizeSeat } from '@/domain/calendar';
import type { HoldInput } from '@/domain/schemas';
import type { BookingView, HoldView } from '@/domain/types';
import { getDb } from '../db';
import { conflict, invalid, notFound } from '../errors';
import { requireCustomer, type User } from '../session';
import { record } from './audit';
import { assertBookable, seatStates, show as loadShow } from './catalog';
import { booking as loadBooking } from './bookings';
import { checkSeats } from './seats';

/**
 * The assistant holds, the customer confirms. hold_seats (and picking seats on the map) only creates a hold: seats
 * set aside, nothing paid, nothing booked. The booking happens when the customer clicks Confirm. A hold is bound to a
 * hash of its exact values (show, seats, customer); a new hold replaces ("supersedes") the customer's open one.
 */

interface HoldRow {
  id: string;
  seq: number;
  user_id: string;
  show_id: string;
  seats: string;
  total: number;
  hash: string;
  status: 'open' | 'superseded' | 'confirmed' | 'released';
  created_by: string;
  created_at: string;
  decided_at: string | null;
  booking_id: string | null;
}

export function holdHash(h: { user_id: string; show_id: string; seats: string; total: number }): string {
  return createHash('sha256').update([h.user_id, h.show_id, h.seats, h.total].join('|')).digest('hex');
}

const STATUS: Record<HoldRow['status'], HoldView['status']> = { open: 'held', superseded: 'replaced', confirmed: 'confirmed', released: 'released' };

async function view(row: HoldRow): Promise<HoldView> {
  const s = await loadShow(row.show_id);
  const seats = row.seats.split(',');
  return {
    hold: row.id,
    status: STATUS[row.status],
    show: s.show,
    film: s.film,
    day: s.day,
    time: s.time,
    screen: s.screen,
    seats,
    price_each: s.price,
    total: row.total,
    hash: row.hash,
    created_by: row.created_by === 'assistant' ? 'assistant' : 'customer',
    ...(row.booking_id ? { booking: row.booking_id } : {}),
  };
}

/** The customer's open hold, if any (one at a time). */
export async function openHold(user: User): Promise<HoldView | null> {
  const row = await getDb().first<HoldRow>("SELECT * FROM holds WHERE user_id = ? AND status = 'open' ORDER BY seq DESC LIMIT 1", user.id);
  return row ? view(row) : null;
}

export async function holdSeats(user: User, input: HoldInput, initiator: 'agent' | 'ui'): Promise<HoldView & { message: string; next: string }> {
  requireCustomer(user);
  const s = await loadShow(input.show);
  assertBookable(s);
  const seats = checkSeats(input.seats, normalizeSeat).sort(bySeat);
  const states = await seatStates(s.show, user);
  const mine = seats.filter((seat) => states[seat] === 'mine');
  if (mine.length) throw invalid(`${formatSeats(mine)} ${mine.length === 1 ? 'is' : 'are'} already booked by you for this show. list_bookings shows your bookings.`);
  const taken = seats.filter((seat) => states[seat] === 'taken');
  if (taken.length)
    throw invalid(`${formatSeats(taken)} ${taken.length === 1 ? 'is' : 'are'} taken for ${s.film} on ${s.day} at ${s.time}. find_seats suggests free seats side by side.`);

  const db = getDb();
  const current = await db.first<HoldRow>("SELECT * FROM holds WHERE user_id = ? AND status = 'open' ORDER BY seq DESC LIMIT 1", user.id);
  const total = seats.length * s.price;
  const draft = { user_id: user.id, show_id: s.show, seats: seats.join(','), total };
  const hash = holdHash(draft);
  const page = `/shows/${s.show}`;
  if (current && current.hash === hash) {
    return { ...(await view(current)), message: `${formatSeats(seats)} ${seats.length === 1 ? 'is' : 'are'} already held for you, not paid.`, next: `Nothing is booked until the customer clicks Confirm on ${page}.` };
  }

  const seq = ((await db.first<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM holds'))?.n ?? 0) + 1;
  const row: HoldRow = {
    id: `H-${seq}`,
    seq,
    ...draft,
    hash,
    status: 'open',
    created_by: initiator === 'agent' ? 'assistant' : 'customer',
    created_at: new Date().toISOString(),
    decided_at: null,
    booking_id: null,
  };
  await db.batch([
    ["UPDATE holds SET status = 'superseded', decided_at = ? WHERE user_id = ? AND status = 'open'", row.created_at, user.id],
    [
      'INSERT INTO holds (id, seq, user_id, show_id, seats, total, hash, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      row.id, row.seq, row.user_id, row.show_id, row.seats, row.total, row.hash, row.status, row.created_by, row.created_at,
    ],
  ]);
  const replaces = current ? ` (replaces ${current.id})` : '';
  await record({
    actor: initiator === 'agent' ? 'assistant' : user.label,
    source: 'app',
    action: 'hold.created',
    ref: s.show,
    ok: true,
    detail: `${row.id}: ${s.film}, ${s.day} ${s.time}, ${formatSeats(seats)}, ${formatHuf(total)}${replaces}`,
  });
  return {
    ...(await view(row)),
    message: 'Held for you, not paid. Nothing is booked until you confirm.',
    next: `Hold ${row.id} is on the seat map (${page}). Nothing is booked or paid until the customer clicks Confirm there.${current ? ` It replaces ${current.id}.` : ''}`,
  };
}

async function loadOpen(user: User, id: string): Promise<HoldRow> {
  const row = await getDb().first<HoldRow>('SELECT * FROM holds WHERE id = ? AND user_id = ?', id, user.id);
  if (!row) throw notFound(`No hold ${id}.`);
  if (row.status === 'confirmed') throw conflict(`Hold ${id} is already confirmed as ${row.booking_id}. Nothing changed.`);
  if (row.status === 'released') throw conflict(`Hold ${id} was released; the seats are free again.`);
  if (row.status === 'superseded') {
    const newer = await getDb().first<{ id: string }>('SELECT id FROM holds WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT 1', user.id, row.seq);
    throw conflict(`Hold ${id} was replaced by ${newer?.id ?? 'a newer hold'}. Check the seat map again.`);
  }
  return row;
}

/** The customer's click. Re-checks the seats, then books them; of two clicks exactly one books. */
export async function confirmHold(user: User, id: string, hash: string): Promise<BookingView> {
  requireCustomer(user);
  const row = await loadOpen(user, id);
  if (hash !== row.hash || holdHash(row) !== row.hash) throw conflict(`Hold ${id} changed since you saw it. Check the seat map again.`);
  const s = await loadShow(row.show_id);
  assertBookable(s);
  const seats = row.seats.split(',');
  const states = await seatStates(row.show_id, user);
  const gone = seats.filter((seat) => states[seat] === 'taken' || states[seat] === 'mine');
  if (gone.length) throw conflict(`${formatSeats(gone)} ${gone.length === 1 ? 'was' : 'were'} just sold. Pick other seats.`);

  const db = getDb();
  const num = ((await db.first<{ n: number }>('SELECT COALESCE(MAX(num), 2000) AS n FROM bookings'))?.n ?? 2000) + 1;
  const bookingId = `B-${num}`;
  const now = new Date().toISOString();
  const write = db.batch(
    [
      ["UPDATE holds SET status = 'confirmed', decided_at = ?, booking_id = ? WHERE id = ? AND hash = ? AND status = 'open'", now, bookingId, row.id, row.hash],
      [
        "INSERT INTO bookings (id, num, user_id, show_id, seats, total, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)",
        bookingId, num, user.id, row.show_id, row.seats, row.total, row.created_by === 'assistant' ? `${user.label} (held by the assistant)` : user.label, now,
      ],
      ...seats.map((seat): [string, string, string, string] => ['INSERT INTO tickets (show_id, seat, booking_id) VALUES (?, ?, ?)', row.show_id, seat, bookingId]),
    ],
    { claim: true },
  );
  // A seat sold between the check and the write breaks the tickets' primary key: nothing is written.
  const ok = await write.catch((error: unknown) => {
    if (String(error).includes('UNIQUE')) throw conflict('One of these seats was just sold. Pick other seats.');
    throw error;
  });
  if (!ok) await loadOpen(user, id); // throws the reason (confirmed by another click, replaced, released)
  await record({ actor: user.label, source: 'app', action: 'booking.confirmed', ref: bookingId, ok: true, detail: `${row.id} → ${bookingId}: ${s.film}, ${s.day} ${s.time}, ${formatSeats(seats)}, ${formatHuf(row.total)}` });
  return loadBooking(user, bookingId);
}

export async function releaseHold(user: User, id: string): Promise<HoldView> {
  requireCustomer(user);
  const row = await loadOpen(user, id);
  const now = new Date().toISOString();
  const { changes } = await getDb().run("UPDATE holds SET status = 'released', decided_at = ? WHERE id = ? AND status = 'open'", now, row.id);
  if (changes !== 1) await loadOpen(user, id);
  const s = await loadShow(row.show_id);
  await record({ actor: user.label, source: 'app', action: 'hold.released', ref: row.show_id, ok: true, detail: `${row.id}: ${s.film}, ${s.day} ${s.time}, ${formatSeats(row.seats.split(','))}` });
  return view({ ...row, status: 'released', decided_at: now });
}
