import { z } from 'zod';
import { ABSENCE_REASONS, PRIORITIES, REGIONS, SKILLS, STATUSES } from './calendar';

/**
 * Input contracts, shared by the API routes (which validate every call, UI or agent) and the client.
 * Free text ("Thursday afternoon", "Technician 3") is accepted here and parsed by the services.
 */
// Numbers are accepted where text is expected ("job": 1042), so agents don't trip over JSON types.
const text = (max: number) =>
  z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string({ error: 'must be text' }).trim().max(max, { error: `must be at most ${max} characters` }));
const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), text(max).optional());
const oneOf = <T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values, { error: (issue) => `must be one of ${values.join(', ')}${issue.input === undefined ? '' : `, got "${String(issue.input)}"`}` });

export const FindSlotsInput = z.object({
  skill: oneOf(SKILLS).optional(),
  hours: z.coerce
    .number({ error: 'must be a number of hours, e.g. 2' })
    .int({ error: 'must be a whole number of hours (jobs are booked by the hour)' })
    .min(1, { error: 'must be at least 1' })
    .max(8, { error: 'must be at most 8 (one working day is 08:00–18:00)' })
    .optional(),
  when: optionalText(100),
  job: optionalText(20),
});
export type FindSlotsInput = z.infer<typeof FindSlotsInput>;

export const ScheduleInput = z.object({
  when: optionalText(100),
  technician: optionalText(40),
  region: oneOf(REGIONS).optional(),
  page_token: optionalText(40),
});
export type ScheduleInput = z.infer<typeof ScheduleInput>;

export const ProposalInput = z.object({
  kind: z.enum(['assign', 'reschedule']),
  job: z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string({ error: 'is required, e.g. "J-1042"' }).trim().min(1, { error: 'is required, e.g. "J-1042"' }).max(40)),
  technician: optionalText(40),
  when: optionalText(100),
});
export type ProposalInput = z.infer<typeof ProposalInput>;

export const ApplyInput = z.object({ hash: z.string({ error: 'is required' }).trim().min(8, { error: 'is required' }).max(64) });

export const SearchJobsInput = z.object({
  query: optionalText(80),
  status: oneOf(STATUSES).optional(),
  priority: oneOf(PRIORITIES).optional(),
  skill: oneOf(SKILLS).optional(),
  region: oneOf(REGIONS).optional(),
  technician: optionalText(40),
  when: optionalText(100),
  limit: z.coerce.number({ error: 'must be a number' }).int().min(1, { error: 'must be at least 1' }).max(20, { error: 'must be at most 20' }).optional(),
  page_token: optionalText(40),
});
export type SearchJobsInput = z.infer<typeof SearchJobsInput>;

export const CancelInput = z.object({
  reason: z.string({ error: 'is required: say why, e.g. "Customer called it off"' }).trim().min(3, { error: 'is required: say why, e.g. "Customer called it off"' }).max(200),
});

export const UtilizationInput = z.object({
  team: z
    .preprocess((v) => (typeof v === 'string' ? (v.toLowerCase() === 'all' ? 'all' : v.charAt(0).toUpperCase() + v.slice(1).toLowerCase()) : v), oneOf(['all', ...REGIONS] as const))
    .optional(),
  period: optionalText(100),
});
export type UtilizationInput = z.infer<typeof UtilizationInput>;

export const AbsenceInput = z.object({
  technician: z.string({ error: 'is required, e.g. "Technician 3"' }).trim().min(1, { error: 'is required, e.g. "Technician 3"' }).max(40),
  date: z.string({ error: 'is required, e.g. "2026-12-10"' }).trim().min(1, { error: 'is required, e.g. "2026-12-10"' }).max(20),
  reason: oneOf(ABSENCE_REASONS),
});
export type AbsenceInput = z.infer<typeof AbsenceInput>;

export const RoleInput = z.object({ role: z.enum(['dispatcher', 'viewer']) });

export const AuditInput = z.object({
  tool: z.string().trim().min(1).max(40),
  ok: z.boolean(),
  ms: z.number().int().min(0).max(3_600_000),
  input: z.unknown().optional(),
  message: optionalText(500),
  event: z.enum(['call', 'activated', 'cancel']).optional(),
});
