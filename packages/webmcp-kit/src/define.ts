import { z } from 'zod';
import { BUDGETS, checkToolBudgets } from './budgets';
import { isFixableError, isToolErrorResult, toolError } from './errors';
import { emitToolActivity, newCallId } from './telemetry';

export interface ToolSpec<S extends z.ZodObject> {
  name: string;
  title?: string;
  /** When to use the tool. Not how the UI works, and no field list: the schema carries that. */
  description: string;
  /** Shape and validation of the input. Becomes a loose JSON Schema; the strict checks run in code. */
  input: S;
  annotations?: WebMCP.ToolAnnotations;
  execute(input: z.output<S>, options: { signal: AbortSignal }): unknown;
}

export type DefinedTool = WebMCP.ModelContextTool & { inputSchema: Record<string, unknown> };

/** JSON Schema for the *input* side of a zod schema, without the `$schema` noise. */
export function toInputSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  return json;
}

/** "amount must be greater than 0, got -5. to is required: …" */
export function formatIssues(issues: z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => {
      const path = issue.path.join('.');
      return path ? `${path} ${issue.message}` : issue.message;
    })
    .join('. ')
    .concat('.');
}

/**
 * Typed registerTool definition: zod → JSON Schema, input validation, fixable errors as
 * `{ isError: true }`, output budget warning, and telemetry for an audit log.
 */
export function defineTool<S extends z.ZodObject>(spec: ToolSpec<S>): DefinedTool {
  const inputSchema = toInputSchema(spec.input);
  const tool: DefinedTool = {
    name: spec.name,
    ...(spec.title ? { title: spec.title } : {}),
    description: spec.description,
    inputSchema,
    ...(spec.annotations ? { annotations: spec.annotations } : {}),
    async execute(raw, { signal }) {
      const id = newCallId();
      const started = performance.now();
      emitToolActivity({ type: 'start', tool: spec.name, id, at: Date.now() });
      const finish = (ok: boolean, message?: string) =>
        emitToolActivity({
          type: 'end',
          tool: spec.name,
          id,
          at: Date.now(),
          ok,
          ms: Math.round(performance.now() - started),
          ...(message ? { message } : {}),
        });

      const parsed = spec.input.safeParse(raw ?? {});
      if (!parsed.success) {
        const message = formatIssues(parsed.error.issues);
        finish(false, message);
        return toolError(message);
      }
      try {
        const result = await spec.execute(parsed.data, { signal });
        if (isToolErrorResult(result)) {
          finish(false, result.content[0]?.text);
          return result;
        }
        const output = typeof result === 'string' ? result : JSON.stringify(result);
        if (output.length > BUDGETS.output)
          console.warn(`[webmcp-kit] ${spec.name} returned ${output.length} chars (budget ${BUDGETS.output})`);
        finish(true);
        return output;
      } catch (error) {
        if (isFixableError(error)) {
          finish(false, error.message);
          return toolError(error.message);
        }
        finish(false, error instanceof Error ? error.message : String(error));
        throw error; // a bug or a cancellation: let the caller see it
      }
    },
  };

  if (process.env.NODE_ENV !== 'production') {
    const problems = checkToolBudgets(tool);
    if (problems.length) console.warn(`[webmcp-kit] ${spec.name}: ${problems.join('; ')}`);
  }
  return tool;
}
