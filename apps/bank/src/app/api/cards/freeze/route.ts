import { CardInput } from '@/domain/schemas';
import { handler, parseInput, readJson } from '@/server/http';
import { freezeCard } from '@/server/services/cards';
import { currentUser } from '@/server/session';

export const POST = handler(async (request) => {
  const user = await currentUser();
  return freezeCard(user.id, parseInput(CardInput, await readJson(request)).card);
});
