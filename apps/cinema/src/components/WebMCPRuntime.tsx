'use client';

import { markHydrated, onToolActivity, watchBrowserToolEvents } from '@webmcp-in-practice/webmcp-kit';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { audit } from '@/lib/api';
import { on } from '@/lib/events';
import { useToast } from './Toasts';

/**
 * Page-wide WebMCP plumbing: an audit log entry for every execute() call (refused ones too), the
 * browser's toolactivated / toolcancel events, a toast when the assistant changed something, and a refresh
 * of the server-rendered data whenever something changed. A call that failed, or that the customer declined or
 * cancelled, gets no toast: its message is for the assistant, and the customer's own click needs no echo.
 * The audit log keeps all of them.
 */
export function WebMCPRuntime() {
  const toast = useToast();
  const router = useRouter();
  // Mounted after the page in the layout, so this runs after the route's tools started registering.
  useEffect(() => markHydrated(), []);

  useEffect(() => {
    const stopEvents = watchBrowserToolEvents();
    const stopActivity = onToolActivity((event) => {
      if (event.type === 'end') {
        audit.record({ tool: event.tool, ok: event.ok, ms: event.ms, input: event.input, ...(event.message ? { message: event.message.slice(0, 500) } : {}) });
      }
      // Chrome 159 fires toolactivated for imperative tools too; only a declarative form waits for the user.
      if (event.type === 'activated' && isDeclarative(event.tool))
        audit.record({ tool: event.tool, ok: true, ms: 0, event: 'activated', message: 'form filled by the assistant, waiting for the user' });
      if (event.type === 'cancel') {
        audit.record({ tool: event.tool, ok: false, ms: 0, event: 'cancel', message: 'cancelled' });
      }
    });
    const stopChanged = on('changed', (change) => {
      router.refresh();
      // A refund is sent by the customer's own click on the form, which shows the result in place.
      const title = change.what === 'hold' ? 'Seats held by your assistant' : change.what === 'booking' ? 'Booking cancelled' : null;
      if (change.by === 'assistant' && change.text && title) toast({ tone: 'agent', title, body: change.text });
    });
    return () => {
      stopEvents();
      stopActivity();
      stopChanged();
    };
  }, [toast, router]);
  return null;
}

function isDeclarative(tool: string): boolean {
  return document.querySelector(`form[toolname="${CSS.escape(tool)}"]`) !== null;
}
