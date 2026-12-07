import { handler } from '@/server/http';
import { rejectProposal } from '@/server/services/proposals';
import { currentUser } from '@/server/session';

export const POST = handler<{ params: Promise<{ id: string }> }>(async (_request, { params }) => rejectProposal(await currentUser(), (await params).id));
