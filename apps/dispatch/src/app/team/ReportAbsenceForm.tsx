'use client';

import { emitToolActivity, getModelContext, toolError } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/Toasts';
import { AssistantFillingChip, ToolFormStyles, WaitingCaption } from '@/components/ToolFormChrome';
import { Notice, inputClass, selectClass } from '@/components/common';
import { Button } from '@/components/ui/button';
import { formatDay } from '@/domain/calendar';
import { team } from '@/lib/api';

/** A submit event of a WebMCP declarative form (Chrome adds agentInvoked and respondWith). */
type ToolSubmitEvent = SubmitEvent & { agentInvoked?: boolean; respondWith(result: Promise<unknown>): void };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Slide 9: a declarative WebMCP tool. The browser builds the schema from the form; there is no
 * toolautosubmit, so an agent can only fill it in and the user clicks Save absence.
 */
export function ReportAbsenceForm({ technicians }: { technicians: string[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [date, setDate] = useState('');

  // The caption under the native date input ("Thu 10 Dec 2026") follows the field, also when the assistant fills it.
  useEffect(() => {
    const form = ref.current!;
    const read = () => setDate((form.elements.namedItem('date') as HTMLInputElement).value);
    const later = () => setTimeout(read, 0);
    // The assistant's fill waits for Save. Cancel (a reset) aborts its call, but Chrome 159 fires no toolcancel
    // for that, so report the user's cancel ourselves: the audit log and the toast still show it.
    let agentFillPending = false;
    const onReset = () => {
      later();
      if (agentFillPending) emitToolActivity({ type: 'cancel', tool: 'report_absence', at: Date.now() });
      agentFillPending = false;
    };
    const onSubmitted = () => (agentFillPending = false);
    form.addEventListener('input', read);
    form.addEventListener('change', read);
    form.addEventListener('reset', onReset);
    form.addEventListener('submit', onSubmitted);
    // Some builds fill the fields without input events: read them when the tool runs, too.
    const mc = getModelContext() as (EventTarget & object) | undefined;
    const onActivated = (e: Event) => {
      if ((e as Event & { toolName?: string }).toolName !== 'report_absence') return;
      agentFillPending = true;
      later();
    };
    if (mc && 'addEventListener' in mc) mc.addEventListener('toolactivated', onActivated);
    return () => {
      form.removeEventListener('input', read);
      form.removeEventListener('change', read);
      form.removeEventListener('reset', onReset);
      form.removeEventListener('submit', onSubmitted);
      if (mc && 'removeEventListener' in mc) mc.removeEventListener('toolactivated', onActivated);
    };
  }, []);

  useEffect(() => {
    const form = ref.current!;

    async function saveAbsence(form: HTMLFormElement) {
      const data = new FormData(form);
      try {
        const result = await team.reportAbsence(
          {
            technician: String(data.get('technician') ?? ''),
            date: String(data.get('date') ?? ''),
            reason: String(data.get('reason') ?? ''),
          },
          { agent: form.dataset.lastSubmitAgentInvoked === 'true' }, // the audit log says the assistant filled it
        );
        setMessage({ ok: true, text: result.message });
        toast({ tone: 'success', title: `${result.name} absent on ${result.day}`, body: result.affected_jobs.length ? result.message : undefined });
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

    // The submit handler from slide 9
    const onSubmit = (e: ToolSubmitEvent) => {
      e.preventDefault();
      const done = saveAbsence(form);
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
    <>
      <ToolFormStyles />
      <form
        ref={ref}
        toolname="report_absence"
        tooldescription="Mark a technician as absent for a day."
        className="relative mt-2 space-y-5 pt-2"
        data-testid="report-absence"
      >
        <AssistantFillingChip />
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Technician</span>
          <select name="technician" required className={selectClass} defaultValue="">
            <option value="" disabled>
              Choose a technician
            </option>
            {technicians.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <div className="space-y-2">
          {/* The caption stays outside the label: Chrome builds the parameter description from the label text. */}
          <label className="block space-y-2">
            <span className="block text-sm font-semibold">Date</span>
            <input type="date" name="date" required className={inputClass} />
          </label>
          <p className="min-h-5 text-sm text-muted-foreground tabular" data-testid="absence-date-caption">
            {ISO_DATE.test(date) ? `${formatDay(date)} ${date.slice(0, 4)}` : 'Pick the day the technician is out'}
          </p>
        </div>
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Reason</span>
          <select name="reason" toolparamdescription="Why the technician is out" className={selectClass}>
            <option value="sick">Sick</option>
            <option value="training">Training</option>
          </select>
        </label>
        {message && (
          <Notice tone={message.ok ? 'success' : 'error'} role="status" data-testid="absence-message">
            {message.text}
          </Notice>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-1">
          <Button size="lg">Save absence</Button> {/* no toolautosubmit */}
          {/* Only while the assistant's fill waits: the reset ends its call with an error and saves nothing */}
          <Button type="reset" size="lg" variant="ghost" data-tool-cancel className="hidden">
            Cancel
          </Button>
          <WaitingCaption />
          <span data-tool-idle className="text-sm text-muted-foreground">
            The board greys out the day.
          </span>
        </div>
      </form>
    </>
  );
}
