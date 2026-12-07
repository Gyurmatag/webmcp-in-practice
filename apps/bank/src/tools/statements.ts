import { defineTool } from '@webmcp-in-practice/webmcp-kit';
import { StatementInput } from '@/domain/schemas';
import { type StatementRef, statements } from '@/lib/api';

/** /statements: find a monthly statement and download its PDF in the page. */
export function statementTools(ui: { download(ref: StatementRef): void }) {
  const getStatement = defineTool({
    name: 'get_statement',
    description: 'Download the PDF account statement for one month. Use when the user asks for a statement or a document of their transactions for a month.',
    input: StatementInput,
    annotations: { readOnlyHint: true },
    async execute({ month, account }, { signal }) {
      const ref = await statements.resolve({ month, account }, { signal });
      ui.download(ref);
      return { file: ref.file, account: ref.account, month: ref.month, transactions: ref.transactions, download: 'started' };
    },
  });
  return [getStatement];
}
