import { handler } from '@/server/http';
import { getApplication } from '@/server/services/loans';
import { currentUser } from '@/server/session';

/** The signed-in customer's current application (a new draft if there is none). */
export const GET = handler(async () => getApplication((await currentUser()).id));
