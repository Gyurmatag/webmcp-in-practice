'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useMemo } from 'react';
import { getFilmTool } from '@/tools/cinema';

/** A film page: get_film (read-only, untrusted content). */
export function FilmTools({ film, title }: { film: string; title: string }) {
  const tools = useMemo(() => [getFilmTool({ film, title })].map(instrumentTool), [film, title]);
  useWebMCPTools(tools, [tools]);
  return null;
}
