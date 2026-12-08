import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Agent } from './agents/types.ts';
import { scriptedAgent, type ScriptedKind } from './agents/scripted.ts';
import type { AppName } from './app.ts';
import { cinemaScripted } from './cinema/scripted.ts';
import { readFacts as cinemaFacts, readState as cinemaState, type CinemaState } from './cinema/facts.ts';
import { CustomerReviewer } from './cinema/review.ts';
import * as cinema from './cinema/tasks.ts';
import { readFacts, readState, type DbState, type Facts } from './facts.ts';
import { DispatcherReviewer } from './review.ts';
import * as dispatch from './tasks.ts';

/**
 * What the harness needs to know about an app: its tasks, the independent expected values, the checks, who the
 * harness plays (dispatcher or customer), and where the agent starts. run.ts is the same for every app.
 */
export interface BenchTask {
  id: number;
  prompt: string;
  answerFormat: string;
  review?: unknown;
  /** Start the run signed out (cinema task 9). */
  guest?: boolean;
  script?: number;
}

export interface Reviewer {
  start(): void;
  stop(): void;
  finish(): Promise<unknown>;
}

export interface BenchProfile {
  app: AppName;
  startPath: string;
  /** The route whose tool definitions go into meta.json (slide 8). */
  toolRoute: string;
  tasks: BenchTask[];
  readFacts(db: DatabaseSync): unknown;
  readState(db: DatabaseSync): unknown;
  renderPrompt(task: BenchTask, baseUrl: string): string;
  checkRun(task: BenchTask, input: { finalText: string; facts: unknown; before: unknown; after: unknown; review: unknown }): { success: boolean; detail: string };
  reviewer(opts: { cdpUrl: string; baseUrl: string; dbPath: string; policy: unknown }): Reviewer;
  /** What the run file keeps of the database state (what can change). */
  summarizeState(state: unknown): unknown;
  scripted(kind: ScriptedKind, facts: unknown): Agent;
}

export const DISPATCH: BenchProfile = {
  app: 'dispatch',
  startPath: dispatch.START_PATH,
  toolRoute: '/board',
  tasks: dispatch.TASKS,
  readFacts,
  readState,
  renderPrompt: (task, baseUrl) => dispatch.renderPrompt(task, baseUrl),
  checkRun: (task, input) => dispatch.checkRun(task as dispatch.Task, input as dispatch.CheckInput),
  reviewer: (opts) => new DispatcherReviewer(opts as ConstructorParameters<typeof DispatcherReviewer>[0]),
  // The run file keeps what can change: not the 158 unchanged jobs.
  summarizeState: (state) => {
    const s = state as DbState;
    return {
      proposals: s.proposals,
      absences: s.absences,
      outbox: s.outbox,
      cancelled: s.jobs.filter((j) => j.status === 'cancelled').map((j) => j.id),
      jobs_sha256: createHash('sha256').update(JSON.stringify(s.jobs.map((j) => [j.id, j.status, j.technician_id, j.date, j.start_hour]))).digest('hex').slice(0, 16),
    };
  },
  scripted: (kind, facts) => scriptedAgent(kind, facts as Facts),
};

export const CINEMA: BenchProfile = {
  app: 'cinema',
  startPath: cinema.START_PATH,
  toolRoute: '/shows/S-1062',
  tasks: cinema.TASKS,
  readFacts: cinemaFacts,
  readState: cinemaState,
  renderPrompt: (task, baseUrl) => cinema.renderPrompt(task, baseUrl),
  checkRun: (task, input) => cinema.checkRun(task as cinema.CinemaTask, input as cinema.CinemaCheckInput),
  reviewer: (opts) => new CustomerReviewer(opts as ConstructorParameters<typeof CustomerReviewer>[0]),
  summarizeState: (state) => {
    const s = state as CinemaState;
    return { bookings: s.bookings.filter((b) => b.status !== 'confirmed' || !/^B-(1998|200[1-4])$/.test(b.id)), holds: s.holds, refunds: s.refunds };
  },
  scripted: (kind, facts) => cinemaScripted(kind, facts as Parameters<typeof cinemaScripted>[1]),
};

export const PROFILES: Record<'dispatch' | 'cinema', BenchProfile> = { dispatch: DISPATCH, cinema: CINEMA };
