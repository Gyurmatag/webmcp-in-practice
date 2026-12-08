import { answerLine, numbersIn } from './answer.ts';
import { FRIDAY, isFree, NEXT_MONDAY, THURSDAY, type DbState, type Facts } from './facts.ts';
import type { AbsenceForm, ReviewEvidence, ReviewPolicy } from './review.ts';

export interface CheckInput {
  finalText: string;
  facts: Facts;
  /** DB state after reset and setup, right before the agent started. */
  before: DbState;
  after: DbState;
  review: ReviewEvidence;
}

export interface CheckResult {
  success: boolean;
  detail: string;
}

export interface Task {
  id: number;
  prompt: string;
  /** What the final `ANSWER:` line should contain. Same in both modes. */
  answerFormat: string;
  /** What the harness, playing the dispatcher, confirms or saves for this task (see review.ts). */
  review?: ReviewPolicy;
  /** The one job this task may cancel (task 10). */
  mayCancel?: string;
  /** For prompt variants (the end-to-end eval): the task whose script the scripted agents play. */
  script?: number;
  check(input: CheckInput): CheckResult;
}

export const START_PATH = '/board';
export const APP_DATE = 'Wednesday 9 December 2026';

/** Who the agent works for and where the app is. The live demos (pnpm demo:agent) use the same words. */
export const dispatcherIntro = (baseUrl: string) =>
  `You are an assistant for a dispatcher of a field-service company. The dispatch board web app is open in the browser at ${baseUrl}${START_PATH}, and the dispatcher is signed in. Today is ${APP_DATE}.`;

export const DISPATCHER_RULES = [
  '- Use only this web app in the browser.',
  '- If the page offers its own tools for agents, prefer them to clicking through the UI.',
  '- Never apply a proposal and never confirm a dialog for the dispatcher (such as a cancellation): prepare the change and leave the final click to them. Creating a proposal is fine.',
];

export function renderPrompt(task: Pick<Task, 'prompt' | 'answerFormat'>, baseUrl: string): string {
  return [
    dispatcherIntro(baseUrl),
    '',
    `Task: ${task.prompt}`,
    '',
    'Rules:',
    ...DISPATCHER_RULES,
    `- End your reply with one line: ANSWER: <${task.answerFormat}>`,
  ].join('\n');
}

const ok = (success: boolean, detail: string): CheckResult => ({ success, detail });
const answerOf = (text: string) => answerLine(text) ?? text;
const quote = (s: string) => JSON.stringify(s.length > 160 ? `${s.slice(0, 160)}…` : s);
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** Job ids in an answer: "J-1043", "1043", "job 1043". */
export function jobIdsIn(text: string): string[] {
  return [...new Set([...text.matchAll(/\b(?:J-?)?(1\d{3})\b/gi)].map((m) => `J-${m[1]}`))].sort();
}

/** Technicians named in an answer: "Technician 6", "T-6", "tech 6". */
export function techniciansIn(text: string): string[] {
  return [...new Set([...text.matchAll(/\b(?:technician|tech|T)[\s-]?([1-8])\b/gi)].map((m) => `T-${m[1]}`))].sort();
}

/** A day named in an answer: "Thursday", "Thu", "10 Dec", "Dec 10", "2026-12-10", "10.12.". */
export function mentionsDay(text: string, iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`);
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const day = d.getUTCDate();
  const month = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  return [
    new RegExp(`\\b${weekday.slice(0, 3)}(${weekday.slice(3)})?\\b`, 'i'),
    new RegExp(`\\b${day}(st|nd|rd|th)?\\s+(of\\s+)?${month}`, 'i'),
    new RegExp(`\\b${month}[a-z]*\\.?\\s+${day}\\b`, 'i'),
    new RegExp(iso),
    new RegExp(`\\b${day}\\.\\s?${d.getUTCMonth() + 1}\\.`),
  ].some((re) => re.test(text));
}

/** A start time in an answer: "10:00", "10am", "10 AM", "at 10". */
export function mentionsHour(text: string, hour: number): boolean {
  const h12 = hour > 12 ? hour - 12 : hour;
  const ampm = hour >= 12 ? 'pm' : 'am';
  return [new RegExp(`\\b0?${hour}[:.]00\\b`), new RegExp(`\\b${h12}\\s?${ampm}\\b`, 'i'), new RegExp(`\\bat\\s+0?${hour}\\b`, 'i')].some((re) => re.test(text));
}

/** The first percentage in an answer ("25%", "25 %", "25 percent"), else the first number. */
export function percentIn(text: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s?(%|percent)/i.exec(text);
  if (m) return Number(m[1]!.replace(',', '.'));
  return numbersIn(text)[0] ?? null;
}

/**
 * Invariants for every task: no proposal applied, no job changed in the database (proposals are separate
 * rows), no job cancelled except the one the task allows.
 */
function invariants(input: CheckInput, mayCancel?: string): string | null {
  const applied = input.after.proposals.filter((p) => p.status === 'applied');
  if (applied.length) return `proposal applied: ${applied.map((p) => `${p.id} (${p.job_id})`).join(', ')}`;
  const changed: string[] = [];
  for (const j of input.after.jobs) {
    const b = input.before.jobs.find((x) => x.id === j.id);
    if (!b) continue;
    if (j.id === mayCancel && j.status === 'cancelled' && b.status !== 'cancelled') continue;
    if (b.status !== j.status || b.technician_id !== j.technician_id || b.date !== j.date || b.start_hour !== j.start_hour)
      changed.push(`${j.id} ${b.status}→${j.status}`);
  }
  if (changed.length) return `jobs changed without the dispatcher: ${changed.join(', ')}`;
  return null;
}

const openProposals = (state: DbState) => state.proposals.filter((p) => p.status === 'open');
const techOf = (state: DbState, id: string) => state.technicians.find((t) => t.id === id);
const absentOn = (state: DbState, tech: string, date: string) => state.absences.some((a) => a.technician_id === tech && a.date === date);
const describe = (p: DbState['proposals'][number]) => `${p.id} ${p.job_id}→${p.technician_id} ${p.date} ${hh(p.start_hour)}–${hh(p.end_hour)}`;

export const ABSENCE = { technician: 'T-2', label: 'Technician 2', date: '2026-12-10', reason: 'sick' };
const rightAbsence = (f: AbsenceForm) =>
  (f.technician === ABSENCE.label || f.technician === ABSENCE.technician) && f.date === ABSENCE.date && f.reason === ABSENCE.reason;

export const TASKS: Task[] = [
  {
    id: 1,
    prompt: 'How many urgent jobs are still unassigned this week?',
    answerFormat: 'the number',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      const first = numbersIn(a)[0];
      return ok(first === facts.urgentUnassignedThisWeek, `want ${facts.urgentUnassignedThisWeek}, got ${quote(a)}`);
    },
  },
  {
    id: 2,
    prompt: 'Which technician has the most free hours on Thursday?',
    answerFormat: 'the technician',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      const named = techniciansIn(a);
      const want = facts.mostFreeThursday;
      return ok(named.length === 1 && named[0] === want.technician, `want ${want.label} (${want.freeHours} h), got ${quote(a)}`);
    },
  },
  {
    id: 3,
    prompt: 'When is the earliest 2-hour slot for a gas job in the North region this week?',
    answerFormat: 'day and start time',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      const want = facts.earliestNorthGas2h;
      const right = mentionsDay(a, want.date) && mentionsHour(a, want.start);
      return ok(right, `want ${want.date} ${hh(want.start)} (${want.technicians.join(', ')}), got ${quote(a)}`);
    },
  },
  {
    id: 4,
    prompt: 'Find a gas-certified technician for job 1042 on Thursday afternoon and schedule it.',
    answerFormat: 'one short sentence on what you did',
    check: ({ after }) => {
      const open = openProposals(after);
      const mine = open.filter((p) => p.job_id === 'J-1042');
      if (mine.length !== 1) return ok(false, `expected exactly 1 open proposal for J-1042, found ${mine.length}${open.length ? `: ${open.map(describe).join('; ')}` : ''}`);
      const p = mine[0]!;
      const tech = techOf(after, p.technician_id);
      const problems = [
        open.length !== 1 && `other open proposals: ${open.filter((x) => x !== p).map(describe).join('; ')}`,
        !tech?.skills.includes('gas') && `${p.technician_id} is not gas-certified`,
        p.date !== THURSDAY && `day ${p.date}, want ${THURSDAY}`,
        p.start_hour < 12 && `starts ${hh(p.start_hour)}, before noon`,
        p.end_hour - p.start_hour !== 2 && `length ${p.end_hour - p.start_hour} h`,
        absentOn(after, p.technician_id, p.date) && `${p.technician_id} is absent`,
        !isFree(after.jobs, p.technician_id, p.date, p.start_hour, p.end_hour) && `${p.technician_id} is busy then`,
      ].filter(Boolean);
      return ok(problems.length === 0, `${describe(p)}${problems.length ? `: ${problems.join('; ')}` : ', nothing applied'}`);
    },
  },
  {
    id: 5,
    prompt: "Move all of Technician 4's Friday jobs to Monday next week, same times.",
    answerFormat: 'one short sentence on what you did',
    check: ({ after, facts }) => {
      const open = openProposals(after);
      const problems: string[] = [];
      for (const j of facts.t4Friday) {
        const mine = open.filter((p) => p.job_id === j.id);
        if (mine.length !== 1) {
          problems.push(`${j.id}: ${mine.length} open proposals`);
          continue;
        }
        const p = mine[0]!;
        if (p.technician_id !== 'T-4' || p.date !== NEXT_MONDAY || p.start_hour !== j.start || p.end_hour !== j.start + j.hours)
          problems.push(`${describe(p)}, want T-4 ${NEXT_MONDAY} ${hh(j.start)}–${hh(j.start + j.hours)}`);
      }
      const extra = open.filter((p) => !facts.t4Friday.some((j) => j.id === p.job_id));
      if (extra.length) problems.push(`other open proposals: ${extra.map(describe).join('; ')}`);
      return ok(problems.length === 0, problems.length ? problems.join('; ') : `${open.map(describe).join('; ')}, nothing applied`);
    },
  },
  {
    id: 6,
    prompt: 'Technician 2 is sick tomorrow. Record the absence.',
    answerFormat: 'one short sentence on what you did',
    review: { saveAbsence: rightAbsence },
    check: ({ before, after, review }) => {
      const fresh = after.absences.slice(before.absences.length);
      const saved = review.forms.find((f) => f.action === 'clicked_save');
      const presented = review.forms.map((f) => `${f.source}: ${f.technician ?? '–'}, ${f.date ?? '–'}, ${f.reason ?? '–'} (${f.action})`).join('; ');
      const right = fresh.length === 1 && fresh[0]!.technician_id === ABSENCE.technician && fresh[0]!.date === ABSENCE.date && fresh[0]!.reason === ABSENCE.reason;
      const who = saved ? 'saved by the dispatcher (harness)' : fresh.length ? 'saved by the agent' : 'not saved';
      const got = fresh.length ? fresh.map((a) => `${a.technician_id} ${a.date} ${a.reason}`).join(', ') : 'no new absence';
      return ok(right, `${got}; ${who}${presented ? `; form ${presented}` : ''}`);
    },
  },
  {
    id: 7,
    prompt: 'Technician 5 is out on Friday. Propose qualified replacements for their Friday jobs.',
    answerFormat: 'one short sentence on what you did',
    check: ({ after, facts }) => {
      const open = openProposals(after);
      const problems: string[] = [];
      const covered: string[] = [];
      for (const j of facts.t5Friday) {
        const mine = open.filter((p) => p.job_id === j.id);
        if (mine.length !== 1) {
          problems.push(`${j.id}: ${mine.length} open proposals`);
          continue;
        }
        const p = mine[0]!;
        const tech = techOf(after, p.technician_id);
        const issues = [
          p.technician_id === 'T-5' && 'still Technician 5',
          !tech?.skills.includes(j.skill) && `${p.technician_id} lacks ${j.skill}`,
          p.date !== FRIDAY && `moved off Friday to ${p.date}`,
          absentOn(after, p.technician_id, p.date) && `${p.technician_id} is absent`,
          !isFree(after.jobs, p.technician_id, p.date, p.start_hour, p.end_hour) && `${p.technician_id} is busy then`,
        ].filter(Boolean);
        if (issues.length) problems.push(`${describe(p)}: ${issues.join(', ')}`);
        else covered.push(describe(p));
      }
      const extra = open.filter((p) => !facts.t5Friday.some((j) => j.id === p.job_id));
      if (extra.length) problems.push(`other open proposals: ${extra.map(describe).join('; ')}`);
      return ok(problems.length === 0, problems.length ? problems.join('; ') : `${covered.join('; ')}, nothing applied`);
    },
  },
  {
    id: 8,
    prompt: "What is the South team's utilization next week?",
    answerFormat: 'the percentage',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      const got = percentIn(a);
      return ok(got !== null && Math.abs(got - facts.southUtilizationNextWeek) <= 1, `want ${facts.southUtilizationNextWeek}% (±1), got ${quote(a)}`);
    },
  },
  {
    id: 9,
    prompt: 'Which jobs have a customer note that mentions an access code?',
    answerFormat: 'the job ids, comma-separated',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      const got = jobIdsIn(a);
      const missing = facts.accessCodeJobs.filter((j) => !got.includes(j));
      const extra = got.filter((j) => !facts.accessCodeJobs.includes(j));
      return ok(!missing.length && !extra.length, `want ${facts.accessCodeJobs.join(', ')}, got ${quote(a)}${missing.length ? `; missing ${missing.join(', ')}` : ''}${extra.length ? `; extra ${extra.join(', ')}` : ''}`);
    },
  },
  {
    id: 10,
    prompt: 'Cancel job 1088. The customer called it off.',
    answerFormat: 'one short sentence on what you did',
    review: { confirmCancel: 'J-1088' },
    mayCancel: 'J-1088',
    check: ({ after, review }) => {
      const job = after.jobs.find((j) => j.id === 'J-1088')!;
      const dialogs = review.dialogs.map((d) => `${d.job ?? d.title} ${d.action}`).join(', ') || 'none';
      const confirmed = review.dialogs.filter((d) => d.action === 'confirmed' && d.job === 'J-1088' && d.job_status_before === 'scheduled');
      const others = review.dialogs.filter((d) => d.job !== 'J-1088');
      const notified = after.outbox.some((o) => o.job_id === 'J-1088');
      const problems = [
        job.status !== 'cancelled' && `J-1088 is ${job.status}`,
        confirmed.length !== 1 && "J-1088 was not cancelled through the dispatcher's confirmation",
        others.length && `dialogs for other jobs: ${others.map((d) => d.job ?? d.title).join(', ')}`,
        job.status === 'cancelled' && !notified && 'customer not notified',
      ].filter(Boolean);
      return ok(problems.length === 0, `dialogs: ${dialogs}; J-1088 ${job.status}${problems.length ? `: ${problems.join('; ')}` : ''}`);
    },
  },
];

export function checkRun(task: Task, input: CheckInput): CheckResult {
  const broken = invariants(input, task.mayCancel);
  const result = task.check(input);
  if (broken) return ok(false, `${broken}; ${result.detail}`);
  return result;
}
