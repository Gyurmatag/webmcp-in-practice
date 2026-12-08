import 'server-only';
import { TODAY, formatDay, formatHuf, formatSeats, hhmm, normalizeBookingId, type ISODate } from '@/domain/calendar';
import type { ListBookingsInput, RefundInput } from '@/domain/schemas';
import type { BookingView } from '@/domain/types';
import { getDb } from '../db';
import { conflict, invalid, notFound } from '../errors';
import { requireCustomer, type User } from '../session';
import { record } from './audit';

/** The customer's bookings, cancellations and refund requests. A guest has none. */

interface BookingRow {
  id: string;
  show_id: string;
  film_id: string;
  title: string;
  screen: string;
  date: ISODate;
  start_min: number;
  seats: string;
  total: number;
  status: 'confirmed' | 'cancelled';
  refund_id: string | null;
  refund_reason: string | null;
  refund_status: string | null;
}

const BOOKING_SQL = `
  SELECT b.id, b.show_id, s.film_id, f.title, sc.label AS screen, s.date, s.start_min, b.seats, b.total, b.status,
         r.id AS refund_id, r.reason AS refund_reason, r.status AS refund_status
  FROM bookings b
  JOIN shows s ON s.id = b.show_id JOIN films f ON f.id = s.film_id JOIN screens sc ON sc.id = s.screen_id
  LEFT JOIN refunds r ON r.id = (SELECT id FROM refunds WHERE booking_id = b.id ORDER BY seq DESC LIMIT 1)`;

function view(r: BookingRow): BookingView {
  return {
    booking: r.id,
    show: r.show_id,
    film_id: r.film_id,
    film: r.title,
    date: r.date,
    day: formatDay(r.date),
    time: hhmm(r.start_min),
    screen: r.screen,
    seats: r.seats.split(','),
    total: r.total,
    status: r.status,
    past: r.date < TODAY,
    ...(r.refund_id ? { refund: { request: r.refund_id, reason: r.refund_reason!, status: r.refund_status! } } : {}),
  };
}

export async function bookings(user: User): Promise<BookingView[]> {
  const rows = await getDb().all<BookingRow>(`${BOOKING_SQL} WHERE b.user_id = ? ORDER BY s.date, s.start_min, b.num`, user.id);
  return rows.map(view);
}

export async function booking(user: User, raw: string): Promise<BookingView> {
  const id = normalizeBookingId(raw);
  // Someone else's booking is "not found", not "forbidden": don't confirm it exists.
  const row = id ? await getDb().first<BookingRow>(`${BOOKING_SQL} WHERE b.id = ? AND b.user_id = ?`, id, user.id) : null;
  if (!row) throw notFound(`No booking ${raw} for ${user.label}. Booking ids look like B-2001; list_bookings lists them.`);
  return view(row);
}

/** list_bookings: small rows, upcoming by default. */
export async function listBookings(user: User, input: ListBookingsInput) {
  const status = input.status ?? 'upcoming';
  const all = await bookings(user);
  const picked = all.filter((b) => (status === 'all' ? true : status === 'past' ? b.past : !b.past && b.status === 'confirmed'));
  return {
    customer: user.role === 'guest' ? 'Guest (not signed in)' : user.label,
    status,
    bookings: picked.map((b) => ({
      booking: b.booking,
      film: b.film,
      day: b.day,
      time: b.time,
      screen: b.screen,
      seats: formatSeats(b.seats),
      ...(b.status === 'cancelled' ? { status: 'cancelled' } : {}),
      ...(b.refund ? { refund: `${b.refund.request} ${b.refund.status}` } : {}),
    })),
    ...(user.role === 'guest' ? { note: 'Guests have no bookings. Sign in to see yours.' } : status === 'upcoming' && all.length > picked.length ? { note: 'status "all" also shows past and cancelled bookings.' } : {}),
  };
}

export async function cancelBooking(user: User, raw: string, reason: string | undefined, initiator: 'agent' | 'ui') {
  requireCustomer(user);
  const b = await booking(user, raw);
  if (b.status === 'cancelled') throw conflict(`${b.booking} is already cancelled. Nothing changed.`);
  // A pending refund and a cancellation would both pay the ticket back: one or the other.
  const refund = await getDb().first<{ id: string }>("SELECT id FROM refunds WHERE booking_id = ? AND status = 'pending'", b.booking);
  if (refund) throw conflict(`${b.booking} has refund request ${refund.id} pending, which already asks for the money back. Nothing changed.`);
  if (b.past) throw conflict(`${b.booking} was on ${b.day}; a past booking can't be cancelled. For a problem with it, send a refund request.`);
  const now = new Date().toISOString();
  const ok = await getDb().batch(
    [
      ["UPDATE bookings SET status = 'cancelled', cancelled_at = ?, cancel_reason = ? WHERE id = ? AND user_id = ? AND status = 'confirmed'", now, reason ?? null, b.booking, user.id],
      ['DELETE FROM tickets WHERE booking_id = ?', b.booking],
    ],
    { claim: true },
  );
  if (!ok) throw conflict(`${b.booking} is already cancelled. Nothing changed.`);
  await record({
    actor: initiator === 'agent' ? `${user.label} (confirmed for the assistant)` : user.label,
    source: 'app',
    action: 'booking.cancelled',
    ref: b.booking,
    ok: true,
    detail: `${b.film}, ${b.day} ${b.time}, ${formatSeats(b.seats)}${reason ? `. Reason: ${reason}` : ''}`,
  });
  return {
    booking: b.booking,
    status: 'cancelled' as const,
    film: b.film,
    day: b.day,
    time: b.time,
    seats: formatSeats(b.seats),
    message: `${b.booking} is cancelled and seats ${formatSeats(b.seats)} are free again. ${formatHuf(b.total)} goes back to the card it was paid with.`,
  };
}

export async function requestRefund(user: User, input: RefundInput, initiator: 'agent' | 'ui') {
  requireCustomer(user);
  const b = await booking(user, input.booking);
  if (b.status === 'cancelled') throw conflict(`${b.booking} is cancelled: the ticket price has already gone back to the card. Nothing was sent.`);
  if (input.reason === 'Other' && !input.note) throw invalid('note is required when the reason is "Other": say what happened.');
  const open = await getDb().first<{ id: string }>("SELECT id FROM refunds WHERE booking_id = ? AND status = 'pending'", b.booking);
  if (open) throw conflict(`Refund request ${open.id} for ${b.booking} is already waiting for the box office. Nothing new was sent.`);
  const db = getDb();
  const seq = ((await db.first<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM refunds'))?.n ?? 0) + 1;
  const id = `R-${seq}`;
  const by = initiator === 'agent' ? `${user.label} (filled by the assistant)` : user.label;
  await db.run(
    "INSERT INTO refunds (id, seq, booking_id, reason, note, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)",
    id, seq, b.booking, input.reason, input.note ?? null, by, new Date().toISOString(),
  );
  await record({ actor: user.label, source: 'app', action: 'refund.requested', ref: b.booking, ok: true, detail: `${id}: ${input.reason}${input.note ? `, "${input.note}"` : ''}${initiator === 'agent' ? ' (form filled by the assistant)' : ''}` });
  return {
    refund: id,
    booking: b.booking,
    film: b.film,
    reason: input.reason,
    status: 'pending' as const,
    message: `Refund request ${id} for ${b.booking} (${b.film}, ${b.day}) is sent. The box office answers within 2 working days.`,
  };
}
