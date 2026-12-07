import { jobs } from '@/lib/api';

/** /jobs: search. Rows can carry customer-note text, so the output is marked untrusted. */
export const searchJobs = {
  name: 'search_jobs',
  description:
    'Search jobs by text (id, title, customer or customer note) and filters, e.g. the backlog of unassigned work, ' +
    'urgent jobs this week, or jobs whose note mentions something. Returns up to 20 rows and a next_page_token.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Text to find, e.g. "boiler" or "Customer 2155"' },
      status: { type: 'string', enum: ['unassigned', 'scheduled', 'done', 'cancelled'] },
      priority: { type: 'string', enum: ['urgent', 'normal', 'low'] },
      skill: { type: 'string', enum: ['electrical', 'gas', 'hvac'] },
      region: { type: 'string', enum: ['North', 'South', 'East', 'West'] },
      technician: { type: 'string', description: 'e.g. "Technician 3"' },
      when: { type: 'string', description: 'Scheduled day, or due day for unassigned jobs, e.g. "this week"' },
      limit: { type: 'number', description: 'Rows per page, 1–20 (default 10)' },
      page_token: { type: 'string', description: 'next_page_token from the previous result' },
    },
  },
  annotations: { readOnlyHint: true, untrustedContentHint: true },
  async execute(input, { signal }) {
    return jobs.search(input, { signal });
  },
} satisfies WebMCP.ModelContextTool;
