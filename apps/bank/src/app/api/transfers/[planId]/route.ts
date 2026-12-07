import { handler } from '@/server/http';
import { getTransfer } from '@/server/services/transfers';
import { currentUser } from '@/server/session';

type Ctx = { params: Promise<{ planId: string }> };

export const GET = handler<Ctx>(async (_request, { params }) => getTransfer((await currentUser()).id, (await params).planId));
