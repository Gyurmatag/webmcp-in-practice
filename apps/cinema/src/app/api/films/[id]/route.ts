import { handler } from '@/server/http';
import { film } from '@/server/services/catalog';
import { currentUser } from '@/server/session';

export const dynamic = 'force-dynamic';
export const GET = handler<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  await currentUser();
  return film(decodeURIComponent((await params).id));
});
