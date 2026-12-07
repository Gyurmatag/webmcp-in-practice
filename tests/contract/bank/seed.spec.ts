// The same seed must produce the same answers: benchmark checkers depend on it.
import { expect, test } from './fixtures';

test('resetting twice gives identical data', async ({ request, state }) => {
  const first = await state();
  await request.post('/api/dev/reset');
  const second = await state();
  expect(second).toEqual(first);
  expect(first.plans).toEqual([]);
  expect(first.cards.map((c) => [c.last4, c.status])).toEqual([
    ['4821', 'active'],
    ['7356', 'active'],
  ]);
});
