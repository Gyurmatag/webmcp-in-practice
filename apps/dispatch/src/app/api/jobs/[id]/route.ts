import { handler } from '@/server/http';
import { getJob } from '@/server/services/jobs';
import { currentUser } from '@/server/session';

export const GET = handler<{ params: Promise<{ id: string }> }>(async (_request, { params }) => getJob(await currentUser(), decodeURIComponent((await params).id)));
