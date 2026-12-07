import 'server-only';
import { APP_TODAY } from '@/domain/dates';
import { EUR_HUF_RATE, fromMinor, maskIban } from '@/domain/money';
import { getDb } from '../db';
import { invalid } from '../errors';

export interface AccountRow {
  id: string;
  name: string;
  kind: string;
  currency: 'HUF' | 'EUR';
  iban: string;
  balance_minor: number;
  opened_on: string;
}

export async function listAccounts(userId: string): Promise<AccountRow[]> {
  return getDb().all<AccountRow>(
    `SELECT a.id, a.name, a.kind, a.currency, a.iban, a.opened_on,
            a.opening_balance_minor + COALESCE((SELECT SUM(t.amount_minor) FROM transactions t WHERE t.account_id = a.id), 0) AS balance_minor
       FROM accounts a WHERE a.user_id = ? ORDER BY a.sort`,
    userId,
  );
}

export async function getAccount(userId: string, accountId: string): Promise<AccountRow | null> {
  return (await listAccounts(userId)).find((a) => a.id === accountId) ?? null;
}

/** "main", "Main account", "EUR", "savings", "2345" (IBAN end) or an id. Empty → the first account. */
export async function resolveAccount(userId: string, raw: string | undefined, field = 'from'): Promise<AccountRow> {
  const accounts = await listAccounts(userId);
  const q = (raw ?? '').trim().toLowerCase().replace(/^(my|the)\s+/, '');
  if (!q) return accounts[0]!;
  const match =
    accounts.find((a) => a.id === q) ??
    accounts.find((a) => a.name.toLowerCase() === q || a.name.toLowerCase() === `${q} account`) ??
    accounts.find((a) => a.iban.replace(/\s/g, '').endsWith(q.replace(/\s/g, '')) && q.length >= 4) ??
    accounts.find((a) => a.name.toLowerCase().includes(q.replace(/ account$/, ''))) ??
    accounts.find((a) => a.currency.toLowerCase() === q.replace(/ account$/, ''));
  if (!match) throw invalid(`${field} "${raw}" matches none of your accounts: ${accounts.map((a) => a.name).join(', ')}.`);
  return match;
}

export function accountView(a: AccountRow) {
  return { id: a.id, name: a.name, currency: a.currency, balance: fromMinor(a.balance_minor), iban: maskIban(a.iban) };
}

export async function accountsSummary(userId: string) {
  const accounts = await listAccounts(userId);
  const totalMinor = accounts.reduce((sum, a) => sum + (a.currency === 'EUR' ? Math.round(a.balance_minor * EUR_HUF_RATE) : a.balance_minor), 0);
  return {
    accounts: accounts.map(accountView),
    total_in_huf: fromMinor(totalMinor),
    eur_huf_rate: EUR_HUF_RATE,
    as_of: APP_TODAY,
  };
}
