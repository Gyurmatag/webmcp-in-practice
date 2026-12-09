// The HTTP API outside the tools: unknown paths.
import { expect, test } from './fixtures';

test('an API path the bank does not have answers a JSON 404, also as the first request without a session', async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL });
  for (const method of ['GET', 'POST'] as const) {
    const res = await api.fetch('/api/holds', { method, data: method === 'POST' ? {} : undefined, headers: { origin: baseURL! } });
    expect(res.status()).toBe(404);
    expect((await res.json()).error.code).toBe('not_found');
  }
  await api.dispose();
});
