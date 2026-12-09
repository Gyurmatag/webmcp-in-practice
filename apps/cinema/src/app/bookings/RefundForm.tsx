'use client';

import { emitToolActivity, getModelContext, toolError } from '@webmcp-in-practice/webmcp-kit';
import { useToolForm } from '@webmcp-in-practice/webmcp-kit/react';
import { useEffect, useRef, useState } from 'react';
import { Notice, selectClass, textareaClass } from '@/components/common';
import { AssistantFilledLine, ToolFormStyles } from '@/components/ToolFormChrome';
import { Button } from '@/components/ui/button';
import { REFUND_REASONS } from '@/domain/schemas';
import { bookings as api } from '@/lib/api';

/** A submit event of a WebMCP declarative form (Chrome adds agentInvoked and respondWith). */
type ToolSubmitEvent = SubmitEvent & { agentInvoked?: boolean; respondWith(result: Promise<unknown>): void };

/** The form's declarative tool: from useToolForm, so it appears in the same commit as the app's other tools. */
const REFUND_TOOL = {
  name: 'request_refund',
  description: "Ask the box office for money back on one of the customer's bookings. The customer checks the request and sends it.",
};

/**
 * Mini demo 2: a declarative WebMCP tool. The browser builds the schema from the form; there is no toolautosubmit,
 * so an assistant can only fill it in and the customer clicks Send request.
 */
export function RefundForm({ bookings }: { bookings: { id: string; label: string }[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const toolProps = useToolForm(ref, REFUND_TOOL);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // The assistant's fill waits for Send. Discard (a reset) aborts its call. Chrome's docs say the reset fires
  // toolcancel, but Chrome 159 fires none, so if no toolcancel for this form follows within a moment, report the
  // customer's cancel ourselves, so the audit log shows it once either way.
  useEffect(() => {
    const form = ref.current!;
    let agentFillPending = false;
    let browserCancel = false;
    let pendingReport: ReturnType<typeof setTimeout> | undefined;
    // No placeholder <option value="">: the browser would offer "" to agents as a value. The selects start empty
    // instead (selectedIndex -1, so a required select is :invalid and <Placeholder> shows its text), also after a reset.
    const clear = () => form.querySelectorAll<HTMLSelectElement>('select[data-placeholder]').forEach((el) => (el.selectedIndex = -1));
    clear();
    const onReset = () => {
      setTimeout(clear, 0);
      if (agentFillPending) {
        browserCancel = false;
        pendingReport = setTimeout(() => {
          if (!browserCancel) emitToolActivity({ type: 'cancel', tool: 'request_refund', at: Date.now() });
        }, 50);
      }
      agentFillPending = false;
    };
    const onSubmitted = () => (agentFillPending = false);
    form.addEventListener('reset', onReset);
    form.addEventListener('submit', onSubmitted);
    const mc = getModelContext() as (EventTarget & object) | undefined;
    const toolName = (e: Event) => (e as Event & { toolName?: string }).toolName;
    const onActivated = (e: Event) => {
      if (toolName(e) === 'request_refund') {
        agentFillPending = true;
        setMessage(null);
      }
    };
    const onCancel = (e: Event) => {
      if (toolName(e) === 'request_refund') browserCancel = true;
    };
    if (mc && 'addEventListener' in mc) {
      mc.addEventListener('toolactivated', onActivated);
      mc.addEventListener('toolcancel', onCancel);
    }
    return () => {
      clearTimeout(pendingReport);
      form.removeEventListener('reset', onReset);
      form.removeEventListener('submit', onSubmitted);
      if (mc && 'removeEventListener' in mc) {
        mc.removeEventListener('toolactivated', onActivated);
        mc.removeEventListener('toolcancel', onCancel);
      }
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
        // Chrome focuses Send request when an assistant fills the form, so the focus ring would stay after the click.
        if (document.activeElement instanceof HTMLElement && form.contains(document.activeElement)) document.activeElement.blur();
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
  }, []);

  return (
    <section className="mt-16 max-w-[560px]" aria-labelledby="refund-title">
      <ToolFormStyles />
      {/* A sent request gets its own confirmation; the empty form below is clearly for another one. */}
      {message?.ok && (
        <p className="mb-10 text-lg font-semibold text-green-dark" role="status" data-testid="refund-message">
          {message.text}
        </p>
      )}
      <h2 id="refund-title" className="text-2xl">
        {message?.ok ? 'Ask for another refund' : 'Ask for a refund'}
      </h2>
      {!message?.ok && <p className="mt-1 text-base text-muted-foreground">The box office answers within 2 working days.</p>}
      {/* toolname and tooldescription come from useToolForm: they appear in the same commit as the app's other tools */}
      <form ref={ref} {...toolProps} className="mt-6 space-y-5" data-testid="refund-form">
        <AssistantFilledLine />
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Booking</span>
          <Placeholder text="Choose a booking">
            <select name="booking" required data-placeholder className={`peer ${selectClass}`} toolparamdescription="The booking id, e.g. B-2003">
              {bookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </Placeholder>
        </label>
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Reason</span>
          <Placeholder text="Choose a reason">
            <select name="reason" required data-placeholder className={`peer ${selectClass}`} toolparamdescription="Why the customer wants the money back">
              {REFUND_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Placeholder>
        </label>
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Note</span>
          <textarea name="note" rows={3} maxLength={500} className={textareaClass} toolparamdescription='Anything the box office should know. Required for "Other"' />
        </label>
        {message && !message.ok && (
          <Notice tone="error" role="status" data-testid="refund-message">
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
            Discard
          </Button>
        </div>
      </form>
    </section>
  );
}

/** Placeholder text over an empty required select (shown while it is :invalid). */
function Placeholder({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <span className="relative block">
      {children}
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 hidden items-center text-base text-muted-foreground peer-invalid:flex md:text-sm">
        {text}
      </span>
    </span>
  );
}
