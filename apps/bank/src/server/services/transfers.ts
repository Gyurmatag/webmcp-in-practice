import 'server-only';
import { APP_TODAY } from '@/domain/dates';
import { formatMinor, fromMinor, maskIban, toMinor } from '@/domain/money';
import type { DraftTransferInput } from '@/domain/schemas';
import { getDb } from '../db';
import { conflict, invalid, notFound } from '../errors';
import { getAccount, resolveAccount } from './accounts';
import { listPayees, resolvePayee } from './payees';

export type PlanStatus = 'awaiting_confirmation' | 'completed' | 'cancelled';

interface PlanRow {
  id: string;
  user_id: string;
  from_account_id: string;
  payee_id: string;
  amount_minor: number;
  currency: string;
  reference: string;
  hash: string;
  status: PlanStatus;
  sca_code: string;
  created_by: string;
  created_at: string;
  decided_at: string | null;
  transaction_id: string | null;
}

/** The exact values the user signs. Any change gives a different hash, so a new plan. */
export async function planHash(values: { from: string; to: string; iban: string; amount_minor: number; currency: string; reference: string }) {
  const canonical = JSON.stringify([values.from, values.to, values.iban.replace(/\s/g, ''), values.amount_minor, values.currency, values.reference]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomId(prefix: string, length = 10): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return prefix + [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

function scaCode(): string {
  return String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0');
}

async function view(userId: string, plan: PlanRow) {
  const account = await getAccount(userId, plan.from_account_id);
  const payee = (await listPayees(userId)).find((p) => p.id === plan.payee_id);
  return {
    plan_id: plan.id,
    status: plan.status,
    from: account?.name ?? plan.from_account_id,
    to: payee?.name ?? plan.payee_id,
    to_iban: payee ? maskIban(payee.iban) : undefined,
    amount: fromMinor(plan.amount_minor),
    currency: plan.currency,
    reference: plan.reference,
    hash: plan.hash.slice(0, 16),
    created_by: plan.created_by,
    created_at: plan.created_at,
    ...(plan.decided_at ? { decided_at: plan.decided_at } : {}),
    review_url: `/transfers/${plan.id}`,
  };
}
export type PlanView = Awaited<ReturnType<typeof view>>;

/**
 * Agents draft, humans sign: this never moves money. It stores a plan bound to a hash of the
 * exact values. Only confirmTransfer (UI + SCA code) executes it.
 */
export async function draftTransfer(userId: string, input: DraftTransferInput, createdBy: 'agent' | 'ui'): Promise<PlanView> {
  const from = await resolveAccount(userId, input.from);
  const payee = await resolvePayee(userId, input.to);
  if (payee.internal_account_id === from.id) throw invalid(`to "${payee.name}" is the same account as from. Choose a different payee.`);
  const currency = input.currency ?? from.currency;
  if (currency !== from.currency)
    throw invalid(`currency ${currency} does not match ${from.name}, which holds ${from.currency}. Use ${from.currency} or another source account.`);
  const amountMinor = toMinor(input.amount);
  if (currency === 'HUF' && amountMinor % 100 !== 0) throw invalid(`amount must be whole forints for HUF, got ${input.amount}`);
  if (amountMinor > from.balance_minor)
    throw invalid(`amount ${formatMinor(amountMinor, currency)} is more than the available balance of ${from.name} (${formatMinor(from.balance_minor, currency)}).`);
  const reference = (input.reference ?? payee.default_reference ?? '').trim();

  const hash = await planHash({ from: from.id, to: payee.id, iban: payee.iban, amount_minor: amountMinor, currency, reference });
  const db = getDb();
  const existing = await db.first<PlanRow>(
    "SELECT * FROM transfer_plans WHERE user_id = ? AND hash = ? AND status = 'awaiting_confirmation'",
    userId,
    hash,
  );
  if (existing) return view(userId, existing);

  const plan: PlanRow = {
    id: randomId('tp_'),
    user_id: userId,
    from_account_id: from.id,
    payee_id: payee.id,
    amount_minor: amountMinor,
    currency,
    reference,
    hash,
    status: 'awaiting_confirmation',
    sca_code: scaCode(),
    created_by: createdBy,
    created_at: new Date().toISOString(),
    decided_at: null,
    transaction_id: null,
  };
  await db.run(
    `INSERT INTO transfer_plans (id, user_id, from_account_id, payee_id, amount_minor, currency, reference, hash, status, sca_code, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    plan.id, plan.user_id, plan.from_account_id, plan.payee_id, plan.amount_minor, plan.currency, plan.reference,
    plan.hash, plan.status, plan.sca_code, plan.created_by, plan.created_at,
  );
  return view(userId, plan);
}

async function loadPlan(userId: string, planId: string): Promise<PlanRow> {
  const plan = await getDb().first<PlanRow>('SELECT * FROM transfer_plans WHERE id = ? AND user_id = ?', planId.trim(), userId);
  if (!plan) throw notFound(`No transfer plan "${planId}". Use the plan_id that draft_transfer returned.`);
  return plan;
}

export async function getTransfer(userId: string, planId: string): Promise<PlanView> {
  return view(userId, await loadPlan(userId, planId));
}

/** Demo-only: the mock phone shows the code. A real bank sends it out of band. */
export async function getScaCode(userId: string, planId: string): Promise<string> {
  return (await loadPlan(userId, planId)).sca_code;
}

/** The human signature: the exact plan values, checked against the hash, plus the SCA code. */
export async function confirmTransfer(userId: string, planId: string, code: string): Promise<PlanView> {
  const plan = await loadPlan(userId, planId);
  if (plan.status !== 'awaiting_confirmation') throw conflict(`Transfer ${plan.id} is already ${plan.status.replace('_', ' ')}.`);
  const payee = (await listPayees(userId)).find((p) => p.id === plan.payee_id);
  const from = await getAccount(userId, plan.from_account_id);
  if (!payee || !from) throw conflict('The payee or account of this plan no longer exists. Prepare a new transfer.');
  const expected = await planHash({ from: from.id, to: payee.id, iban: payee.iban, amount_minor: plan.amount_minor, currency: plan.currency, reference: plan.reference });
  if (expected !== plan.hash) throw conflict('The transfer details changed after review. Prepare a new transfer.');
  if (code !== plan.sca_code) throw invalid('The code does not match. Check the 6-digit code on your phone.');
  if (plan.amount_minor > from.balance_minor) throw conflict(`Insufficient funds in ${from.name}.`);

  const db = getDb();
  const n = (await db.first<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM transactions'))!.n;
  const txId = `tx_${String(n + 1).padStart(4, '0')}`;
  const decidedAt = new Date().toISOString();
  const statements: [string, ...(string | number | null)[]][] = [
    [
      `INSERT INTO transactions VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'transfer_out', ?, ?, ?, ?)`,
      txId, from.id, APP_TODAY, payee.name, -plan.amount_minor, plan.currency, payee.category, payee.id, plan.reference, plan.id, n + 1,
    ],
    [
      "UPDATE transfer_plans SET status = 'completed', decided_at = ?, transaction_id = ? WHERE id = ? AND status = 'awaiting_confirmation'",
      decidedAt, txId, plan.id,
    ],
  ];
  if (payee.internal_account_id) {
    statements.push([
      `INSERT INTO transactions VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'transfer_in', NULL, ?, ?, ?)`,
      `tx_${String(n + 2).padStart(4, '0')}`, payee.internal_account_id, APP_TODAY, `From ${from.name}`, plan.amount_minor, plan.currency,
      payee.category, plan.reference, plan.id, n + 2,
    ]);
  }
  await db.batch(statements);
  return getTransfer(userId, plan.id);
}

export async function cancelTransfer(userId: string, planId: string): Promise<PlanView> {
  const plan = await loadPlan(userId, planId);
  if (plan.status !== 'awaiting_confirmation') throw conflict(`Transfer ${plan.id} is already ${plan.status.replace('_', ' ')}.`);
  await getDb().run(
    "UPDATE transfer_plans SET status = 'cancelled', decided_at = ? WHERE id = ? AND status = 'awaiting_confirmation'",
    new Date().toISOString(),
    plan.id,
  );
  return getTransfer(userId, plan.id);
}

export async function recentPlans(userId: string, limit = 5): Promise<PlanView[]> {
  const rows = await getDb().all<PlanRow>('SELECT * FROM transfer_plans WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, limit);
  return Promise.all(rows.map((r) => view(userId, r)));
}
