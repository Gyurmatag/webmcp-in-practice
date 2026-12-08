import { BUDGETS, checkToolBudgets } from './budgets';
import { isFixableError, isToolErrorResult, toolError } from './errors';
import { emitToolActivity, newCallId } from './telemetry';

/**
 * Wrap a plain registerTool definition with the runtime every tool needs, without touching its
 * name, description, schema or annotations:
 * - telemetry for the audit log (start / end, input, outcome, duration),
 * - errors the agent can fix (ToolError) become `{ isError: true }` results instead of throws,
 * - an output budget warning.
 * The result is returned as is: the browser serializes it, so we never JSON.stringify it ourselves.
 */
export function instrumentTool<T extends WebMCP.ModelContextTool>(tool: T): T {
  if (process.env.NODE_ENV !== 'production') {
    const problems = checkToolBudgets(tool);
    if (problems.length) console.warn(`[webmcp-kit] ${tool.name}: ${problems.join('; ')}`);
  }
  return {
    ...tool,
    async execute(input: Record<string, unknown>, options: WebMCP.ToolExecuteCallbackOptions) {
      const id = newCallId();
      const started = performance.now();
      emitToolActivity({ type: 'start', tool: tool.name, id, at: Date.now(), input });
      const finish = (ok: boolean, message?: string) =>
        emitToolActivity({
          type: 'end',
          tool: tool.name,
          id,
          at: Date.now(),
          ok,
          ms: Math.round(performance.now() - started),
          input,
          ...(message ? { message } : {}),
        });
      try {
        const result = await tool.execute(input ?? {}, options);
        if (isToolErrorResult(result)) {
          finish(false, result.content[0]?.text);
          return result;
        }
        const size = typeof result === 'string' ? result.length : (JSON.stringify(result)?.length ?? 0);
        if (size > BUDGETS.output) console.warn(`[webmcp-kit] ${tool.name} returned ${size} chars (budget ${BUDGETS.output})`);
        finish(true);
        return result;
      } catch (error) {
        if (isFixableError(error)) {
          finish(false, error.message);
          return toolError(error.message);
        }
        finish(false, error instanceof Error ? error.message : String(error));
        // The agent gave up or the page is going away: nothing to answer.
        if (options?.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
        // Our side failed (a bug, HTTP 5xx). Chrome does not pass a thrown error's message to the agent, so say it.
        return toolError(`${tool.name} failed on the page's side${error instanceof Error && error.message ? `: ${error.message}` : ''}. Try once more; if it fails again, tell the user.`);
      }
    },
  };
}
