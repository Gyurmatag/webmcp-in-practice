'use client';

import { useEffect } from 'react';
import { trackRegistration } from './readiness';
import { getModelContext } from './shim';

/**
 * Register tools while the component is mounted; abort (unregister) on unmount.
 * Route components call this, so every route exposes exactly its own tools (slide 16).
 * Keep `tools` stable (useMemo): a new array re-registers.
 */
export function useWebMCPTools(tools: WebMCP.ModelContextTool[]): void {
  useEffect(() => {
    const modelContext = getModelContext();
    if (!modelContext) return; // no WebMCP: the page works the same without tools
    const controller = new AbortController();
    // Slide 16. registerTool returns a promise (Chrome 151+): it rejects on a duplicate name or under `tools=()`,
    // and with an AbortError when we abort before it settled (a quick route change): expected, so not logged.
    const registrations = tools.map((tool) =>
      modelContext.registerTool(tool, { signal: controller.signal }).catch((e) => {
        if (!controller.signal.aborted) console.error(e);
      }),
    );
    trackRegistration(Promise.all(registrations));
    return () => controller.abort(); // route change → the tools are gone
  }, [tools]);
}
