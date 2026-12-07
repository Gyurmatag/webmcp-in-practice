'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useMemo } from 'react';
import { useRole } from '@/components/RoleContext';
import { BOARD_READ_TOOLS, BOARD_WRITE_TOOLS } from '@/tools/board';

/** /board: 4 tools for a dispatcher, the 2 read-only ones for a viewer (write tools are never registered). */
export function BoardTools() {
  const role = useRole();
  const tools = useMemo(() => [...BOARD_READ_TOOLS, ...(role === 'dispatcher' ? BOARD_WRITE_TOOLS : [])].map(instrumentTool), [role]);
  useWebMCPTools(tools, [tools]);
  return null;
}
