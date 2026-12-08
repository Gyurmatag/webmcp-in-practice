import 'server-only';
import { formatIssues } from '@webmcp-in-practice/webmcp-kit';
import type { z } from 'zod';
import { WhenError } from '@/domain/when';
import { ServiceError, crossSite, invalid, unsupported } from './errors';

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

/**
 * Whether a request comes from this app's own pages. No Origin header (curl, server-side code) passes. The Host
 * header is the address the browser used: `request.url` says localhost under `next start`, even when the page was
 * opened as 127.0.0.1.
 */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  if (origin === 'null') return false;
  const host = request.headers.get('host') ?? new URL(request.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Thin HTTP adapter: run the service, map errors to status codes. A request that changes data and comes from
 * another origin's page (an Origin header that isn't ours, e.g. a form on localhost:3001) is refused first: the
 * session cookie is SameSite=Lax, and the other demo apps on localhost count as the same site.
 */
export function handler<C = unknown>(fn: (request: Request, context: C) => Promise<unknown>) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD' && !sameOrigin(request)) throw crossSite();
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
