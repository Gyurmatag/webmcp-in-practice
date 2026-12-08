'use client';

import { toolError } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/Toasts';
import { Notice, inputClass, selectClass } from '@/components/common';
import { Button } from '@/components/ui/button';
import { team } from '@/lib/api';

// Declarative form states: the agent filled the form, the user still has to click Save absence.
// Inline because the CSS optimizer does not know these pseudo-classes yet.
/** A submit event of a WebMCP declarative form (Chrome adds agentInvoked and respondWith). */
type ToolSubmitEvent = SubmitEvent & { agentInvoked?: boolean; respondWith(result: Promise<unknown>): void };

const TOOL_FORM_CSS = `
form:tool-form-active { outline: 2px dashed var(--color-blue); outline-offset: 10px; border-radius: 0.75rem; }
button:tool-submit-active { outline: 3px solid var(--color-red); outline-offset: 3px; animation: pulse-ring 1.2s ease-in-out infinite; }
`;

/**
 * Slide 9: a declarative WebMCP tool. The browser builds the schema from the form; there is no
 * toolautosubmit, so an agent can only fill it in and the user clicks Save absence.
 */
export function ReportAbsenceForm({ technicians }: { technicians: string[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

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
      <style>{TOOL_FORM_CSS}</style>
      <form
        ref={ref}
        toolname="report_absence"
        tooldescription="Mark a technician as absent for a day."
        className="space-y-5"
        data-testid="report-absence"
      >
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
        <label className="block space-y-2">
          <span className="block text-sm font-semibold">Date</span>
          <input type="date" name="date" required className={inputClass} />
        </label>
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
        <div className="flex items-center gap-4 pt-1">
          <Button size="lg">Save absence</Button> {/* no toolautosubmit */}
          <span className="text-sm text-muted-foreground">The board greys out the day.</span>
        </div>
      </form>
    </>
  );
}
