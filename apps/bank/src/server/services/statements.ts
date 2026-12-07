import 'server-only';
import { APP_TODAY, monthEnd, monthKey, monthLabel, parseMonthKey, toDate, todayParts } from '@/domain/dates';
import { formatMinor, maskIban } from '@/domain/money';
import { PeriodError, parseMonth } from '@/domain/period';
import { getDb } from '../db';
import { invalid } from '../errors';
import { renderPdf, type PdfLine } from '../pdf';
import { type AccountRow, listAccounts, resolveAccount } from './accounts';

/** Statements exist for every complete month since the account was opened. */
export function statementMonths(account: Pick<AccountRow, 'opened_on'>, today = APP_TODAY): string[] {
  const opened = toDate(account.opened_on);
  const t = todayParts(today);
  const months: string[] = [];
  for (let d = new Date(Date.UTC(opened.getUTCFullYear(), opened.getUTCMonth(), 1)); ; d.setUTCMonth(d.getUTCMonth() + 1)) {
    if (d.getUTCFullYear() > t.year || (d.getUTCFullYear() === t.year && d.getUTCMonth() >= t.month0)) break;
    months.push(monthKey(d.getUTCFullYear(), d.getUTCMonth()));
  }
  return months.reverse();
}

export async function listStatements(userId: string) {
  const accounts = await listAccounts(userId);
  return accounts.map((a) => ({ account: a, months: statementMonths(a) }));
}

export function statementUrl(accountId: string, month: string) {
  return `/api/statements/${accountId}/${month}`;
}

export function statementFile(account: Pick<AccountRow, 'name'>, month: string) {
  return `statement-${account.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${month}.pdf`;
}

/** Resolve raw input ("October", "main account") to one available statement. */
export async function resolveStatement(userId: string, input: { month: string; account?: string }) {
  const account = await resolveAccount(userId, input.account, 'account');
  let month: string;
  try {
    month = parseMonth(input.month);
  } catch (error) {
    if (error instanceof PeriodError) throw invalid(`month: ${error.message}`);
    throw error;
  }
  const available = statementMonths(account);
  if (!available.includes(month)) {
    const range = available.length ? `${monthLabel(available.at(-1)!)} to ${monthLabel(available[0]!)}` : 'none yet';
    throw invalid(`No statement for ${monthLabel(month)}: statements are issued after a month ends. Available for ${account.name}: ${range}.`);
  }
  return { account, month };
}

export async function buildStatement(userId: string, accountId: string, month: string) {
  const account = (await listAccounts(userId)).find((a) => a.id === accountId);
  if (!account || !statementMonths(account).includes(month)) throw invalid(`No statement ${month} for account ${accountId}.`);
  const { year, month0 } = parseMonthKey(month);
  const from = `${month}-01`;
  const to = monthEnd(year, month0);
  const db = getDb();
  const opening = (await db.first<{ v: number }>(
    `SELECT a.opening_balance_minor + COALESCE((SELECT SUM(amount_minor) FROM transactions WHERE account_id = a.id AND booked_on < ?), 0) AS v
       FROM accounts a WHERE a.id = ?`,
    from,
    accountId,
  ))!.v;
  const rows = await db.all<{ booked_on: string; description: string; amount_minor: number; reference: string | null }>(
    'SELECT booked_on, description, amount_minor, reference FROM transactions WHERE account_id = ? AND booked_on BETWEEN ? AND ? ORDER BY booked_on, seq',
    accountId,
    from,
    to,
  );
  const closing = opening + rows.reduce((s, r) => s + r.amount_minor, 0);
  return { account, month, from, to, opening, closing, rows };
}

export async function statementPdf(userId: string, accountId: string, month: string) {
  const s = await buildStatement(userId, accountId, month);
  const money = (m: number) => formatMinor(m, s.account.currency).replace('−', '-');
  const header: PdfLine[] = [
    { text: 'Online banking (demo)', bold: true, size: 16 },
    { text: `Account statement  ${monthLabel(month)}`, bold: true, size: 12, gap: 6 },
    { text: `${s.account.name}   ${maskIban(s.account.iban)}   ${s.account.currency}`, gap: 8 },
    { text: `Period ${s.from} to ${s.to}`, gap: 2 },
    { text: `Opening balance ${money(s.opening)}`, gap: 2 },
    { text: `Closing balance ${money(s.closing)}`, gap: 2 },
    { text: `${'Date'.padEnd(12)}${'Description'.padEnd(41)}${'Amount'.padStart(15)}${'Balance'.padStart(17)}`, monoBold: true, gap: 14 },
  ];
  let balance = s.opening;
  const body: PdfLine[] = s.rows.map((r) => {
    balance += r.amount_minor;
    const desc = (r.description + (r.reference ? ` (${r.reference})` : '')).slice(0, 40).padEnd(40);
    return { text: `${r.booked_on}  ${desc} ${money(r.amount_minor).padStart(15)} ${money(balance).padStart(16)}` };
  });
  const pages: PdfLine[][] = [];
  const perPage = 52;
  for (let i = 0; i < Math.max(body.length, 1); i += perPage) pages.push([...(i === 0 ? header : []), ...body.slice(i, i + perPage)]);
  pages.at(-1)!.push({ text: `${s.rows.length} transactions. Demo document, not a real bank statement.`, gap: 14 });
  return { bytes: renderPdf(pages), filename: statementFile(s.account, month), transactions: s.rows.length, statement: s };
}

export async function logStatementDownload(userId: string, accountId: string, month: string) {
  await getDb().run('INSERT INTO statement_downloads (user_id, account_id, month, at) VALUES (?, ?, ?, ?)', userId, accountId, month, new Date().toISOString());
}
