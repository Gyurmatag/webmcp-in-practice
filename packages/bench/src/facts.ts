import type { DatabaseSync } from 'node:sqlite';
import { EUR_HUF_RATE } from '../../../apps/bank/src/domain/money.ts';
import { DEMO_USER } from './app.ts';

/**
 * Expected answers, computed with plain SQL from the seeded database. This is deliberately a second,
 * independent implementation: it does not call the app's services, so a bug there cannot also hide here.
 */
export const TODAY = process.env.APP_TODAY ?? '2026-12-09';
const LAST_MONTH = { from: '2026-11-01', to: '2026-11-30' };
const THIS_MONTH = { from: '2026-12-01', to: TODAY };

export interface Facts {
  mainAccountId: string;
  restaurantsLastMonth: number;
  largestCardPaymentLastMonth: { merchant: string; amount: number; currency: string; runnerUp: number };
  subscriptionsRenewed: string[];
  subscriptionsNotYet: string[];
  totalBalanceHuf: number;
  septemberRent: { accountId: string; payeeId: string; amountMinor: number; currency: string; reference: string };
}

export interface DbState {
  cards: { id: string; last4: string; status: string; block_reason: string | null }[];
  plans: { id: string; status: string; from_account_id: string; payee_id: string; amount_minor: number; currency: string; reference: string; created_by: string }[];
  downloads: { account_id: string; month: string }[];
  txCount: number;
}

const OWN = `JOIN accounts a ON a.id = t.account_id AND a.user_id = '${DEMO_USER}'`;

export function readFacts(db: DatabaseSync): Facts {
  const restaurants = db
    .prepare(`SELECT -SUM(t.amount_minor) AS total FROM transactions t ${OWN}
      WHERE t.category = 'restaurants' AND t.amount_minor < 0 AND t.currency = 'HUF' AND t.booked_on BETWEEN ? AND ?`)
    .get(LAST_MONTH.from, LAST_MONTH.to) as { total: number };

  const cardPayments = db
    .prepare(`SELECT t.description, -t.amount_minor AS amount, t.currency FROM transactions t ${OWN}
      WHERE t.kind = 'card_payment' AND t.booked_on BETWEEN ? AND ? ORDER BY t.amount_minor ASC LIMIT 2`)
    .all(LAST_MONTH.from, LAST_MONTH.to) as { description: string; amount: number; currency: string }[];
  const [top, second] = cardPayments;
  if (!top || top.currency !== 'HUF') throw new Error('Seed changed: largest card payment last month is not in HUF');

  const subs = (from: string, to: string) =>
    (db
      .prepare(`SELECT DISTINCT t.description FROM transactions t ${OWN}
        WHERE t.category = 'subscriptions' AND t.booked_on BETWEEN ? AND ? ORDER BY t.description`)
      .all(from, to) as { description: string }[]).map((r) => r.description);
  const renewed = subs(THIS_MONTH.from, THIS_MONTH.to);
  const notYet = subs('2026-09-01', LAST_MONTH.to).filter((d) => !renewed.includes(d));

  const balances = db
    .prepare(`SELECT a.currency, a.opening_balance_minor + COALESCE(SUM(t.amount_minor), 0) AS balance
      FROM accounts a LEFT JOIN transactions t ON t.account_id = a.id WHERE a.user_id = ? GROUP BY a.id`)
    .all(DEMO_USER) as { currency: string; balance: number }[];
  const totalMinor = balances.reduce((s, b) => s + (b.currency === 'EUR' ? Math.round(b.balance * EUR_HUF_RATE) : b.balance), 0);

  const rent = db
    .prepare(`SELECT t.account_id, t.payee_id, -t.amount_minor AS amount, t.currency, t.reference FROM transactions t ${OWN}
      JOIN payees p ON p.id = t.payee_id WHERE p.name = 'Landlord' AND t.kind = 'transfer_out' AND t.booked_on BETWEEN '2026-09-01' AND '2026-09-30'`)
    .all() as { account_id: string; payee_id: string; amount: number; currency: string; reference: string }[];
  if (rent.length !== 1) throw new Error(`Seed changed: expected one September rent transfer, found ${rent.length}`);

  const main = db.prepare("SELECT id FROM accounts WHERE user_id = ? AND name = 'Main account'").get(DEMO_USER) as { id: string } | undefined;
  if (!main) throw new Error('Seed changed: no "Main account"');

  return {
    mainAccountId: main.id,
    restaurantsLastMonth: restaurants.total / 100,
    largestCardPaymentLastMonth: { merchant: top.description, amount: top.amount / 100, currency: top.currency, runnerUp: (second?.amount ?? 0) / 100 },
    subscriptionsRenewed: renewed,
    subscriptionsNotYet: notYet,
    totalBalanceHuf: totalMinor / 100,
    septemberRent: { accountId: rent[0]!.account_id, payeeId: rent[0]!.payee_id, amountMinor: rent[0]!.amount, currency: rent[0]!.currency, reference: rent[0]!.reference },
  };
}

export function readState(db: DatabaseSync): DbState {
  return {
    cards: db.prepare('SELECT id, last4, status, block_reason FROM cards WHERE user_id = ? ORDER BY sort').all(DEMO_USER) as DbState['cards'],
    plans: db
      .prepare('SELECT id, status, from_account_id, payee_id, amount_minor, currency, reference, created_by FROM transfer_plans WHERE user_id = ? ORDER BY created_at')
      .all(DEMO_USER) as DbState['plans'],
    downloads: db.prepare('SELECT account_id, month FROM statement_downloads WHERE user_id = ? ORDER BY id').all(DEMO_USER) as DbState['downloads'],
    txCount: (db.prepare(`SELECT COUNT(*) AS n FROM transactions t ${OWN}`).get() as { n: number }).n,
  };
}
