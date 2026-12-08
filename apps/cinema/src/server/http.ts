import 'server-only';
import { formatIssues } from '@webmcp-in-practice/webmcp-kit';
import type { z } from 'zod';
import { WhenError } from '@/domain/when';
import { ServiceError, invalid, unsupported } from './errors';

/** Validate with the shared schema; errors read like "hours must be at most 8, got 12." */
export function parseInput<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) throw invalid(formatIssues(result.error.issues));
  return result.data;
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ServiceError) {
    return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
  }
  if (error instanceof WhenError) {
    return Response.json({ error: { code: 'invalid_input', message: `when: ${error.message}` } }, { status: 400 });
  }
  console.error(error);
  return Response.json({ error: { code: 'internal', message: 'Something went wrong on our side.' } }, { status: 500 });
}

/** Thin HTTP adapter: run the service, map errors to status codes. */
export function handler<C = unknown>(fn: (request: Request, context: C) => Promise<unknown>) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      const result = await fn(request, context);
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** A POST body must be sent as JSON: a cross-site form (text/plain, form-encoded) is refused before it is read. */
export async function readJson(request: Request): Promise<unknown> {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) throw unsupported();
  try {
    return await request.json();
  } catch {
    throw invalid('Request body must be JSON.');
  }
}

/** Query string → plain object (only the keys that are present). */
export function query(request: Request): Record<string, string> {
  return Object.fromEntries(new URL(request.url).searchParams.entries());
}

/** Calls made by a WebMCP tool carry x-initiator: agent, so the audit log and the board can say "assistant". */
export function initiator(request: Request): 'agent' | 'ui' {
  return request.headers.get('x-initiator') === 'agent' ? 'agent' : 'ui';
}
