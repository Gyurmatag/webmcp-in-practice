'use client';

import { type AgentSubmitEvent, toolError } from '@webmcp-in-practice/webmcp-kit';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Notice, selectClass } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/Toasts';
import { cards } from '@/lib/api';

// WebMCP declarative form states: the agent filled the form, the user still has to click.
// Inline because the CSS optimizer does not know these pseudo-classes yet.
const TOOL_FORM_CSS = `
form:tool-form-active { outline: 2px dashed var(--color-blue); outline-offset: 10px; border-radius: 0.75rem; }
button:tool-submit-active { outline: 3px solid var(--color-red); outline-offset: 3px; animation: pulse-ring 1.2s ease-in-out infinite; }
`;

/**
 * Declarative WebMCP tool. The browser builds the schema from the form; there is no
 * toolautosubmit, so an agent can only fill it in. The user clicks "Block card".
 */
export function ReportLostCardForm({ options }: { options: { id: string; label: string }[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const toast = useToast();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const form = ref.current!;

    async function blockCard(form: HTMLFormElement) {
      const data = new FormData(form);
      try {
        const result = await cards.block(String(data.get('card_id') ?? ''), String(data.get('reason') ?? ''));
        setMessage({ ok: true, text: `${result.card} is blocked. A replacement card will be sent.` });
        toast({ tone: 'success', title: `${result.card} blocked`, body: 'A replacement card will be sent.' });
        router.refresh();
        return `${result.card} is blocked (${result.block_reason}). A replacement card will be sent.`;
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        setMessage({ ok: false, text });
        return toolError(text);
      }
    }

    const onSubmit = (event: Event) => {
      const e = event as AgentSubmitEvent;
      e.preventDefault();
      const done = blockCard(form);
      if (e.agentInvoked) e.respondWith?.(done);
    };
    form.addEventListener('submit', onSubmit);
    return () => form.removeEventListener('submit', onSubmit);
  }, [router, toast]);

  return (
    <>
    <style>{TOOL_FORM_CSS}</style>
    <form ref={ref} toolname="report_lost_card" tooldescription="Block a lost or stolen card." className="space-y-5" data-testid="report-lost-card">
      <label className="block space-y-2">
        <span className="block text-sm font-semibold">Card</span>
        <select name="card_id" required className={selectClass} defaultValue="">
          <option value="" disabled>
            Choose a card
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <fieldset toolparamdescription="Why it is blocked">
        <legend className="mb-2 text-sm font-semibold">Reason</legend>
        <div className="flex gap-3">
          <label className="flex h-11 flex-1 cursor-pointer items-center gap-2.5 rounded-lg border border-input bg-card px-4 text-base shadow-xs transition-colors hover:border-foreground/30 has-checked:border-navy has-checked:ring-3 has-checked:ring-ring/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/15">
            <input type="radio" name="reason" value="lost" className="accent-red" /> Lost
          </label>
          <label className="flex h-11 flex-1 cursor-pointer items-center gap-2.5 rounded-lg border border-input bg-card px-4 text-base shadow-xs transition-colors hover:border-foreground/30 has-checked:border-navy has-checked:ring-3 has-checked:ring-ring/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/15">
            <input type="radio" name="reason" value="stolen" className="accent-red" /> Stolen
          </label>
        </div>
      </fieldset>
      {message && (
        <Notice tone={message.ok ? 'success' : 'error'} role="status">
          {message.text}
        </Notice>
      )}
      <div className="flex items-center gap-4">
        <Button size="lg">Block card</Button> {/* no toolautosubmit */}
        <span className="text-sm text-muted-foreground">Blocking is permanent. Freeze the card instead if you might find it.</span>
      </div>
    </form>
    </>
  );
}
