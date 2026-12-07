import 'server-only';
import {
  DAY_END,
  DAY_START,
  HORIZON_END,
  TODAY,
  formatDay,
  formatDayLong,
  normalizeJobId,
  normalizeTechnicianId,
  timeRange,
  type ISODate,
  type Skill,
} from '@/domain/calendar';
import type { Absence, Job, Technician } from '@/domain/types';
import { getDb } from '../db';
import { invalid, notFound } from '../errors';

/** Shared queries and rules: who exists, who is busy when, and what "free" means. */

export async function technicians(): Promise<Technician[]> {
  const rows = await getDb().all<{ id: string; label: string; region: Technician['region']; skills: string }>(
    'SELECT id, label, region, skills FROM technicians ORDER BY sort',
  );
  return rows.map((r) => ({ ...r, skills: r.skills.split(',') as Skill[] }));
}

export async function technician(raw: unknown, field = 'technician'): Promise<Technician> {
  const all = await technicians();
  const id = normalizeTechnicianId(raw);
  const found = id ? all.find((t) => t.id === id) : undefined;
  if (!found)
    throw invalid(`${field}: no technician "${String(raw ?? '')}". Use T-1 … T-${all.length} or "Technician 1" … "Technician ${all.length}".`);
  return found;
}

export async function job(raw: unknown): Promise<Job> {
  const id = normalizeJobId(raw);
  if (!id) throw invalid(`job: "${String(raw ?? '')}" is not a job id. Job ids look like "J-1042"; search_jobs finds them.`);
  const row = await getDb().first<Job>('SELECT * FROM jobs WHERE id = ?', id);
  if (!row) throw notFound(`No job ${id}. Job ids look like "J-1042"; search_jobs finds them.`);
  return row;
}

export async function absences(days?: ISODate[]): Promise<Absence[]> {
  if (!days?.length) return getDb().all<Absence>('SELECT technician_id, date, reason FROM absences ORDER BY date, technician_id');
  return getDb().all<Absence>(
    `SELECT technician_id, date, reason FROM absences WHERE date IN (${days.map(() => '?').join(',')}) ORDER BY date, technician_id`,
    ...days,
  );
}

export interface Busy {
  start: number;
  end: number;
  job: string;
  kind: 'job' | 'proposal';
}

/**
 * What blocks a technician's day: scheduled or done jobs, plus open proposals (a proposed slot is
 * held until the dispatcher applies or rejects it). `ignoreJob` leaves out a job's own booking and
 * proposals, so a job can be moved within its own time.
 */
export async function busyOn(technicianId: string, date: ISODate, ignoreJob?: string): Promise<Busy[]> {
  const db = getDb();
  const jobs = await db.all<{ id: string; start_hour: number; hours: number }>(
    "SELECT id, start_hour, hours FROM jobs WHERE technician_id = ? AND date = ? AND status IN ('scheduled', 'done') AND id IS NOT ?",
    technicianId,
    date,
    ignoreJob ?? null,
  );
  const proposals = await db.all<{ job_id: string; start_hour: number; end_hour: number }>(
    "SELECT job_id, start_hour, end_hour FROM proposals WHERE technician_id = ? AND date = ? AND status = 'open' AND job_id IS NOT ?",
    technicianId,
    date,
    ignoreJob ?? null,
  );
  return [
    ...jobs.map((j) => ({ start: j.start_hour, end: j.start_hour + j.hours, job: j.id, kind: 'job' as const })),
    ...proposals.map((p) => ({ start: p.start_hour, end: p.end_hour, job: p.job_id, kind: 'proposal' as const })),
  ].sort((a, b) => a.start - b.start);
}

/** Free windows inside working hours, e.g. [[10, 12], [15, 18]]. */
export function freeWindows(busy: Busy[]): [number, number][] {
  const windows: [number, number][] = [];
  let cursor = DAY_START;
  for (const b of busy) {
    if (b.start > cursor) windows.push([cursor, b.start]);
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < DAY_END) windows.push([cursor, DAY_END]);
  return windows;
}

export async function absenceOf(technicianId: string, date: ISODate): Promise<Absence | null> {
  return getDb().first<Absence>('SELECT technician_id, date, reason FROM absences WHERE technician_id = ? AND date = ?', technicianId, date);
}

/** Planning happens from today up to the horizon. */
export function assertPlannable(date: ISODate): void {
  if (date < TODAY) throw invalid(`${formatDayLong(date)} is in the past. Today is ${formatDayLong(TODAY)}.`);
  if (date > HORIZON_END) throw invalid(`${formatDay(date)} is too far ahead. The board plans up to ${formatDay(HORIZON_END)}.`);
}

export const describeBusy = (busy: Busy[]) =>
  busy.map((b) => `${timeRange(b.start, b.end)} (${b.job}${b.kind === 'proposal' ? ', proposed' : ''})`).join(', ');
export const describeWindows = (windows: [number, number][]) => (windows.length ? windows.map(([a, b]) => timeRange(a, b)).join(', ') : 'none');
