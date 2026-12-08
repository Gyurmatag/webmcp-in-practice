import 'server-only';

/** An error with an HTTP status and a message the caller (UI or agent) can act on. */
export class ServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}

export const invalid = (message: string) => new ServiceError(400, 'invalid_input', message);
export const unauthorized = () => new ServiceError(401, 'unauthorized', 'Not signed in. Reload the page to start a session.');
export const forbidden = (message = 'Guests can browse but not hold, cancel or refund. Sign in first.') =>
  new ServiceError(403, 'forbidden', message);
export const notFound = (message: string) => new ServiceError(404, 'not_found', message);
export const conflict = (message: string) => new ServiceError(409, 'conflict', message);
export const crossSite = () => new ServiceError(403, 'cross_site', 'Requests that change data must come from this app\'s own pages.');
export const unsupported = () => new ServiceError(415, 'unsupported_media_type', 'Send the request body as JSON (content-type: application/json).');
