import 'server-only';
import type { SQLInputValue } from 'node:sqlite';
import { toCategory } from '@/domain/categories';
import { fromMinor } from '@/domain/money';
import { parsePeriod } from '@/domain/period';
import type { SearchTransactionsInput } from '@/domain/schemas';
import { getDb } from '../db';

export const PAGE_SIZE = 10;

export interface TransactionRow {
  id: string;
  account_id: string;
  account_name: string;
  card_id: string | null;
  card_last4: string | null;
  booked_on: string;
  description: string;
  amount_minor: number;
  currency: string;
  category: string;
  kind: string;
  reference: string | null;
}

const STOPWORDS = new Set(['my', 'the', 'a', 'an', 'to', 'from', 'for', 'at', 'in', 'on', 'of', 'all', 'payment', 'payments', 'transactions', 'spending']);

/** Build the WHERE clause shared by search and the transactions screen. */
export function transactionFilter(userId: string, input: SearchTransactionsInput) {
  const period = parsePeriod(input.period, undefined, 'all');
  const where: string[] = ['a.user_id = ?', 't.booked_on BETWEEN ? AND ?'];
  const params: SQLInputValue[] = [userId, period.from, period.to];

  const query = (input.query ?? '').trim().toLowerCase();
  const asCategory = toCategory(query);
  if (asCategory) {
    where.push('(t.category = ? OR lower(t.description) LIKE ?)');
    params.push(asCategory, `%${query.replace(/s$/, '')}%`);
  } else if (query) {
    for (const token of query.split(/\s+/).filter((w) => !STOPWORDS.has(w))) {
      const cat = toCategory(token);
      const like = `%${token.replace(/(?<=\w{3})s$/, '')}%`;
      where.push('(lower(t.description) LIKE ? OR lower(COALESCE(t.reference, \'\')) LIKE ? OR t.category = ?)');
      params.push(like, like, cat ?? token);
    }
  }

  if (input.type === 'card_payment') where.push("t.kind = 'card_payment'");
  if (input.type === 'transfer') where.push("t.kind IN ('transfer_out', 'transfer_in', 'direct_debit')");
  if (input.type === 'income') where.push("t.kind IN ('income', 'transfer_in')");

  return { period, sql: where.join(' AND '), params };
}

export async function queryTransactions(userId: string, input: SearchTransactionsInput, pageSize = PAGE_SIZE) {
  const { period, sql, params } = transactionFilter(userId, input);
  const db = getDb();
  const base = `FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN cards c ON c.id = t.card_id WHERE ${sql}`;
  const total = (await db.first<{ n: number }>(`SELECT COUNT(*) AS n ${base}`, ...params))!.n;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(input.page ?? 1, pages);
  const order = input.sort === 'largest' ? 'ABS(t.amount_minor) DESC, t.booked_on DESC' : 't.booked_on DESC, t.seq DESC';
  const rows = await db.all<TransactionRow>(
    `SELECT t.id, t.account_id, a.name AS account_name, t.card_id, c.last4 AS card_last4, t.booked_on, t.description,
            t.amount_minor, t.currency, t.category, t.kind, t.reference
       ${base} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params,
    pageSize,
    (page - 1) * pageSize,
  );
  return { period, total, page, pages, rows };
}

/**
 * The search behind the transactions screen and the search_transactions tool.
 * Small output on purpose: 10 rows a page, compact fields. Descriptions are merchant text
 * (third-party content), so the tool is marked untrustedContentHint.
 */
export async function searchTransactions(userId: string, input: SearchTransactionsInput) {
  const { period, total, page, pages, rows } = await queryTransactions(userId, input);
  return {
    period: period.label,
    total,
    page,
    pages,
    rows: rows.map((t) => ({
      date: t.booked_on,
      description: t.description,
      amount: fromMinor(t.amount_minor),
      currency: t.currency,
      category: t.category,
      ...(t.card_last4 ? { card: t.card_last4 } : {}),
      ...(t.reference ? { reference: t.reference } : {}),
      ...(t.account_id !== 'acc_main' ? { account: t.account_name } : {}),
    })),
  };
}
