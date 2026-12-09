import { errorResponse } from '@/server/http';
import { notFound } from '@/server/errors';

/**
 * Any /api path the bank doesn't have: a JSON 404 like the other API errors. Without this, Next renders the
 * not-found page inside the root layout, which needs a session; the sign-in proxy skips /api, so a first request
 * without one ended in a 500.
 */
const missing = (request: Request) => errorResponse(notFound(`No such API: ${request.method} ${new URL(request.url).pathname}.`));

export const GET = missing;
export const POST = missing;
export const PUT = missing;
export const PATCH = missing;
export const DELETE = missing;
