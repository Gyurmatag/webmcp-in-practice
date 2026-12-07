import { handler } from '@/server/http';
import { listPayees, payeeView } from '@/server/services/payees';
import { currentUser } from '@/server/session';

export const GET = handler(async () => ({ payees: (await listPayees((await currentUser()).id)).map(payeeView) }));
