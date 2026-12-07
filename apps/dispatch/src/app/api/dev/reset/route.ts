import { handler } from '@/server/http';
import { assertDevEndpoints, reset } from '@/server/services/dev';

export const POST = handler(async () => {
  assertDevEndpoints();
  return reset();
});
