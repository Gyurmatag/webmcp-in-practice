'use client';

import { emitToolActivity, getModelContext, toolError } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useRef, useState } from 'react';
import { Notice, selectClass, textareaClass } from '@/components/common';
import { AssistantFilledLine, ToolFormStyles } from '@/components/ToolFormChrome';
import { useToast } from '@/components/Toasts';
import { Button } from '@/components/ui/button';
import { REFUND_REASONS } from '@/domain/schemas';
import { bookings as api } from '@/lib/api';

/** A submit event of a WebMCP declarative form (Chrome adds agentInvoked and respondWith). */
type ToolSubmitEvent = SubmitEvent & { agentInvoked?: boolean; respondWith(result: Promise<unknown>): void };

/**
 * Mini demo 2: a declarative WebMCP tool. The browser builds the schema from the form; there is no toolautosubmit,
 * so an assistant can only fill it in and the customer clicks Send request.
 */
export function RefundForm({ bookings }: { bookings: { id: string; label: string }[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // The assistant's fill waits for Send. Cancel (a reset) aborts its call, but Chrome 159 fires no toolcancel for
  // that, so report the customer's cancel ourselves: the audit log and the toast still show it.
  useEffect(() => {
    const form = ref.current!;
    let agentFillPending = false;
    const onReset = () => {
      if (agentFillPending) emitToolActivity({ type: 'cancel', tool: 'request_refund', at: Date.now() });
      agentFillPending = false;
    };
    const onSubmitted = () => (agentFillPending = false);
    form.addEventListener('reset', onReset);
    form.addEventListener('submit', onSubmitted);
    const mc = getModelContext() as (EventTarget & object) | undefined;
    const onActivated = (e: Event) => {
      if ((e as Event & { toolName?: string }).toolName === 'request_refund') {
        agentFillPending = true;
        setMessage(null);
      }
    };
    if (mc && 'addEventListener' in mc) mc.addEventListener('toolactivated', onActivated);
    return () => {
      form.removeEventListener('reset', onReset);
      form.removeEventListener('submit', onSubmitted);
      if (mc && 'removeEventListener' in mc) mc.removeEventListener('toolactivated', onActivated);
    };
  }, []);

  useEffect(() => {
    const form = ref.current!;

    async function send(form: HTMLFormElement) {
      const data = new FormData(form);
      const note = String(data.get('note') ?? '').trim();
      try {
        const result = await api.requestRefund(
          { booking: String(data.get('booking') ?? ''), reason: String(data.get('reason') ?? ''), ...(note ? { note } : {}) },
          { agent: form.dataset.lastSubmitAgentInvoked === 'true' }, // the audit log says the assistant filled it
        );
        setMessage({ ok: true, text: result.message });
        toast({ tone: 'success', title: `Refund request ${result.refund} sent`, body: result.message });
        // Reset only after the agent's call resolved: a form.reset() while the call is pending aborts it (Chrome 159).
        setTimeout(() => form.reset(), 0);
        return result;
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        setMessage({ ok: false, text });
        return toolError(text);
      }
    }

    // For the demo and the tests: was this submit part of an agent's call?
    const mark = (e: Event) => (form.dataset.lastSubmitAgentInvoked = String(Boolean((e as ToolSubmitEvent).agentInvoked)));
    const onSubmit = (e: ToolSubmitEvent) => {
      e.preventDefault();
      const done = send(form);
      if (e.agentInvoked) e.respondWith(done);
    };
    form.addEventListener('submit', mark);
    form.addEventListener('submit', onSubmit as EventListener);
    return () => {
      form.removeEventListener('submit', mark);
      form.removeEventListener('submit', onSubmit as EventListener);
    };
  }, [toast]);

  return (
    <section className="mt-16 max-w-[560px]" aria-labelledby="refund-title">
      <ToolFormStyles />
      <h2 id="refund-title" className="text-2xl">
        Ask for a refund
      </h2>
      <p className="mt-1 text-base text-muted-foreground">The box office answers within 2 working days.</p>
      <form
        ref={ref}
        toolname="request_refund"
        tooldescription="Ask the box office for money back on one of the customer's bookings. The customer checks the request and sends it."
        className="mt-6 space-y-5"
        data-testid="refund-form"
      >
        <AssistantFilledLine />
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Booking</span>
          <select name="booking" required className={selectClass} defaultValue="" toolparamdescription="The booking id, e.g. B-2003">
            <option value="" disabled>
              Choose a booking
            </option>
            {bookings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Reason</span>
          <select name="reason" required className={selectClass} defaultValue="" toolparamdescription="Why the customer wants the money back">
            <option value="" disabled>
              Choose a reason
            </option>
            {REFUND_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Note</span>
          <textarea name="note" rows={3} maxLength={500} className={textareaClass} toolparamdescription='Anything the box office should know. Required for "Other"' />
        </label>
        {message && (
          <Notice tone={message.ok ? 'success' : 'error'} role="status" data-testid="refund-message">
            {message.text}
          </Notice>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3 pt-1">
          <Button size="lg" data-testid="send-refund">
            Send request
          </Button>{' '}
          {/* no toolautosubmit */}
          {/* Only while the assistant's fill waits: the reset ends its call with an error and sends nothing */}
          <Button type="reset" size="lg" variant="ghost" data-tool-cancel className="hidden">
            Cancel
          </Button>
          <span data-tool-idle className="text-sm text-muted-foreground">
            Nothing is sent until you click Send request.
          </span>
        </div>
      </form>
    </section>
  );
}
