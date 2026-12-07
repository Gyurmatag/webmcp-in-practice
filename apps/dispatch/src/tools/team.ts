import { team } from '@/lib/api';

/** /team: utilization. Absences are the declarative report_absence form on the page. */
export const getUtilization = {
  name: 'get_utilization',
  description:
    'Utilization (booked hours as a share of available working hours) of a team or all teams over a period, with each technician. ' +
    'Use it for workload and capacity questions. Teams are the regions.',
  inputSchema: {
    type: 'object',
    properties: {
      team: { type: 'string', enum: ['all', 'North', 'South', 'East', 'West'] },
      period: { type: 'string', description: 'e.g. "this week", "next week", "Thursday". Default: this week' },
    },
  },
  annotations: { readOnlyHint: true },
  async execute(input, { signal }) {
    return team.utilization(input, { signal });
  },
} satisfies WebMCP.ModelContextTool;
