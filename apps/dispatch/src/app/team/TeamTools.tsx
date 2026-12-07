'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { getUtilization } from '@/tools/team';

const TOOLS = [instrumentTool(getUtilization)];

/** /team: get_utilization (read-only). report_absence is the declarative form, rendered for dispatchers only. */
export function TeamTools() {
  useWebMCPTools(TOOLS);
  return null;
}
