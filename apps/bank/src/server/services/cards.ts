import 'server-only';
import { getDb } from '../db';
import { conflict, invalid } from '../errors';

export interface CardRow {
  id: string;
  account_id: string;
  kind: 'debit' | 'credit';
  name: string;
  last4: string;
  expires: string;
  status: 'active' | 'frozen' | 'blocked';
  block_reason: string | null;
  status_changed_at: string | null;
}

export async function listCards(userId: string): Promise<CardRow[]> {
  return getDb().all<CardRow>(
    'SELECT id, account_id, kind, name, last4, expires, status, block_reason, status_changed_at FROM cards WHERE user_id = ? ORDER BY sort',
    userId,
  );
}

export const cardLabel = (c: Pick<CardRow, 'name' | 'last4'>) => `${c.name} •• ${c.last4}`;

/** "4821", "debit card ending 4821", "credit card", "card_debit". */
export async function resolveCard(userId: string, raw: string): Promise<CardRow> {
  const cards = await listCards(userId);
  const q = raw.trim().toLowerCase();
  const digits = /(\d{4})\b/.exec(q)?.[1];
  const byDigits = digits ? cards.filter((c) => c.last4 === digits) : [];
  const byKind = /debit/.test(q) ? cards.filter((c) => c.kind === 'debit') : /credit/.test(q) ? cards.filter((c) => c.kind === 'credit') : [];
  const candidates = cards.filter((c) => c.id === q).concat(byDigits.length ? byDigits : byKind);
  const list = cards.map((c) => `${c.name.toLowerCase()} ending ${c.last4}`).join(', ');
  if (candidates.length === 0) throw invalid(`card "${raw}" matches none of your cards: ${list}.`);
  if (new Set(candidates.map((c) => c.id)).size > 1) throw invalid(`card "${raw}" is ambiguous. Use the last 4 digits: ${list}.`);
  return candidates[0]!;
}

export function cardView(c: CardRow) {
  return { id: c.id, card: cardLabel(c), kind: c.kind, status: c.status, ...(c.block_reason ? { block_reason: c.block_reason } : {}) };
}

async function setStatus(card: CardRow, status: CardRow['status'], reason: string | null = null) {
  await getDb().run(
    'UPDATE cards SET status = ?, block_reason = ?, status_changed_at = ? WHERE id = ?',
    status,
    reason,
    new Date().toISOString(),
    card.id,
  );
}

export async function freezeCard(userId: string, raw: string) {
  const card = await resolveCard(userId, raw);
  if (card.status === 'blocked') throw conflict(`${cardLabel(card)} is blocked permanently and cannot be frozen.`);
  if (card.status === 'frozen') return { ...cardView(card), changed: false, note: 'Already frozen. Nothing changed.' };
  await setStatus(card, 'frozen');
  return { ...cardView({ ...card, status: 'frozen' }), changed: true, note: 'Payments are declined until unfrozen. Reversible with unfreeze_card.' };
}

export async function unfreezeCard(userId: string, raw: string) {
  const card = await resolveCard(userId, raw);
  if (card.status === 'blocked') throw conflict(`${cardLabel(card)} is blocked permanently. A replacement card is on its way.`);
  if (card.status === 'active') return { ...cardView(card), changed: false, note: 'Already active. Nothing changed.' };
  await setStatus(card, 'active');
  return { ...cardView({ ...card, status: 'active' }), changed: true, note: 'The card works again.' };
}

/** Permanent. Only reachable from the report_lost_card form, which the user submits. */
export async function blockCard(userId: string, cardId: string, reason: 'lost' | 'stolen') {
  const card = (await listCards(userId)).find((c) => c.id === cardId);
  if (!card) throw invalid(`card_id "${cardId}" is not one of your cards.`);
  if (card.status === 'blocked') throw conflict(`${cardLabel(card)} is already blocked.`);
  await setStatus(card, 'blocked', reason);
  return { ...cardView({ ...card, status: 'blocked', block_reason: reason }), note: 'Blocked permanently. A replacement card will be sent.' };
}
