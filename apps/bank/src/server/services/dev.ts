import 'server-only';
import { getDb, localDb, resetDatabase } from '../db';
import { onWorkers } from '@webmcp-in-practice/cloudflare-kit/next';
import { forbidden } from '../errors';
import { accountsSummary } from './accounts';
import { listCards } from './cards';
import { loanState } from './loans';

/** Test and benchmark hooks. Off unless BANK_DEV_ENDPOINTS=1; never enable in production. */
export function assertDevEndpoints() {
  // Never on the public deploy, whatever its variables say
  if (onWorkers() || process.env.BANK_DEV_ENDPOINTS !== '1') throw forbidden();
}

export function resetDemoData() {
  resetDatabase(localDb().raw);
}

/** A DB probe: what changed, without trusting the agent's word. */
export async function demoState(userId: string) {
  const db = getDb();
  const [summary, cards, plans, transactions, downloads, audit, loanApplications] = await Promise.all([
    accountsSummary(userId),
    listCards(userId),
    db.all(
      'SELECT id, status, from_account_id, payee_id, amount_minor, currency, reference, hash, created_by, transaction_id FROM transfer_plans WHERE user_id = ? ORDER BY created_at',
      userId,
    ),
    db.first<{ n: number }>('SELECT COUNT(*) AS n FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE a.user_id = ?', userId),
    db.all('SELECT account_id, month, at FROM statement_downloads WHERE user_id = ? ORDER BY id', userId),
    db.all('SELECT tool, ok, ms, message, at FROM tool_audit WHERE user_id = ? ORDER BY id', userId),
    loanState(userId),
  ]);
  return {
    accounts: summary.accounts,
    total_in_huf: summary.total_in_huf,
    cards: cards.map((c) => ({ id: c.id, last4: c.last4, status: c.status, block_reason: c.block_reason })),
    plans,
    transaction_count: transactions!.n,
    statement_downloads: downloads,
    tool_audit: audit,
    loan_applications: loanApplications,
  };
}
