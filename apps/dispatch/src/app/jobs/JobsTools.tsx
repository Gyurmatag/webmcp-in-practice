'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { searchJobs } from '@/tools/jobs';

const TOOLS = [instrumentTool(searchJobs)];

/** /jobs: search_jobs for every role (read-only). */
export function JobsTools() {
  useWebMCPTools(TOOLS);
  return null;
}
