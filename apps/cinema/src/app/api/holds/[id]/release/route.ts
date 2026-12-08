import { handler, readJson } from '@/server/http';
import { releaseHold } from '@/server/services/holds';
import { currentUser } from '@/server/session';

export const POST = handler<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  await readJson(request); // no fields, but JSON like every other POST: a cross-site form is refused
  return releaseHold(await currentUser(), decodeURIComponent((await params).id));
});
