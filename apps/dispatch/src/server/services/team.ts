import 'server-only';
import {
  ABSENCE_REASONS,
  NEXT_MONDAY,
  THIS_MONDAY,
  WORKDAY_HOURS,
  formatDay,
  formatRange,
  isISODate,
  isWorkday,
  timeRange,
  weekDays,
  type AbsenceReason,
  type ISODate,
} from '@/domain/calendar';
import type { AbsenceInput, UtilizationInput } from '@/domain/schemas';
import type { Technician } from '@/domain/types';
import { parseWhen } from '@/domain/when';
import { getDb } from '../db';
import { conflict, invalid } from '../errors';
import { requireDispatcher, type User } from '../session';
import { record } from './audit';
import { absences, assertPlannable, technician as loadTechnician, technicians } from './data';

/**
 * Utilization = booked hours (scheduled and done jobs) / available hours (8 h-days … here 08–18,
 * 10 h per workday, minus absence days), per technician and for the team (= region).
 */
async function utilizationRows(techs: Technician[], days: ISODate[]) {
  const absent = await absences(days);
  const inDays = `(${days.map(() => '?').join(',')})`;
  const booked = await getDb().all<{ technician_id: string; hours: number }>(
    `SELECT technician_id, SUM(hours) AS hours FROM jobs WHERE status IN ('scheduled', 'done') AND date IN ${inDays} GROUP BY technician_id`,
    ...days,
  );
  return techs.map((t) => {
    const absentDays = absent.filter((a) => a.technician_id === t.id);
    const available = (days.length - absentDays.length) * WORKDAY_HOURS;
    const hours = booked.find((b) => b.technician_id === t.id)?.hours ?? 0;
    return {
      technician: t.id,
      name: t.label,
      region: t.region,
      booked_h: hours,
      available_h: available,
      utilization_pct: available ? Math.round((hours / available) * 100) : 0,
      ...(absentDays.length ? { absent: absentDays.map((a) => `${formatDay(a.date)} (${a.reason})`) } : {}),
    };
  });
}

export async function getUtilization(_user: User, input: UtilizationInput) {
  const when = parseWhen(input.period, 'today');
  // Nothing given → this week
  const days = input.period ? when.days : weekDays(THIS_MONDAY);
  const team = input.team ?? 'all';
  const techs = (await technicians()).filter((t) => team === 'all' || t.region === team);
  const rows = await utilizationRows(techs, days);
  const booked = rows.reduce((s, r) => s + r.booked_h, 0);
  const available = rows.reduce((s, r) => s + r.available_h, 0);
  return {
    team: team === 'all' ? 'all teams' : `${team} team`,
    period: formatRange(days),
    utilization_pct: available ? Math.round((booked / available) * 100) : 0,
    booked_h: booked,
    available_h: available,
    technicians: rows,
  };
}

/** The /team page: technicians, utilization this week and next, upcoming absences. */
export async function teamOverview() {
  const techs = await technicians();
  const [thisWeek, nextWeek, absent] = await Promise.all([
    utilizationRows(techs, weekDays(THIS_MONDAY)),
    utilizationRows(techs, weekDays(NEXT_MONDAY)),
    absences(),
  ]);
  return {
    technicians: techs.map((t, i) => ({ ...t, this_week: thisWeek[i]!, next_week: nextWeek[i]! })),
    absences: absent,
  };
}

/** Record an absence. Called by the report_absence form (the user clicks Save absence). */
export async function reportAbsence(user: User, input: AbsenceInput, initiator: 'agent' | 'ui') {
  requireDispatcher(user);
  const tech = await loadTechnician(input.technician);
  const date = input.date.trim();
  if (!isISODate(date)) throw invalid(`date must be a day like "2026-12-10", got "${input.date}".`);
  if (!isWorkday(date)) throw invalid(`${formatDay(date)} is a weekend; technicians only work Monday to Friday.`);
  assertPlannable(date);
  const reason = input.reason as AbsenceReason;
  if (!ABSENCE_REASONS.includes(reason)) throw invalid(`reason must be one of ${ABSENCE_REASONS.join(', ')}.`);
  const db = getDb();
  const existing = await db.first<{ reason: string }>('SELECT reason FROM absences WHERE technician_id = ? AND date = ?', tech.id, date);
  if (existing) throw conflict(`${tech.label} is already marked absent on ${formatDay(date)} (${existing.reason}).`);
  await db.run(
    'INSERT INTO absences (technician_id, date, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
    tech.id,
    date,
    reason,
    initiator === 'agent' ? `${user.label} (filled by the assistant)` : user.label,
    new Date().toISOString(),
  );
  const affected = await db.all<{ id: string; title: string; start_hour: number; hours: number }>(
    "SELECT id, title, start_hour, hours FROM jobs WHERE technician_id = ? AND date = ? AND status = 'scheduled' ORDER BY start_hour",
    tech.id,
    date,
  );
  await record({
    actor: user.label,
    source: 'app',
    action: 'absence.recorded',
    ok: true,
    detail: `${tech.label}, ${formatDay(date)}, ${reason}${initiator === 'agent' ? ' (form filled by the assistant)' : ''}`,
  });
  return {
    technician: tech.id,
    name: tech.label,
    date,
    day: formatDay(date),
    reason,
    affected_jobs: affected.map((j) => ({ job: j.id, title: j.title, time: timeRange(j.start_hour, j.start_hour + j.hours) })),
    message: `${tech.label} is marked absent on ${formatDay(date)} (${reason}).${
      affected.length ? ` ${affected.length} job(s) need another technician: ${affected.map((j) => j.id).join(', ')}.` : ''
    }`,
  };
}
