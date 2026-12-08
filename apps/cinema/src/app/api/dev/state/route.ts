import { handler } from '@/server/http';
import { assertDevEndpoints, state } from '@/server/services/dev';

export const dynamic = 'force-dynamic';
export const GET = handler(async () => {
  assertDevEndpoints();
  return state();
});
