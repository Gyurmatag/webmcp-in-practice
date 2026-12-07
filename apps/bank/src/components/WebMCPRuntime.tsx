'use client';

import { markHydrated, onToolActivity, watchBrowserToolEvents } from '@webmcp-in-practice/webmcp-kit';
import { useEffect } from 'react';
import { audit } from '@/lib/api';
import { useToast } from './Toasts';

/**
 * Page-wide WebMCP plumbing: an audit log of every execute() call, the browser's
 * toolactivated / toolcancel events, and a visible trace so the user sees what the agent does.
 */
export function WebMCPRuntime() {
  const toast = useToast();
  // Mounted after the page in the layout, so this runs after the route's tools started registering.
  useEffect(() => markHydrated(), []);

  useEffect(() => {
    const stopEvents = watchBrowserToolEvents();
    const stopActivity = onToolActivity((event) => {
      if (event.type === 'end') {
        audit.record({ tool: event.tool, ok: event.ok, ms: event.ms, ...(event.message ? { message: event.message.slice(0, 500) } : {}) });
        if (!event.ok) toast({ tone: 'error', title: `Assistant · ${event.tool} refused`, body: event.message, ttl: 6000 });
      }
      if (event.type === 'cancel') toast({ tone: 'info', title: `Assistant cancelled ${event.tool}` });
    });
    return () => {
      stopEvents();
      stopActivity();
    };
  }, [toast]);
  return null;
}
