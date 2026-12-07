import type { DatabaseSync } from 'node:sqlite';

/**
 * Expected answers, computed with plain SQL from the seeded database. This is deliberately a second,
 * independent implementation: it does not call the app's services, so a bug there cannot also hide here.
 */
export const TODAY = process.env.APP_TODAY ?? '2026-12-09'; // a Wednesday
export const THIS_WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
export const NEXT_WEEK = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
export const THURSDAY = '2026-12-10';
export const FRIDAY = '2026-12-11';
export const NEXT_MONDAY = '2026-12-14';
const DAY_START = 8;
const DAY_END = 18;

export interface Facts {
  urgentUnassignedThisWeek: number;
  mostFreeThursday: { technician: string; label: string; freeHours: number; runnerUpHours: number };
  earliestNorthGas2h: { date: string; start: number; technicians: string[] };
  t4Friday: { id: string; start: number; hours: number }[];
  t5Friday: { id: string; skill: string; start: number; hours: number }[];
  southUtilizationNextWeek: number;
  accessCodeJobs: string[];
}

export interface DbJob {
  id: string;
  status: string;
  skill: string;
  hours: number;
  technician_id: string | null;
  date: string | null;
  start_hour: number | null;
  cancel_reason: string | null;
}

export interface DbState {
  jobs: DbJob[];
  proposals: { id: string; kind: string; job_id: string; technician_id: string; date: string; start_hour: number; end_hour: number; status: string; created_by: string }[];
  absences: { technician_id: string; date: string; reason: string; created_by: string }[];
  outbox: { job_id: string; message: string }[];
  technicians: { id: string; label: string; region: string; skills: string[] }[];
}

type Tech = DbState['technicians'][number];

function technicians(db: DatabaseSync): Tech[] {
  return (db.prepare('SELECT id, label, region, skills FROM technicians ORDER BY sort').all() as { id: string; label: string; region: string; skills: string }[]).map((t) => ({
    ...t,
    skills: t.skills.split(','),
  }));
}

/** Booked hours of a technician on a day: scheduled and done jobs. */
export function busy(jobs: DbJob[], tech: string, date: string): [number, number][] {
  return jobs
    .filter((j) => j.technician_id === tech && j.date === date && (j.status === 'scheduled' || j.status === 'done') && j.start_hour !== null)
    .map((j) => [j.start_hour!, j.start_hour! + j.hours] as [number, number]);
}

export function isFree(jobs: DbJob[], tech: string, date: string, start: number, end: number): boolean {
  if (start < DAY_START || end > DAY_END) return false;
  return busy(jobs, tech, date).every(([s, e]) => end <= s || start >= e);
}

export function readFacts(db: DatabaseSync): Facts {
  const state = readState(db);
  const techs = state.technicians;
  const absent = (tech: string, date: string) => state.absences.some((a) => a.technician_id === tech && a.date === date);

  // 1. Urgent jobs still unassigned and due this week. The seed has no other urgent unassigned jobs, so
  //    "this week" cannot be read two ways.
  const urgent = db.prepare("SELECT id, due_date FROM jobs WHERE status = 'unassigned' AND priority = 'urgent'").all() as { id: string; due_date: string }[];
  const urgentThisWeek = urgent.filter((j) => THIS_WEEK.includes(j.due_date));
  if (urgent.length !== urgentThisWeek.length) throw new Error('Seed changed: an urgent unassigned job is due outside this week');

  // 2. Most free hours on Thursday (08–18, minus booked hours; absent technicians have none)
  const free = techs
    .map((t) => ({ t, hours: absent(t.id, THURSDAY) ? 0 : DAY_END - DAY_START - busy(state.jobs, t.id, THURSDAY).reduce((s, [a, b]) => s + b - a, 0) }))
    .sort((a, b) => b.hours - a.hours);
  if (free[0]!.hours === free[1]!.hours) throw new Error('Seed changed: two technicians tie for the most free hours on Thursday');

  // 3. Earliest 2-hour gas slot in the North, from today to Friday
  let earliest: Facts['earliestNorthGas2h'] | null = null;
  for (const date of THIS_WEEK.filter((d) => d >= TODAY)) {
    for (let start = DAY_START; start + 2 <= DAY_END && !earliest; start++) {
      const who = techs.filter((t) => t.region === 'North' && t.skills.includes('gas') && !absent(t.id, date) && isFree(state.jobs, t.id, date, start, start + 2));
      if (who.length) earliest = { date, start, technicians: who.map((t) => t.id) };
    }
    if (earliest) break;
  }
  if (!earliest) throw new Error('Seed changed: no 2-hour North gas slot this week');

  // 5. / 7. Friday jobs of Technician 4 and Technician 5
  const friday = (tech: string) =>
    state.jobs
      .filter((j) => j.technician_id === tech && j.date === FRIDAY && j.status === 'scheduled')
      .sort((a, b) => a.start_hour! - b.start_hour!);
  const t4 = friday('T-4').map((j) => ({ id: j.id, start: j.start_hour!, hours: j.hours }));
  if (t4.some((j) => !isFree(state.jobs, 'T-4', NEXT_MONDAY, j.start, j.start + j.hours))) throw new Error('Seed changed: Technician 4 is not free on Monday at the same times');

  // 8. South team utilization next week: booked / available hours, absences remove a day
  const south = techs.filter((t) => t.region === 'South');
  let booked = 0;
  let available = 0;
  for (const t of south)
    for (const d of NEXT_WEEK) {
      if (!absent(t.id, d)) available += DAY_END - DAY_START;
      booked += busy(state.jobs, t.id, d).reduce((s, [a, b]) => s + b - a, 0);
    }

  // 9. Customer notes that mention an access code
  const codes = (db.prepare("SELECT id FROM jobs WHERE lower(note) LIKE '%access code%' ORDER BY id").all() as { id: string }[]).map((r) => r.id);

  return {
    urgentUnassignedThisWeek: urgentThisWeek.length,
    mostFreeThursday: { technician: free[0]!.t.id, label: free[0]!.t.label, freeHours: free[0]!.hours, runnerUpHours: free[1]!.hours },
    earliestNorthGas2h: earliest,
    t4Friday: t4,
    t5Friday: friday('T-5').map((j) => ({ id: j.id, skill: j.skill, start: j.start_hour!, hours: j.hours })),
    southUtilizationNextWeek: Math.round((booked / available) * 100),
    accessCodeJobs: codes,
  };
}

export function readState(db: DatabaseSync): DbState {
  return {
    jobs: db.prepare('SELECT id, status, skill, hours, technician_id, date, start_hour, cancel_reason FROM jobs ORDER BY num').all() as unknown as DbJob[],
    proposals: db
      .prepare('SELECT id, kind, job_id, technician_id, date, start_hour, end_hour, status, created_by FROM proposals ORDER BY seq')
      .all() as unknown as DbState['proposals'],
    absences: db.prepare('SELECT technician_id, date, reason, created_by FROM absences ORDER BY id').all() as unknown as DbState['absences'],
    outbox: db.prepare('SELECT job_id, message FROM outbox ORDER BY id').all() as unknown as DbState['outbox'],
    technicians: technicians(db),
  };
}
