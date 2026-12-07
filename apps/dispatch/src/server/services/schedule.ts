import 'server-only';
import {
  HORIZON_END,
  TODAY,
  WORKDAY_HOURS,
  addDays,
  formatDay,
  formatRange,
  hhmm,
  isWorkday,
  timeRange,
  type ISODate,
} from '@/domain/calendar';
import type { FindSlotsInput, ScheduleInput } from '@/domain/schemas';
import type { FreeSlots, Job, Slot, Technician } from '@/domain/types';
import { parseWhen } from '@/domain/when';
import { getDb } from '../db';
import { invalid } from '../errors';
import type { User } from '../session';
import { listOpenProposals } from './proposals';
import { absences, busyOn, freeWindows, job as loadJob, technician as loadTechnician, technicians } from './data';

const MAX_SLOTS = 12;
const SCHEDULE_PAGE = 15;

/**
 * Free slots for a skill and length, or for a job (its skill and length). Read-only.
 * Returns free windows per technician and day; any full hour inside a window fits the job.
 */
export async function findFreeSlots(_user: User, input: FindSlotsInput): Promise<FreeSlots> {
  let forJob: Job | undefined;
  if (input.job) {
    forJob = await loadJob(input.job);
    if (forJob.status === 'done' || forJob.status === 'cancelled') throw invalid(`${forJob.id} is ${forJob.status}; there is nothing to schedule.`);
  }
  const skill = input.skill ?? forJob?.skill;
  const hours = input.hours ?? forJob?.hours;
  if (!skill) throw invalid('skill is required: one of electrical, gas, hvac.');
  if (!hours) throw invalid('hours is required: the job length in whole hours, e.g. 2.');

  const when = parseWhen(input.when, 'two_weeks');
  const days = when.days.filter((d) => d >= TODAY && d <= HORIZON_END);
  if (!days.length) {
    throw invalid(
      when.days.every((d) => d < TODAY)
        ? `${formatRange(when.days)} is in the past. Today is ${formatDay(TODAY)}; try "this week" or "next week".`
        : `${formatRange(when.days)} is too far ahead. The board plans up to ${formatDay(HORIZON_END)}.`,
    );
  }

  const qualified = (await technicians()).filter((t) => t.skills.includes(skill));
  const absent = new Set((await absences(days)).map((a) => `${a.technician_id}|${a.date}`));
  const slots: Slot[] = [];
  for (const date of days) {
    for (const tech of qualified) {
      if (absent.has(`${tech.id}|${date}`)) continue;
      for (const [start, end] of freeWindows(await busyOn(tech.id, date, forJob?.id))) {
        const from = Math.max(start, when.from);
        const to = Math.min(end, when.to);
        if (to - from >= hours) slots.push(slotView(tech, date, from, to));
      }
    }
  }
  if (!slots.length) throw invalid(await noSlotsMessage(skill, hours, when, days, qualified, forJob?.id));

  slots.sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from) || a.technician.localeCompare(b.technician, 'en', { numeric: true }));
  return {
    ...(forJob ? { job: forJob.id } : {}),
    skill,
    hours,
    when: when.label,
    slots: slots.slice(0, MAX_SLOTS),
    ...(slots.length > MAX_SLOTS ? { more: slots.length - MAX_SLOTS } : {}),
    hint: `Free windows. A ${hours}-hour job can start at any full hour that leaves ${hours} h before the window ends.`,
  };
}

function slotView(tech: Technician, date: ISODate, from: number, to: number): Slot {
  return { technician: tech.id, name: tech.label, region: tech.region, date, day: formatDay(date), from: hhmm(from), to: hhmm(to) };
}

/** "No gas technician is free for 2 h on Thu 10 Dec, 12:00–18:00. Next free: Fri 11 Dec 08:00–11:00 (Technician 7)." */
async function noSlotsMessage(
  skill: string,
  hours: number,
  when: ReturnType<typeof parseWhen>,
  days: ISODate[],
  qualified: Technician[],
  ignoreJob?: string,
): Promise<string> {
  const base = `No ${skill} technician is free for ${hours} h on ${when.label}.`;
  // Look ahead a few workdays, any time of day, for the next opening
  const last = days[days.length - 1]!;
  for (let date = addDays(last, 1), checked = 0; checked < 5 && date <= HORIZON_END; date = addDays(date, 1)) {
    if (!isWorkday(date)) continue;
    checked++;
    const absent = new Set((await absences([date])).map((a) => a.technician_id));
    for (const tech of qualified) {
      if (absent.has(tech.id)) continue;
      const fit = freeWindows(await busyOn(tech.id, date, ignoreJob)).find(([a, b]) => b - a >= hours);
      if (fit) return `${base} Next free: ${formatDay(date)} ${timeRange(fit[0], fit[1])} (${tech.label}, ${tech.region}). Try that day or another time of day.`;
    }
  }
  return `${base} Try another week or a shorter job.`;
}

/** The schedule for a day or range: jobs, open proposals, and booked / free hours per technician. Read-only. */
export async function getSchedule(_user: User, input: ScheduleInput) {
  const when = parseWhen(input.when, 'today');
  const days = when.days;
  let techs = await technicians();
  if (input.technician) {
    const t = await loadTechnician(input.technician);
    techs = techs.filter((x) => x.id === t.id);
  }
  if (input.region) techs = techs.filter((t) => t.region === input.region);
  if (!techs.length) throw invalid(`No technicians match. Regions are North, South, East and West.`);

  const page = parsePageToken(input.page_token);
  const ids = techs.map((t) => t.id);
  const inDays = `(${days.map(() => '?').join(',')})`;
  const inTechs = `(${ids.map(() => '?').join(',')})`;
  const db = getDb();
  const rows = await db.all<Pick<Job, 'id' | 'title' | 'technician_id' | 'date' | 'start_hour' | 'hours' | 'status' | 'priority'>>(
    `SELECT id, title, technician_id, date, start_hour, hours, status, priority FROM jobs
     WHERE status IN ('scheduled', 'done') AND date IN ${inDays} AND technician_id IN ${inTechs}
     ORDER BY date, start_hour, technician_id`,
    ...days,
    ...ids,
  );
  const proposals = await db.all<{ id: string; job_id: string; technician_id: string; date: string; start_hour: number; end_hour: number }>(
    `SELECT id, job_id, technician_id, date, start_hour, end_hour FROM proposals
     WHERE status = 'open' AND date IN ${inDays} AND technician_id IN ${inTechs} ORDER BY date, start_hour`,
    ...days,
    ...ids,
  );
  const absent = await absences(days);

  const pageRows = rows.slice((page - 1) * SCHEDULE_PAGE, page * SCHEDULE_PAGE);
  const more = rows.length > page * SCHEDULE_PAGE;
  return {
    range: formatRange(days),
    ...(page === 1
      ? {
          technicians: techs.map((t) => {
            const absentDays = absent.filter((a) => a.technician_id === t.id);
            const booked = rows.filter((r) => r.technician_id === t.id).reduce((s, r) => s + r.hours, 0);
            const available = (days.length - absentDays.length) * WORKDAY_HOURS;
            return {
              technician: t.id,
              name: t.label,
              region: t.region,
              skills: t.skills.join(', '),
              booked_h: booked,
              free_h: Math.max(0, available - booked),
              ...(absentDays.length ? { absent: absentDays.map((a) => `${formatDay(a.date)} (${a.reason})`) } : {}),
            };
          }),
          ...(proposals.length
            ? {
                open_proposals: proposals.map((p) => ({
                  proposal: p.id,
                  job: p.job_id,
                  technician: p.technician_id,
                  day: formatDay(p.date),
                  time: timeRange(p.start_hour, p.end_hour),
                })),
              }
            : {}),
        }
      : {}),
    jobs: pageRows.map((r) => ({
      job: r.id,
      title: r.title,
      technician: r.technician_id,
      day: formatDay(r.date!),
      time: timeRange(r.start_hour!, r.start_hour! + r.hours),
      ...(r.status === 'done' ? { status: 'done' } : {}),
      ...(r.priority === 'urgent' ? { priority: 'urgent' } : {}),
    })),
    total_jobs: rows.length,
    ...(more ? { next_page_token: `page-${page + 1}` } : {}),
  };
}

export function parsePageToken(token: string | undefined): number {
  if (!token) return 1;
  const m = /^page-(\d{1,3})$/.exec(token);
  if (!m || Number(m[1]) < 1) throw invalid(`page_token "${token}" is not valid. Pass next_page_token from the previous result, or leave it out.`);
  return Number(m[1]);
}

/** Everything the board needs for one week: technicians, bookings, backlog, proposals, absences. */
export async function boardWeek(days: ISODate[]) {
  const db = getDb();
  const inDays = `(${days.map(() => '?').join(',')})`;
  const [techs, jobs, backlog, absent, proposals] = await Promise.all([
    technicians(),
    db.all<Job>(`SELECT * FROM jobs WHERE status IN ('scheduled', 'done') AND date IN ${inDays} ORDER BY date, start_hour`, ...days),
    db.all<Job>(
      "SELECT * FROM jobs WHERE status = 'unassigned' ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, due_date, num",
    ),
    absences(days),
    listOpenProposals(),
  ]);
  return { technicians: techs, jobs, backlog, absences: absent, proposals };
}

