import 'server-only';
import { createHash } from 'node:crypto';
import { DAY_END, formatDay, hhmm, technicianLabel, timeRange, type ISODate } from '@/domain/calendar';
import type { ProposalInput } from '@/domain/schemas';
import type { Job, Proposal, ProposalResult } from '@/domain/types';
import { parseWhen } from '@/domain/when';
import { getDb } from '../db';
import { conflict, invalid, notFound } from '../errors';
import { requireDispatcher, type User } from '../session';
import { record } from './audit';
import { absenceOf, assertPlannable, busyOn, describeBusy, describeWindows, freeWindows, job as loadJob, technician as loadTechnician, technicians } from './data';

/**
 * Agents propose, the dispatcher applies. assign_job / reschedule_job (and the board's drag and drop)
 * only create a proposal: a ghost block on the board. Nothing changes and no customer is told until
 * the dispatcher clicks Apply. The proposal is bound to a hash of its exact values: any change is a
 * new proposal, which replaces ("supersedes") the open one for the same job.
 */

interface ProposalRow {
  id: string;
  seq: number;
  kind: 'assign' | 'reschedule';
  job_id: string;
  technician_id: string;
  date: ISODate;
  start_hour: number;
  end_hour: number;
  from_technician_id: string | null;
  from_date: ISODate | null;
  from_start_hour: number | null;
  hash: string;
  status: Proposal['status'];
  created_by: string;
  created_at: string;
  decided_at: string | null;
}

export function proposalHash(p: { kind: string; job_id: string; technician_id: string; date: string; start_hour: number; end_hour: number }): string {
  return createHash('sha256').update([p.kind, p.job_id, p.technician_id, p.date, p.start_hour, p.end_hour].join('|')).digest('hex');
}

function describe(row: ProposalRow, title: string): string {
  const to = `${technicianLabel(row.technician_id)} on ${formatDay(row.date)}, ${timeRange(row.start_hour, row.end_hour)}`;
  if (row.kind === 'assign' && !row.from_technician_id) return `Assign ${row.job_id} ${title} to ${to}`;
  if (row.from_technician_id && row.from_technician_id !== row.technician_id && row.from_date === row.date && row.from_start_hour === row.start_hour)
    return `Hand ${row.job_id} ${title} from ${technicianLabel(row.from_technician_id)} to ${technicianLabel(row.technician_id)}, same time (${formatDay(row.date)}, ${timeRange(row.start_hour, row.end_hour)})`;
  return `Move ${row.job_id} ${title} to ${to}`;
}

function view(row: ProposalRow, title: string): Proposal {
  return {
    proposal: row.id,
    status: row.status,
    kind: row.kind,
    change: describe(row, title),
    job: row.job_id,
    title,
    technician: row.technician_id,
    date: row.date,
    start: hhmm(row.start_hour),
    end: hhmm(row.end_hour),
    ...(row.from_technician_id && row.from_date !== null && row.from_start_hour !== null
      ? {
          from: {
            technician: row.from_technician_id,
            date: row.from_date,
            start: hhmm(row.from_start_hour),
            end: hhmm(row.from_start_hour + (row.end_hour - row.start_hour)),
          },
        }
      : {}),
    hash: row.hash,
    created_by: row.created_by === 'assistant' ? 'assistant' : 'dispatcher',
  };
}

export async function createProposal(user: User, input: ProposalInput, initiator: 'agent' | 'ui'): Promise<ProposalResult> {
  requireDispatcher(user);
  const job = await loadJob(input.job);
  if (job.status === 'done' || job.status === 'cancelled') throw conflict(`${job.id} is ${job.status}; it can't be scheduled.`);
  if (input.kind === 'reschedule' && job.status !== 'scheduled')
    throw invalid(`${job.id} is not scheduled yet, so there is nothing to move. Use assign_job to give it a technician and a time.`);

  // Technician: given, or the current one when only the time changes
  if (!input.technician && !job.technician_id) throw invalid(`technician is required for ${job.id}, e.g. "Technician 3" or "T-3".`);
  const tech = await loadTechnician(input.technician ?? job.technician_id);
  if (!tech.skills.includes(job.skill)) {
    const qualified = (await technicians()).filter((t) => t.skills.includes(job.skill)).map((t) => t.label);
    throw invalid(`${tech.label} is not ${job.skill}-certified (skills: ${tech.skills.join(', ')}). ${job.id} needs ${job.skill}: ${qualified.join(', ')}.`);
  }

  // Day and start: "when", or the current slot when only the technician changes
  let date: ISODate;
  let start: number | undefined;
  let windowFrom: number;
  let windowTo: number;
  if (input.when) {
    const when = parseWhen(input.when, 'today');
    if (when.days.length !== 1)
      throw invalid(`when must name one day, e.g. "Thu 10 Dec 13:00" or "Thursday afternoon"; "${input.when}" is ${when.days.length} days.`);
    date = when.days[0]!;
    start = when.at;
    windowFrom = when.from;
    windowTo = when.to;
  } else if (job.date !== null && job.start_hour !== null) {
    date = job.date;
    start = job.start_hour;
    windowFrom = start;
    windowTo = DAY_END;
  } else {
    throw invalid(`when is required for ${job.id}: a day and start like "Thursday 13:00", or a part of a day like "Thursday afternoon" (earliest fit).`);
  }
  assertPlannable(date);

  const absence = await absenceOf(tech.id, date);
  if (absence) throw invalid(`${tech.label} is absent on ${formatDay(date)} (${absence.reason}). Pick another technician; find_free_slots shows who is free.`);

  const busy = await busyOn(tech.id, date, job.id);
  const windows = freeWindows(busy);
  if (start === undefined) {
    // Earliest full hour in the window where the job fits
    for (let h = windowFrom; h + job.hours <= windowTo; h++) {
      if (windows.some(([a, b]) => a <= h && h + job.hours <= b)) {
        start = h;
        break;
      }
    }
    if (start === undefined)
      throw invalid(
        `${tech.label} has no free ${job.hours}-hour slot on ${formatDay(date)} between ${hhmm(windowFrom)} and ${hhmm(windowTo)}. ` +
          `Free that day: ${describeWindows(windows)}. Try another time or technician; find_free_slots lists open slots.`,
      );
  }
  const end = start + job.hours;
  if (end > DAY_END) throw invalid(`${job.id} takes ${job.hours} h, so it must start by ${hhmm(DAY_END - job.hours)} to end by 18:00.`);
  const clash = busy.filter((b) => b.start < end && start! < b.end);
  if (clash.length)
    throw invalid(
      `${tech.label} is busy on ${formatDay(date)} at ${describeBusy(clash)}. Free that day: ${describeWindows(windows)}. ` +
        `Try another time or technician; find_free_slots lists open slots.`,
    );
  if (job.status === 'scheduled' && job.technician_id === tech.id && job.date === date && job.start_hour === start)
    throw conflict(`${job.id} is already booked for ${tech.label} on ${formatDay(date)}, ${timeRange(start, end)}. Nothing to change.`);

  const db = getDb();
  const seq = ((await db.first<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM proposals'))?.n ?? 0) + 1;
  const kind = job.status === 'scheduled' ? 'reschedule' : 'assign';
  const row: ProposalRow = {
    id: `P-${seq}`,
    seq,
    kind,
    job_id: job.id,
    technician_id: tech.id,
    date,
    start_hour: start,
    end_hour: end,
    from_technician_id: job.technician_id,
    from_date: job.date,
    from_start_hour: job.start_hour,
    hash: '',
    status: 'open',
    created_by: initiator === 'agent' ? 'assistant' : user.label,
    created_at: new Date().toISOString(),
    decided_at: null,
  };
  row.hash = proposalHash(row);
  const superseded = await db.all<{ id: string }>("SELECT id FROM proposals WHERE job_id = ? AND status = 'open'", job.id);
  await db.batch([
    ["UPDATE proposals SET status = 'superseded', decided_at = ? WHERE job_id = ? AND status = 'open'", row.created_at, job.id],
    [
      `INSERT INTO proposals (id, seq, kind, job_id, technician_id, date, start_hour, end_hour, from_technician_id, from_date, from_start_hour, hash, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      row.id, row.seq, row.kind, row.job_id, row.technician_id, row.date, row.start_hour, row.end_hour,
      row.from_technician_id, row.from_date, row.from_start_hour, row.hash, row.created_by, row.created_at,
    ],
  ]);
  const result = view(row, job.title);
  await record({
    actor: row.created_by,
    source: 'app',
    action: 'proposal.created',
    job_id: job.id,
    ok: true,
    detail: `${row.id}: ${result.change}${superseded.length ? ` (replaces ${superseded.map((s) => s.id).join(', ')})` : ''}`,
  });
  return {
    ...result,
    next: `Proposal ${row.id} is on the board as a ghost block. The dispatcher applies or rejects it; nothing changes and the customer hears nothing before that.${
      superseded.length ? ` It replaces ${superseded.map((s) => s.id).join(', ')}.` : ''
    }`,
  };
}

async function loadOpen(id: string): Promise<{ row: ProposalRow; job: Job }> {
  const row = await getDb().first<ProposalRow>('SELECT * FROM proposals WHERE id = ?', id);
  if (!row) throw notFound(`No proposal ${id}.`);
  if (row.status !== 'open') throw conflict(await closedMessage(row));
  const job = await loadJob(row.job_id);
  return { row, job };
}

/** Why a proposal can no longer be decided, and what the board says now (a stale tab, a second click). */
async function closedMessage(row: ProposalRow): Promise<string> {
  const job = await loadJob(row.job_id);
  const now =
    job.status === 'scheduled' && job.technician_id && job.date && job.start_hour !== null
      ? `${job.id} is booked for ${technicianLabel(job.technician_id)} on ${formatDay(job.date)}, ${timeRange(job.start_hour, job.start_hour + job.hours)}`
      : `${job.id} is ${job.status}`;
  if (row.status === 'applied') return `Proposal ${row.id} is already applied: ${now}. Nothing changed.`;
  if (row.status === 'rejected') return `Proposal ${row.id} is already rejected; ${now}.`;
  // superseded: a newer proposal for the job, or the job was cancelled
  if (job.status === 'cancelled') return `Proposal ${row.id} was closed because ${job.id} was cancelled.`;
  const newer = await getDb().first<{ id: string; status: string }>('SELECT id, status FROM proposals WHERE job_id = ? AND seq > ? ORDER BY seq LIMIT 1', row.job_id, row.seq);
  return `Proposal ${row.id} was replaced by ${newer ? `${newer.id} (${newer.status})` : 'a newer proposal'}, so it can't be applied. Now ${now}. Review the board again.`;
}

/** The dispatcher's click. Re-checks everything against the current state, then commits and notifies the customer. */
export async function applyProposal(user: User, id: string, hash: string): Promise<Proposal & { notified: string }> {
  requireDispatcher(user);
  const { row, job } = await loadOpen(id);
  if (hash !== row.hash || proposalHash(row) !== row.hash) throw conflict(`Proposal ${id} changed since you saw it. Review the board again.`);
  if (job.status !== 'unassigned' && job.status !== 'scheduled') throw conflict(`${job.id} is ${job.status} now; reject this proposal.`);
  if (job.technician_id !== row.from_technician_id || job.date !== row.from_date || job.start_hour !== row.from_start_hour)
    throw conflict(`${job.id} was changed after this proposal was made. Reject it and propose again.`);
  if (await absenceOf(row.technician_id, row.date))
    throw conflict(`${technicianLabel(row.technician_id)} is absent on ${formatDay(row.date)} now. Reject this proposal.`);
  const clash = (await busyOn(row.technician_id, row.date, job.id)).filter((b) => b.kind === 'job' && b.start < row.end_hour && row.start_hour < b.end);
  if (clash.length) throw conflict(`${technicianLabel(row.technician_id)} is busy at ${describeBusy(clash)} now. Reject this proposal.`);

  const now = new Date().toISOString();
  const notified = `Your ${job.title.toLowerCase()} (${job.id}) is booked for ${formatDay(row.date)}, ${timeRange(row.start_hour, row.end_hour)}. ${technicianLabel(row.technician_id)} will come.`;
  // The claim makes Apply idempotent: the proposal id plus its hash is the key. Of two clicks (a double click,
  // two tabs) exactly one applies; the other gets "already applied" and writes nothing, not even an audit entry.
  const applied = await getDb().batch(
    [
      ["UPDATE proposals SET status = 'applied', decided_at = ? WHERE id = ? AND hash = ? AND status = 'open'", now, row.id, row.hash],
      ["UPDATE jobs SET status = 'scheduled', technician_id = ?, date = ?, start_hour = ?, updated_at = ? WHERE id = ?", row.technician_id, row.date, row.start_hour, now, job.id],
      ['INSERT INTO outbox (job_id, customer, message, created_at) VALUES (?, ?, ?, ?)', job.id, job.customer, notified, now],
    ],
    { claim: true },
  );
  if (!applied) throw conflict(await closedMessage((await getDb().first<ProposalRow>('SELECT * FROM proposals WHERE id = ?', row.id))!));
  await record({ actor: user.label, source: 'app', action: 'proposal.applied', job_id: job.id, ok: true, detail: `${row.id}: ${describe(row, job.title)}. ${job.customer} notified.` });
  return { ...view({ ...row, status: 'applied' }, job.title), notified: `${job.customer}: ${notified}` };
}

export async function rejectProposal(user: User, id: string): Promise<Proposal> {
  requireDispatcher(user);
  const { row, job } = await loadOpen(id);
  const now = new Date().toISOString();
  const { changes } = await getDb().run("UPDATE proposals SET status = 'rejected', decided_at = ? WHERE id = ? AND status = 'open'", now, row.id);
  if (changes !== 1) throw conflict(await closedMessage((await getDb().first<ProposalRow>('SELECT * FROM proposals WHERE id = ?', row.id))!));
  await record({ actor: user.label, source: 'app', action: 'proposal.rejected', job_id: job.id, ok: true, detail: `${row.id}: ${describe(row, job.title)}` });
  return view({ ...row, status: 'rejected' }, job.title);
}

export async function listOpenProposals(): Promise<Proposal[]> {
  const rows = await getDb().all<ProposalRow & { title: string }>(
    "SELECT p.*, j.title FROM proposals p JOIN jobs j ON j.id = p.job_id WHERE p.status = 'open' ORDER BY p.seq",
  );
  return rows.map((r) => view(r, r.title));
}

/** Statement that closes the open proposals of a job (used when the job is cancelled). */
export function closeProposalsForJob(jobId: string, at: string): [string, ...string[]] {
  return ["UPDATE proposals SET status = 'superseded', decided_at = ? WHERE job_id = ? AND status = 'open'", at, jobId];
}
