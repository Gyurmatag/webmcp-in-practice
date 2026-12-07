import 'server-only';
import { CATEGORIES, toCategory } from '@/domain/categories';
import { fromMinor } from '@/domain/money';
import { parsePeriod } from '@/domain/period';
import type { SpendingSummaryInput } from '@/domain/schemas';
import { getDb } from '../db';
import { invalid } from '../errors';

/** Money out, excluding moves between the user's own accounts. */
const SPENDING = "t.amount_minor < 0 AND t.category NOT IN ('savings', 'transfers')";

export async function spendingSummary(userId: string, input: SpendingSummaryInput) {
  const period = parsePeriod(input.period, undefined, 'this month');
  const category = input.category ? toCategory(input.category) : undefined;
  if (input.category && !category)
    throw invalid(`category "${input.category}" is unknown. Categories: ${CATEGORIES.filter((c) => c !== 'income').join(', ')}.`);

  const where = `a.user_id = ? AND t.booked_on BETWEEN ? AND ? AND ${SPENDING}${category ? ' AND t.category = ?' : ''}`;
  const params = [userId, period.from, period.to, ...(category ? [category] : [])];
  const db = getDb();
  const groupBy = input.group_by ?? 'category';
  const key = groupBy === 'month' ? "substr(t.booked_on, 1, 7)" : 't.category';

  const groups = await db.all<{ key: string; currency: string; total: number; n: number }>(
    `SELECT ${key} AS key, t.currency, -SUM(t.amount_minor) AS total, COUNT(*) AS n
       FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE ${where} GROUP BY key, t.currency ORDER BY ${groupBy === 'month' ? 'key' : 'total DESC'}`,
    ...params,
  );
  const totals = await db.all<{ currency: string; total: number }>(
    `SELECT t.currency, -SUM(t.amount_minor) AS total FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE ${where} GROUP BY t.currency ORDER BY t.currency DESC`,
    ...params,
  );

  return {
    period: period.label,
    ...(category ? { category } : {}),
    total_spent: totals.map((t) => ({ amount: fromMinor(t.total), currency: t.currency })),
    [groupBy === 'month' ? 'by_month' : 'by_category']: groups.map((g) => ({
      [groupBy]: g.key,
      amount: fromMinor(g.total),
      currency: g.currency,
      count: g.n,
    })),
  };
}
