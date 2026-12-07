import { proposals, schedule } from '@/lib/api';

/**
 * /board tools. Plain registerTool definitions: name, description, JSON Schema, annotations and an
 * execute() that calls the same client the board's buttons use. Free text ("Thursday afternoon")
 * is parsed and validated on the server, for the UI and the agent alike.
 */

// Slide 11, exactly as shown in the talk.
export const findFreeSlots = {
  name: 'find_free_slots',
  description: 'Find open technician slots for a job.',
  inputSchema: {
    type: 'object',
    properties: {
      skill: { type: 'string', enum: ['electrical', 'gas', 'hvac'] },
      hours: { type: 'number', description: 'Job length in hours' },
      when:  { type: 'string', description: 'e.g. "Thursday afternoon"' },
    },
    required: ['skill', 'hours'],
  },
  annotations: { readOnlyHint: true },
  async execute(input, { signal }) {
    return schedule.findFreeSlots(input, { signal });
  },
} satisfies WebMCP.ModelContextTool;

export const getSchedule = {
  name: 'get_schedule',
  description:
    'Read the schedule: who works on which job and when, for a day or a range, optionally one technician or region. ' +
    'Also gives booked and free hours per technician and the open proposals. Use it for questions about the plan.',
  inputSchema: {
    type: 'object',
    properties: {
      when: { type: 'string', description: 'Day or range, e.g. "today", "Thursday", "2026-12-10", "next week". Default: today' },
      technician: { type: 'string', description: 'e.g. "Technician 3" or "T-3"' },
      region: { type: 'string', enum: ['North', 'South', 'East', 'West'] },
      page_token: { type: 'string', description: 'next_page_token from the previous result' },
    },
  },
  annotations: { readOnlyHint: true },
  async execute(input, { signal }) {
    return schedule.get(input, { signal });
  },
} satisfies WebMCP.ModelContextTool;

export const assignJob = {
  name: 'assign_job',
  description:
    'Propose giving a job to a technician at a day and time, for example after find_free_slots. ' +
    'Creates a proposal the dispatcher reviews on the board; nothing is booked and no customer is told until they apply it. ' +
    'Calling it again for the same job replaces the open proposal.',
  inputSchema: {
    type: 'object',
    properties: {
      job: { type: 'string', description: 'Job id, e.g. "J-1042"' },
      technician: { type: 'string', description: 'e.g. "Technician 3" or "T-3"' },
      when: { type: 'string', description: 'Day and start, e.g. "Thursday 13:00", or "Thursday afternoon" for the earliest fit' },
    },
    required: ['job', 'technician'],
  },
  async execute(input, { signal }) {
    const { job, technician, when } = input;
    return proposals.create({ kind: 'assign', job, technician, when }, { signal, agent: true });
  },
} satisfies WebMCP.ModelContextTool;

export const rescheduleJob = {
  name: 'reschedule_job',
  description:
    'Propose moving a scheduled job to another day or time, optionally to another technician. ' +
    'Creates a proposal the dispatcher reviews on the board; nothing changes until they apply it.',
  inputSchema: {
    type: 'object',
    properties: {
      job: { type: 'string', description: 'Job id, e.g. "J-1042"' },
      when: { type: 'string', description: 'New day and start, e.g. "Monday 14 Dec 08:00" or "Friday afternoon"' },
      technician: { type: 'string', description: 'Only to change the technician, e.g. "Technician 3"' },
    },
    required: ['job', 'when'],
  },
  async execute(input, { signal }) {
    const { job, technician, when } = input;
    return proposals.create({ kind: 'reschedule', job, technician, when }, { signal, agent: true });
  },
} satisfies WebMCP.ModelContextTool;

export const BOARD_READ_TOOLS = [getSchedule, findFreeSlots];
export const BOARD_WRITE_TOOLS = [assignJob, rescheduleJob];
