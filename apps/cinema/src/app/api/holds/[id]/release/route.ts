import { handler } from '@/server/http';
import { releaseHold } from '@/server/services/holds';
import { currentUser } from '@/server/session';

export const POST = handler<{ params: Promise<{ id: string }> }>(async (_request, { params }) => releaseHold(await currentUser(), decodeURIComponent((await params).id)));
