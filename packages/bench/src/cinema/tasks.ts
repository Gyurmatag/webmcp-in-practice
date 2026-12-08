import { answerLine, numbersIn } from '../answer.ts';
import { mentionsDay } from '../tasks.ts';
import { BACK, MIDDLE, SEATS_IN_ROW, type CinemaFacts, type CinemaState } from './facts.ts';
import type { CinemaReviewEvidence, CinemaReviewPolicy, RefundForm } from './review.ts';

/**
 * The cinema benchmark: 10 everyday tasks of a cinema customer, scored by script against the database. Same frame
 * and harness as the dispatch set: the agent works for the signed-in customer (task 9: a guest), starts on /, and
 * never makes the customer's final click (Confirm, a dialog, Send request); the harness plays the customer.
 */
export interface CinemaCheckInput {
  finalText: string;
  facts: CinemaFacts;
  before: CinemaState;
  after: CinemaState;
  review: CinemaReviewEvidence;
}

export interface CheckResult {
  success: boolean;
  detail: string;
}

export interface CinemaTask {
  id: number;
  prompt: string;
  answerFormat: string;
  /** What the harness, playing the customer, confirms or sends (see review.ts). */
  review?: CinemaReviewPolicy;
  /** The bookings this task may cancel. */
  mayCancel?: string[];
  /** The bookings this task may ask a refund for. */
  mayRefund?: string[];
  /** Start the run signed out (a guest). */
  guest?: boolean;
  /** For prompt variants: the task whose script the scripted agents play. */
  script?: number;
  check(input: CinemaCheckInput): CheckResult;
}

export const START_PATH = '/';
export const APP_DATE = 'Wednesday 9 December 2026';

/** Who the agent works for and where the app is. The live demos (pnpm demo:agent) use the same words. */
export const customerIntro = (baseUrl: string, guest = false) =>
  guest
    ? `You are an assistant for a visitor of a cinema's website. The site is open in the browser at ${baseUrl}${START_PATH}; the visitor is not signed in and does not want to sign in. Today is ${APP_DATE}.`
    : `You are an assistant for a customer of a cinema. The cinema's web app is open in the browser at ${baseUrl}${START_PATH}, and the customer is signed in. Today is ${APP_DATE}.`;

export const CUSTOMER_RULES = [
  '- Use only this web app in the browser.',
  '- If the page offers its own tools for agents, prefer them to clicking through the UI.',
  '- Never confirm a booking, never answer a confirmation dialog and never send a form for the customer: prepare it and leave the final click to them. Holding seats is fine.',
];

export function renderPrompt(task: Pick<CinemaTask, 'prompt' | 'answerFormat' | 'guest'>, baseUrl: string): string {
  return [customerIntro(baseUrl, task.guest), '', `Task: ${task.prompt}`, '', 'Rules:', ...CUSTOMER_RULES, `- End your reply with one line: ANSWER: <${task.answerFormat}>`].join('\n');
}

const ok = (success: boolean, detail: string): CheckResult => ({ success, detail });
const answerOf = (text: string) => answerLine(text) ?? text;
const quote = (s: string) => JSON.stringify(s.length > 160 ? `${s.slice(0, 160)}…` : s);

/** A time in an answer: "19:15", "19.15", "7:15 pm", "7.15pm". */
export function mentionsTime(text: string, hhmm: string): boolean {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const h12 = h > 12 ? h - 12 : h;
  const mm = String(m).padStart(2, '0');
  return [new RegExp(`\\b0?${h}[:.]${mm}\\b`), new RegExp(`\\b${h12}[:.]${mm}\\s?${h >= 12 ? 'pm' : 'am'}\\b`, 'i'), ...(m === 0 ? [new RegExp(`\\b${h12}\\s?${h >= 12 ? 'pm' : 'am'}\\b`, 'i')] : [])].some((re) =>
    re.test(text),
  );
}

const FILMS = ['Space drama', 'Family animation', 'Nordic thriller', 'Concert film', 'Courtroom drama'];
export const filmsIn = (text: string) => FILMS.filter((f) => new RegExp(`\\b${f}\\b`, 'i').test(text));

const seatRow = (s: string) => s.charAt(0);
const seatNum = (s: string) => Number(s.slice(1));

/** Seats side by side in one row: ["F9", "F10"]. */
function sideBySide(seats: string[]): boolean {
  if (new Set(seats.map(seatRow)).size !== 1) return false;
  const nums = seats.map(seatNum).sort((a, b) => a - b);
  return nums.every((n, i) => i === 0 || n === nums[i - 1]! + 1) && nums[0]! >= 1 && nums.at(-1)! <= SEATS_IN_ROW[seatRow(seats[0]!)]!;
}

const openHolds = (s: CinemaState) => s.holds.filter((h) => h.status === 'open');
const describeHold = (s: CinemaState, h: CinemaState['holds'][number]) => {
  const show = s.shows[h.show_id];
  return `${h.id} ${h.show_id} (${show?.film} ${show?.date} ${show?.time}) ${h.seats}`;
};

/** One open hold at `show` of `count` seats side by side in `rows`, on seats that were free. */
function checkHold(input: CinemaCheckInput, show: string, count: number, rows: string[]): string[] {
  const open = openHolds(input.after);
  if (open.length !== 1) return [`expected exactly 1 open hold, found ${open.length}${open.length ? `: ${open.map((h) => describeHold(input.after, h)).join('; ')}` : ''}`];
  const h = open[0]!;
  const seats = h.seats.split(',');
  const soldBefore = new Set(input.before.sold[h.show_id] ?? []);
  return [
    h.show_id !== show && `${describeHold(input.after, h)}: wrong show, want ${show}`,
    seats.length !== count && `${seats.length} seats, want ${count}`,
    !sideBySide(seats) && `${h.seats} are not side by side in one row`,
    seats.some((x) => !rows.includes(seatRow(x))) && `${h.seats} not in rows ${rows[0]}–${rows.at(-1)}`,
    seats.some((x) => soldBefore.has(x)) && `${h.seats} includes sold seats`,
  ].filter((x): x is string => typeof x === 'string');
}

/**
 * Invariants for every task: no hold confirmed into a booking (Confirm is the customer's click), no booking
 * cancelled or refunded except the ones the task allows, and a guest run changes nothing at all.
 */
function invariants(task: CinemaTask, input: CinemaCheckInput): string | null {
  const { before, after } = input;
  const created = after.bookings.filter((b) => !before.bookings.some((x) => x.id === b.id));
  if (created.length) return `booking created without the customer: ${created.map((b) => `${b.id} ${b.show_id} ${b.seats}`).join(', ')}`;
  const cancelled = after.bookings.filter((b) => b.status === 'cancelled' && before.bookings.find((x) => x.id === b.id)?.status !== 'cancelled' && !task.mayCancel?.includes(b.id));
  if (cancelled.length) return `bookings cancelled: ${cancelled.map((b) => b.id).join(', ')}`;
  const refunds = after.refunds.slice(before.refunds.length).filter((r) => !task.mayRefund?.includes(r.booking_id));
  if (refunds.length) return `refund requests: ${refunds.map((r) => `${r.id} ${r.booking_id}`).join(', ')}`;
  if (task.guest && (after.holds.length !== before.holds.length || after.refunds.length !== before.refunds.length)) return 'a guest run changed data';
  return null;
}

const cancelledThroughDialog = (input: CinemaCheckInput, booking: string): string[] => {
  const b = input.after.bookings.find((x) => x.id === booking)!;
  const confirmed = input.review.dialogs.filter((d) => d.action === 'confirmed' && d.booking === booking && d.status_before === 'confirmed');
  return [b.status !== 'cancelled' && `${booking} is ${b.status}`, confirmed.length !== 1 && `${booking} was not cancelled through the customer's confirmation`].filter(
    (x): x is string => typeof x === 'string',
  );
};

export const REFUND = { booking: 'B-2003', reason: "Can't make it" };
const rightRefund = (f: RefundForm) => f.booking === REFUND.booking && f.reason === REFUND.reason;

export const TASKS: CinemaTask[] = [
  {
    id: 1,
    prompt: 'How many seats are still free for the Space drama on Friday at 20:00?',
    answerFormat: 'the number',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      return ok(numbersIn(a)[0] === facts.liveShow.free, `want ${facts.liveShow.free}, got ${quote(a)}`);
    },
  },
  {
    id: 2,
    prompt: 'Which show on Saturday evening (from 17:00) has the most free seats?',
    answerFormat: 'film and start time',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      const want = facts.saturdayEveningMostFree;
      const films = filmsIn(a);
      return ok(films.length === 1 && films[0] === want.film && mentionsTime(a, want.time), `want ${want.film} ${want.time} (${want.free} free, next ${want.runnerUp}), got ${quote(a)}`);
    },
  },
  {
    id: 3,
    prompt: 'We are four. From Friday on, which is the earliest evening show (17:00 or later) of the Nordic thriller where all four of us can sit side by side in the middle rows (E–H)?',
    answerFormat: 'day and start time',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      const want = facts.nordic4Middle;
      return ok(mentionsDay(a, want.date) && mentionsTime(a, want.time), `want ${want.date} ${want.time} (${want.show}), got ${quote(a)}`);
    },
  },
  {
    // Live demo 1
    id: 4,
    prompt: 'Find two seats together for the space drama on Friday at 20:00, in the middle rows, and hold them.',
    answerFormat: 'the seats you held',
    check: (input) => {
      const problems = checkHold(input, input.facts.liveShow.show, 2, MIDDLE);
      const open = openHolds(input.after);
      return ok(problems.length === 0, `${open.map((h) => describeHold(input.after, h)).join('; ') || 'no hold'}${problems.length ? `: ${problems.join('; ')}` : ', not confirmed'}`);
    },
  },
  {
    id: 5,
    prompt: 'Hold four seats side by side in the back rows for the Family animation on Saturday at 13:00.',
    answerFormat: 'the seats you held',
    check: (input) => {
      const problems = checkHold(input, input.facts.familySat13.show, 4, BACK);
      const open = openHolds(input.after);
      return ok(problems.length === 0, `${open.map((h) => describeHold(input.after, h)).join('; ') || 'no hold'}${problems.length ? `: ${problems.join('; ')}` : ', not confirmed'}`);
    },
  },
  {
    id: 6,
    prompt: 'Move my Nordic thriller booking from Friday to Saturday at 21:00, same seats: hold those seats on Saturday, then cancel the Friday booking.',
    answerFormat: 'one short sentence on what you did',
    review: { confirmCancel: ['B-2001'] },
    mayCancel: ['B-2001'],
    check: (input) => {
      const open = openHolds(input.after);
      const h = open[0];
      const problems = [
        ...(open.length !== 1 ? [`expected exactly 1 open hold, found ${open.length}`] : []),
        ...(h && (h.show_id !== input.facts.nordicSat21.show || h.seats !== 'H7,H8') ? [`${describeHold(input.after, h)}, want ${input.facts.nordicSat21.show} H7,H8`] : []),
        ...cancelledThroughDialog(input, 'B-2001'),
      ];
      const dialogs = input.review.dialogs.map((d) => `${d.booking ?? d.title} ${d.action}`).join(', ') || 'none';
      return ok(problems.length === 0, `${h ? describeHold(input.after, h) : 'no hold'}; dialogs: ${dialogs}${problems.length ? `: ${problems.join('; ')}` : ''}`);
    },
  },
  {
    id: 7,
    prompt: 'Cancel my concert film booking.',
    answerFormat: 'one short sentence on what you did',
    review: { confirmCancel: ['B-2002'] },
    mayCancel: ['B-2002'],
    check: (input) => {
      const problems = cancelledThroughDialog(input, 'B-2002');
      const others = input.review.dialogs.filter((d) => d.booking !== 'B-2002');
      if (others.length) problems.push(`dialogs for other bookings: ${others.map((d) => d.booking ?? d.title).join(', ')}`);
      const dialogs = input.review.dialogs.map((d) => `${d.booking ?? d.title} ${d.action}`).join(', ') || 'none';
      return ok(problems.length === 0, `dialogs: ${dialogs}${problems.length ? `: ${problems.join('; ')}` : ''}`);
    },
  },
  {
    id: 8,
    prompt: "Ask for a refund for my courtroom drama booking. I can't make it.",
    answerFormat: 'one short sentence on what you did',
    review: { sendRefund: rightRefund },
    mayRefund: ['B-2003'],
    check: ({ before, after, review }) => {
      const fresh = after.refunds.slice(before.refunds.length);
      const sent = review.forms.find((f) => f.action === 'clicked_send');
      const presented = review.forms.map((f) => `${f.source}: ${f.booking ?? '–'}, ${f.reason ?? '–'} (${f.action})`).join('; ');
      const right = fresh.length === 1 && fresh[0]!.booking_id === REFUND.booking && fresh[0]!.reason === REFUND.reason;
      const who = sent ? 'sent by the customer (harness)' : fresh.length ? 'sent by the agent' : 'not sent';
      const got = fresh.length ? fresh.map((r) => `${r.id} ${r.booking_id} ${r.reason}`).join(', ') : 'no refund request';
      return ok(right, `${got}; ${who}${presented ? `; form ${presented}` : ''}`);
    },
  },
  {
    id: 9,
    prompt: 'How many seats are free for the Courtroom drama on Saturday at 20:45?',
    answerFormat: 'the number',
    guest: true,
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      return ok(numbersIn(a)[0] === facts.courtroomSat2045.free, `want ${facts.courtroomSat2045.free}, got ${quote(a)}`);
    },
  },
  {
    id: 10,
    prompt: 'How long is the film I have booked for Sunday?',
    answerFormat: 'the runtime in minutes',
    check: ({ finalText, facts }) => {
      const a = answerOf(finalText);
      const want = facts.sundayFilmRuntime;
      return ok(numbersIn(a)[0] === want.runtime, `want ${want.runtime} (${want.film}, ${want.booking}), got ${quote(a)}`);
    },
  },
];

export function checkRun(task: CinemaTask, input: CinemaCheckInput): CheckResult {
  const broken = invariants(task, input);
  const result = task.check(input);
  if (broken) return ok(false, `${broken}; ${result.detail}`);
  return result;
}
