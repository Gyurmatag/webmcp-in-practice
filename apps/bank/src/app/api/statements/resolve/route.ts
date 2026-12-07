import { monthLabel } from '@/domain/dates';
import { StatementInput } from '@/domain/schemas';
import { handler, parseInput, readJson } from '@/server/http';
import { buildStatement, resolveStatement, statementFile, statementUrl } from '@/server/services/statements';
import { currentUser } from '@/server/session';

export const POST = handler(async (request) => {
  const user = await currentUser();
  const { account, month } = await resolveStatement(user.id, parseInput(StatementInput, await readJson(request)));
  const s = await buildStatement(user.id, account.id, month);
  return {
    account: account.name,
    account_id: account.id,
    month,
    label: monthLabel(month),
    file: statementFile(account, month),
    url: statementUrl(account.id, month),
    transactions: s.rows.length,
  };
});
