'use client';

import { useEffect, useRef } from 'react';
import { trackRegistration } from './readiness';
import { getModelContext } from './shim';

/**
 * Register tools while the component is mounted; abort (unregister) on unmount.
 * Route components call this, so every route exposes exactly its own tools.
 */
export function useWebMCPTools(tools: WebMCP.ModelContextTool[], deps: unknown[] = []): void {
  const latest = useRef(tools);
  latest.current = tools;

  useEffect(() => {
    const mc = getModelContext();
    if (!mc) return; // no WebMCP: the page works the same without tools
    const ac = new AbortController();
    const registrations = latest.current.map((tool) =>
      mc.registerTool(tool as never, { signal: ac.signal }).catch((error: unknown) => {
        if (!ac.signal.aborted) console.error(`[webmcp-kit] registerTool(${tool.name}) failed`, error);
      }),
    );
    trackRegistration(Promise.all(registrations));
    return () => ac.abort(); // route change → the tools are gone
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
