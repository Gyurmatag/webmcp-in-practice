'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useMemo } from 'react';
import { useRole } from '@/components/RoleContext';
import { jobTools } from '@/tools/job';

/** /jobs/[id]: get_job, find_free_slots and (dispatchers only) cancel_job, all for the job on the page. */
export function JobTools({ job }: { job: { id: string; title: string; customer: string; slot: string } }) {
  const role = useRole();
  const tools = useMemo(() => {
    const { read, write } = jobTools(job);
    return [...read, ...(role === 'dispatcher' ? write : [])].map(instrumentTool);
  }, [job.id, job.title, job.customer, job.slot, role]); // eslint-disable-line react-hooks/exhaustive-deps
  useWebMCPTools(tools, [tools]);
  return null;
}
