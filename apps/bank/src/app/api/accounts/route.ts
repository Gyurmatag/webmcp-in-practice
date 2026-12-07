import { handler } from '@/server/http';
import { accountsSummary } from '@/server/services/accounts';
import { currentUser } from '@/server/session';

export const GET = handler(async () => accountsSummary((await currentUser()).id));
