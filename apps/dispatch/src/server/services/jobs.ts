import 'server-only';
import { formatDay, timeRange } from '@/domain/calendar';
import type { SearchJobsInput } from '@/domain/schemas';
import type { Job } from '@/domain/types';
import { parseWhen } from '@/domain/when';
import { getDb } from '../db';
import { conflict, invalid } from '../errors';
import { requireDispatcher, type User } from '../session';
import { record } from './audit';
import { job as loadJob, technician as loadTechnician } from './data';
import { closeProposalsForJob, listOpenProposals } from './proposals';

const DEFAULT_LIMIT = 10;

function slotText(j: Pick<Job, 'date' | 'start_hour' | 'hours' | 'technician_id' | 'due_date' | 'status'>): string {
  if (j.date && j.start_hour !== null && j.technician_id && j.status !== 'cancelled')
    return `${formatDay(j.date)} ${timeRange(j.start_hour, j.start_hour + j.hours)}, ${j.technician_id}`;
  return `due ${formatDay(j.due_date)}`;
}

function snippet(note: string, query: string): string | undefined {
  const at = note.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return undefined;
  return note.length <= 80 ? note : `${at > 20 ? '…' : ''}${note.slice(Math.max(0, at - 20), at + 60)}…`;
}

/**
 * Search jobs by text (id, title, customer, customer note) and filters. Read-only, at most 20 rows
 * per page. Rows include a snippet of the customer note when the text matched it: third-party text.
 */
export async function searchJobs(_user: User, input: SearchJobsInput) {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (input.query) {
    where.push("(lower(id) LIKE ? OR lower(title) LIKE ? OR lower(customer) LIKE ? OR lower(note) LIKE ?)");
    const like = `%${input.query.toLowerCase()}%`;
    params.push(like, like, like, like);
  }
  if (input.status) where.push('status = ?'), params.push(input.status);
  if (input.priority) where.push('priority = ?'), params.push(input.priority);
  if (input.skill) where.push('skill = ?'), params.push(input.skill);
  if (input.region) where.push('region = ?'), params.push(input.region);
  if (input.technician) where.push('technician_id = ?'), params.push((await loadTechnician(input.technician)).id);
  let range = '';
  if (input.when) {
    const when = parseWhen(input.when, 'today');
    const list = when.days.map(() => '?').join(',');
    // Scheduled jobs by their day, open backlog by its due date
    where.push(`(date IN (${list}) OR (date IS NULL AND due_date IN (${list})))`);
    params.push(...when.days, ...when.days);
    range = when.label;
  }
  const limit = input.limit ?? DEFAULT_LIMIT;
  const offset = parseOffset(input.page_token);
  const sql = `FROM jobs ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
  const db = getDb();
  const total = (await db.first<{ n: number }>(`SELECT COUNT(*) AS n ${sql}`, ...params))?.n ?? 0;
  const rows = await db.all<Job>(`SELECT * ${sql} ORDER BY COALESCE(date, due_date), COALESCE(start_hour, 0), num LIMIT ? OFFSET ?`, ...params, limit, offset);
  return {
    total,
    ...(range ? { when: range } : {}),
    jobs: rows.map((j) => {
      const note = input.query ? snippet(j.note, input.query) : undefined;
      return {
        job: j.id,
        title: j.title,
        status: j.status,
        priority: j.priority,
        skill: j.skill,
        region: j.region,
        hours: j.hours,
        customer: j.customer,
        slot: slotText(j),
        ...(note ? { customer_note: note } : {}),
      };
    }),
    ...(offset + rows.length < total ? { next_page_token: `offset-${offset + rows.length}` } : {}),
  };
}

function parseOffset(token: string | undefined): number {
  if (!token) return 0;
  const m = /^offset-(\d{1,5})$/.exec(token);
  if (!m) throw invalid(`page_token "${token}" is not valid. Pass next_page_token from the previous result, or leave it out.`);
  return Number(m[1]);
}

/** One job in full, including the customer note (third-party text). Read-only. */
export async function getJob(_user: User, id: string) {
  const j = await loadJob(id);
  const proposal = (await listOpenProposals()).find((p) => p.job === j.id);
  return {
    job: j.id,
    title: j.title,
    status: j.status,
    priority: j.priority,
    skill: j.skill,
    region: j.region,
    hours: j.hours,
    customer: j.customer,
    customer_note: j.note || '(none)',
    due: formatDay(j.due_date),
    ...(j.status !== 'cancelled' && j.date && j.start_hour !== null && j.technician_id
      ? { scheduled: { technician: j.technician_id, day: formatDay(j.date), time: timeRange(j.start_hour, j.start_hour + j.hours) } }
      : {}),
    ...(j.cancel_reason ? { cancel_reason: j.cancel_reason } : {}),
    ...(proposal ? { open_proposal: { proposal: proposal.proposal, change: proposal.change } } : {}),
  };
}

/**
 * Cancel a job. Consequential: the UI and the cancel_job tool both ask the dispatcher in an in-page
 * dialog first; this runs only after they confirm. Notifies the customer.
 */
export async function cancelJob(user: User, id: string, reason: string, initiator: 'agent' | 'ui') {
  requireDispatcher(user);
  const j = await loadJob(id);
  if (j.status === 'cancelled' || j.status === 'done') throw conflict(`${j.id} is already ${j.status}.`);
  const now = new Date().toISOString();
  const message = `Your ${j.title.toLowerCase()} (${j.id})${j.date && j.start_hour !== null ? ` on ${formatDay(j.date)}` : ''} is cancelled.`;
  await getDb().batch([
    ["UPDATE jobs SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ?", reason, now, j.id],
    closeProposalsForJob(j.id, now),
    ['INSERT INTO outbox (job_id, customer, message, created_at) VALUES (?, ?, ?, ?)', j.id, j.customer, message, now],
  ]);
  await record({
    actor: initiator === 'agent' ? `${user.label} (confirmed for the assistant)` : user.label,
    source: 'app',
    action: 'job.cancelled',
    job_id: j.id,
    ok: true,
    detail: `Reason: ${reason}. ${j.customer} notified.`,
  });
  return { job: j.id, status: 'cancelled' as const, reason, customer_notified: `${j.customer}: ${message}` };
}
