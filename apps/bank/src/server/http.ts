import 'server-only';
import { formatIssues } from '@webmcp-in-practice/webmcp-kit';
import type { z } from 'zod';
import { PeriodError } from '@/domain/period';
import { ServiceError, invalid } from './errors';

/** Validate with the shared schema; errors read like "amount must be greater than 0, got -5." */
export function parseInput<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) throw invalid(formatIssues(result.error.issues));
  return result.data;
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ServiceError) {
    return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
  }
  if (error instanceof PeriodError) {
    return Response.json({ error: { code: 'invalid_input', message: `period: ${error.message}` } }, { status: 400 });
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

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw invalid('Request body must be JSON.');
  }
}

export function initiator(request: Request): 'agent' | 'ui' {
  return request.headers.get('x-initiator') === 'agent' ? 'agent' : 'ui';
}
