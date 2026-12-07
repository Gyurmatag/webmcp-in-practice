import 'server-only';
import { maskIban } from '@/domain/money';
import { getDb } from '../db';
import { invalid } from '../errors';

export interface PayeeRow {
  id: string;
  name: string;
  iban: string;
  category: string;
  default_reference: string | null;
  internal_account_id: string | null;
}

export async function listPayees(userId: string): Promise<PayeeRow[]> {
  return getDb().all<PayeeRow>(
    'SELECT id, name, iban, category, default_reference, internal_account_id FROM payees WHERE user_id = ? ORDER BY sort',
    userId,
  );
}

export function payeeView(p: PayeeRow) {
  return { id: p.id, name: p.name, iban: maskIban(p.iban), default_reference: p.default_reference };
}

/** Saved payees only: an agent cannot invent a new IBAN to send money to. */
export async function resolvePayee(userId: string, raw: string): Promise<PayeeRow> {
  const payees = await listPayees(userId);
  const q = raw.trim().toLowerCase().replace(/^(my|the|to)\s+/, '').replace(/^(my|the)\s+/, '');
  const match =
    payees.find((p) => p.id === q) ??
    payees.find((p) => p.name.toLowerCase() === q) ??
    payees.find((p) => p.name.toLowerCase().includes(q) || q.includes(p.name.toLowerCase()));
  if (!match)
    throw invalid(
      `to "${raw}" is not a saved payee. Saved payees: ${payees.map((p) => p.name).join(', ')}. New payees can only be added by the user in the app.`,
    );
  return match;
}
