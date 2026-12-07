import { handler } from '@/server/http';
import { logStatementDownload, statementPdf } from '@/server/services/statements';
import { currentUser } from '@/server/session';

type Ctx = { params: Promise<{ accountId: string; month: string }> };

export const GET = handler<Ctx>(async (_request, { params }) => {
  const user = await currentUser();
  const { accountId, month } = await params;
  const pdf = await statementPdf(user.id, accountId, month);
  await logStatementDownload(user.id, accountId, month);
  return new Response(pdf.bytes, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${pdf.filename}"`,
      'cache-control': 'no-store',
    },
  });
});
