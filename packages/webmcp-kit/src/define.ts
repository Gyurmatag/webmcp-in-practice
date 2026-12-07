import { z } from 'zod';
import { toolError } from './errors';
import { instrumentTool } from './instrument';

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
 * Typed registerTool definition from a zod schema: zod → JSON Schema, input validation, then the
 * same runtime as instrumentTool (fixable errors as `{ isError: true }`, budgets, telemetry).
 * The result is returned as is; the browser serializes it.
 */
export function defineTool<S extends z.ZodObject>(spec: ToolSpec<S>): DefinedTool {
  return instrumentTool<DefinedTool>({
    name: spec.name,
    ...(spec.title ? { title: spec.title } : {}),
    description: spec.description,
    inputSchema: toInputSchema(spec.input),
    ...(spec.annotations ? { annotations: spec.annotations } : {}),
    async execute(raw, { signal }) {
      const parsed = spec.input.safeParse(raw ?? {});
      if (!parsed.success) return toolError(formatIssues(parsed.error.issues));
      return spec.execute(parsed.data, { signal });
    },
  });
}
