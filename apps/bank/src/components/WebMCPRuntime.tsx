'use client';

import { markHydrated, onToolActivity, watchBrowserToolEvents } from '@webmcp-in-practice/webmcp-kit';
import { useEffect } from 'react';
import { audit } from '@/lib/api';

/**
 * Page-wide WebMCP plumbing: an audit log of every execute() call and the browser's toolactivated / toolcancel
 * events. A call that failed or was cancelled gets no toast: its message is for the assistant, and the audit log
 * keeps it. What the assistant does shows in the page itself (the calculator, the filled-in form).
 */
export function WebMCPRuntime() {
  // Mounted after the page in the layout, so this runs after the route's tools started registering.
  useEffect(() => markHydrated(), []);

  useEffect(() => {
    const stopEvents = watchBrowserToolEvents();
    const stopActivity = onToolActivity((event) => {
      if (event.type === 'end') {
        audit.record({ tool: event.tool, ok: event.ok, ms: event.ms, ...(event.message ? { message: event.message.slice(0, 500) } : {}) });
      }
    });
    return () => {
      stopEvents();
      stopActivity();
    };
  }, []);
  return null;
}
