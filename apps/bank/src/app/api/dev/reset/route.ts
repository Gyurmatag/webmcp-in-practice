import { handler } from '@/server/http';
import { assertDevEndpoints, resetDemoData } from '@/server/services/dev';

/** Reload the deterministic seed. Tests and the benchmark call this before every run. */
export const POST = handler(async () => {
  assertDevEndpoints();
  resetDemoData();
  return { ok: true };
});
