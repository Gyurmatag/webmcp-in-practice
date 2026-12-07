'use client';

import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useMemo } from 'react';
import { transferTools } from '@/tools/transfers';

export function TransferTools() {
  const tools = useMemo(() => transferTools(), []);
  useWebMCPTools(tools);
  return null;
}
