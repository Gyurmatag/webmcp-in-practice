import { handler } from '@/server/http';
import { assertDevEndpoints, demoState } from '@/server/services/dev';

/** DB probe for tests and the benchmark checker. The user is always the demo customer. */
export const GET = handler(async (request) => {
  assertDevEndpoints();
  const user = new URL(request.url).searchParams.get('user') ?? 'u_1';
  return demoState(user);
});
