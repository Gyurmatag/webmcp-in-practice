import { z } from 'zod';
import { AREAS } from './calendar';

/**
 * Input contracts, shared by the API routes (which validate every call, UI or agent) and the client.
 * Free text ("Friday evening", "space drama", "F9") is accepted here and parsed by the services.
 */
// Numbers are accepted where text is expected ("show": 1047), so agents don't trip over JSON types.
const text = (max: number) =>
  z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string({ error: 'must be text' }).trim().max(max, { error: `must be at most ${max} characters` }));
const optionalText = (max: number) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), text(max).optional());
const required = (example: string, max = 60) =>
  z.preprocess(
    (v) => (typeof v === 'number' ? String(v) : v),
    z.string({ error: `is required, e.g. ${example}` }).trim().min(1, { error: `is required, e.g. ${example}` }).max(max),
  );
const oneOf = <T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values, { error: (issue) => `must be one of ${values.join(', ')}${issue.input === undefined ? '' : `, got "${String(issue.input)}"`}` });
const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean({ error: 'must be true or false' }));
const seatCount = z.coerce
  .number({ error: 'must be a number of seats, e.g. 2' })
  .int({ error: 'must be a whole number' })
  .min(1, { error: 'must be at least 1' })
  .max(10, { error: 'must be at most 10 (larger groups: call the box office)' });

export const FindShowtimesInput = z.object({
  film: optionalText(80),
  when: optionalText(100),
  seats: seatCount.optional(),
});
export type FindShowtimesInput = z.infer<typeof FindShowtimesInput>;

export const FindSeatsInput = z.object({
  film: required('"Space drama"', 80),
  when: required('"Friday 20:00"', 100),
  count: seatCount,
  together: bool.optional(),
  area: z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v), oneOf(AREAS)).optional(),
});
export type FindSeatsInput = z.infer<typeof FindSeatsInput>;

/** Seats as a list (["F9", "F10"]) or as text ("F9, F10"). */
const seatList = z.preprocess(
  (v) => (typeof v === 'string' ? v.split(/[,;]+|\s+and\s+/).map((s) => s.trim()).filter(Boolean) : v),
  z.array(text(12), { error: 'must be a list of seats, e.g. ["F9", "F10"]' }).min(1, { error: 'must name at least one seat, e.g. ["F9", "F10"]' }).max(10, { error: 'must be at most 10 seats' }),
);

export const HoldInput = z.object({
  show: required('"S-1047"', 20),
  seats: seatList,
});
export type HoldInput = z.infer<typeof HoldInput>;

export const ConfirmInput = z.object({ hash: z.string({ error: 'is required' }).trim().min(8, { error: 'is required' }).max(64) });

export const ListBookingsInput = z.object({
  status: oneOf(['upcoming', 'past', 'all'] as const).optional(),
});
export type ListBookingsInput = z.infer<typeof ListBookingsInput>;

export const CancelInput = z.object({
  reason: optionalText(200),
});

export const REFUND_REASONS = ["Can't make it", 'Seat problem', 'Other'] as const;
export const RefundInput = z.object({
  booking: required('"B-2003"', 20),
  reason: z.preprocess(
    (v) => (typeof v === 'string' ? (REFUND_REASONS.find((r) => r.toLowerCase().replace(/[’']/g, "'") === v.trim().toLowerCase().replace(/[’']/g, "'")) ?? v) : v),
    oneOf(REFUND_REASONS),
  ),
  note: optionalText(500),
});
export type RefundInput = z.infer<typeof RefundInput>;

export const RoleInput = z.object({ role: z.enum(['customer', 'guest']) });

export const AuditInput = z.object({
  tool: z.string().trim().min(1).max(40),
  ok: z.boolean(),
  ms: z.number().int().min(0).max(3_600_000),
  input: z.unknown().optional(),
  message: optionalText(500),
  event: z.enum(['call', 'activated', 'cancel']).optional(),
});
