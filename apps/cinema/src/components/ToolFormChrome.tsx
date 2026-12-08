/**
 * What a WebMCP declarative form shows while an assistant has filled it and waits for the person (no
 * toolautosubmit): one calm line at the top, a quiet tint on the fields, and an emphasised submit button. Cancel
 * resets the form, which ends the agent's call (the form reports that itself: Chrome 159 fires no toolcancel on a
 * reset). No dashed outlines, dots or badges.
 * Inline because the CSS optimizer does not know these pseudo-classes yet. A browser without WebMCP drops every rule
 * with an unknown pseudo-class, so the line and the Cancel button stay hidden there.
 */
export const TOOL_FORM_CSS = `
form:tool-form-active [data-tool-line] { display: block; }
form:tool-form-active [data-tool-cancel] { display: inline-flex; }
form:tool-form-active :is(input, select, textarea):not([type=hidden]) { background-color: rgb(31 54 229 / 0.045); border-color: rgb(31 54 229 / 0.35); }
button:tool-submit-active { box-shadow: 0 0 0 3px #fffaf6, 0 0 0 6px rgb(229 31 64 / 0.35); animation: tool-submit-glow 2.4s ease-in-out infinite; }
button:tool-submit-active ~ [data-tool-idle] { display: none; }
@keyframes tool-submit-glow {
  0%, 100% { box-shadow: 0 0 0 3px #fffaf6, 0 0 0 6px rgb(229 31 64 / 0.35); }
  50% { box-shadow: 0 0 0 3px #fffaf6, 0 0 0 9px rgb(229 31 64 / 0.18); }
}
@media (prefers-reduced-motion: reduce) { button:tool-submit-active { animation: none; } }
`;

export function ToolFormStyles() {
  return <style>{TOOL_FORM_CSS}</style>;
}

/** The one line that says the assistant filled the form in. Put it first inside the form. */
export function AssistantFilledLine({ children = 'Your assistant filled this in. Check it, then send it yourself.' }: { children?: React.ReactNode }) {
  return (
    <p data-tool-line className="hidden text-base font-semibold text-blue" role="status">
      {children}
    </p>
  );
}
