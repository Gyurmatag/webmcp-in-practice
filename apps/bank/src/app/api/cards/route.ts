import { handler } from '@/server/http';
import { cardView, listCards } from '@/server/services/cards';
import { currentUser } from '@/server/session';

export const GET = handler(async () => ({ cards: (await listCards((await currentUser()).id)).map(cardView) }));
