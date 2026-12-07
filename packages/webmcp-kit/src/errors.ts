/**
 * An error the agent can fix. Tools turn it into `{ isError: true }` instead of throwing,
 * so Playwright's callTool returns it and agents read the message. A plain throw is a bug.
 */
export class ToolError extends Error {
  readonly isToolError = true;
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

export interface ToolErrorResult {
  content: { type: 'text'; text: string }[];
  isError: true;
}

export function toolError(message: string): ToolErrorResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

export function isToolErrorResult(value: unknown): value is ToolErrorResult {
  return typeof value === 'object' && value !== null && (value as { isError?: unknown }).isError === true;
}

export function isFixableError(error: unknown): error is Error {
  return typeof error === 'object' && error !== null && (error as { isToolError?: unknown }).isToolError === true;
}
