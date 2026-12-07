import { handler } from '@/server/http';
import { cancelTransfer } from '@/server/services/transfers';
import { currentUser } from '@/server/session';

type Ctx = { params: Promise<{ planId: string }> };

export const POST = handler<Ctx>(async (_request, { params }) => cancelTransfer((await currentUser()).id, (await params).planId));
