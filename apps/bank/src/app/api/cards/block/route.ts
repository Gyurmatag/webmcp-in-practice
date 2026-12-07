import { BlockCardInput } from '@/domain/schemas';
import { handler, parseInput, readJson } from '@/server/http';
import { blockCard } from '@/server/services/cards';
import { currentUser } from '@/server/session';

export const POST = handler(async (request) => {
  const user = await currentUser();
  const { card_id, reason } = parseInput(BlockCardInput, await readJson(request));
  return blockCard(user.id, card_id, reason);
});
