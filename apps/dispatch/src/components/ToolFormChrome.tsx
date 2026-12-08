import { BotIcon } from 'lucide-react';

/**
 * What a WebMCP declarative form shows while an assistant fills it: a labelled dashed outline, a pulsing ring
 * plus "Waiting for you" on the submit button (no toolautosubmit: the person submits), and a Cancel that resets
 * the form, which ends the agent's call with an AbortError (the form reports the cancel itself: Chrome 159 fires
 * no toolcancel for a reset).
 * Inline because the CSS optimizer does not know these pseudo-classes yet. A browser without WebMCP drops every
 * rule with an unknown pseudo-class, so the chip and the caption stay hidden there.
 * Motion instead of a static ring: a thin static ring turns into a thick border in a compressed stream.
 */
export const TOOL_FORM_CSS = `
form:tool-form-active { outline: 2px dashed var(--color-blue); outline-offset: 12px; border-radius: 0.75rem; }
form:tool-form-active [data-tool-chip], form:tool-form-active [data-tool-cancel] { display: inline-flex; }
button:tool-submit-active { box-shadow: 0 0 0 2px #fff, 0 0 0 5px rgb(229 31 64 / 0.5); animation: tool-submit-wait 1.6s ease-out infinite; }
button:tool-submit-active ~ [data-tool-waiting] { display: inline-flex; }
button:tool-submit-active ~ [data-tool-idle] { display: none; }
@keyframes tool-submit-wait {
  from { box-shadow: 0 0 0 2px #fff, 0 0 0 5px rgb(229 31 64 / 0.5); }
  to { box-shadow: 0 0 0 2px #fff, 0 0 0 12px rgb(229 31 64 / 0); }
}
@media (prefers-reduced-motion: reduce) { button:tool-submit-active { animation: none; } }
`;

export function ToolFormStyles() {
  return <style>{TOOL_FORM_CSS}</style>;
}

/** Sits on the top-left of the dashed outline. Put it first inside a `relative` form. */
export function AssistantFillingChip() {
  return (
    <span
      data-tool-chip
      className="pointer-events-none absolute -top-3 left-0 z-10 hidden -translate-y-1/2 items-center gap-1.5 rounded-full bg-blue px-2.5 py-0.5 text-[13px] leading-4 font-semibold text-white shadow-sm"
    >
      <BotIcon className="size-3.5" aria-hidden />
      Assistant is filling this in
    </span>
  );
}

/** Place it after the submit button, in the same parent (the CSS uses a sibling selector). */
export function WaitingCaption({ className = '' }: { className?: string }) {
  return (
    <span data-tool-waiting className={`hidden items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold text-blue ${className}`}>
      <span className="size-1.5 animate-pulse rounded-full bg-blue" aria-hidden />
      Waiting for you
    </span>
  );
}
