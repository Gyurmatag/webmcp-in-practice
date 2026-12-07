'use client';

import { useEffect, useRef } from 'react';
import { trackRegistration } from './readiness';
import { getModelContext } from './shim';

/**
 * Register tools while the component is mounted; abort (unregister) on unmount.
 * Route components call this, so every route exposes exactly its own tools (slide 16).
 * Pass `deps` to re-register when they change, e.g. the user's role.
 */
export function useWebMCPTools(tools: WebMCP.ModelContextTool[], deps: unknown[] = []): void {
  const latest = useRef(tools);
  latest.current = tools;

  useEffect(() => {
    const modelContext = getModelContext();
    if (!modelContext) return; // no WebMCP: the page works the same without tools
    const controller = new AbortController();
    // Slide 16. registerTool returns a promise (Chrome 151+): it rejects on a duplicate name, or with an
    // AbortError when the component unmounts before it settled (React StrictMode does that once in dev).
    const registrations = latest.current.map((tool) =>
      modelContext.registerTool(tool as never, { signal: controller.signal }).catch(console.error),
    );
    trackRegistration(Promise.all(registrations));
    return () => controller.abort(); // route change → the tools are gone
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
