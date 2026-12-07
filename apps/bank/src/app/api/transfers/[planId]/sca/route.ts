import { handler } from '@/server/http';
import { getScaCode } from '@/server/services/transfers';
import { currentUser } from '@/server/session';

type Ctx = { params: Promise<{ planId: string }> };

/** Mock phone: a real bank sends the code out of band. Shown only after the user clicks Confirm. */
export const POST = handler<Ctx>(async (_request, { params }) => ({ code: await getScaCode((await currentUser()).id, (await params).planId) }));
