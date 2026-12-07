/**
 * Input contracts shared by the UI, the WebMCP tools and the API routes.
 * Loose on the way in (raw strings are fine), strict in code (the server re-validates every call).
 */
import { z } from 'zod';
import { CURRENCIES, parseAmount } from './money';

const amount = z
  .union([z.number(), z.string()])
  .transform((value, ctx) => {
    const n = parseAmount(value);
    if (Number.isNaN(n)) {
      ctx.issues.push({ code: 'custom', input: value, message: `must be a number such as 25000, got ${JSON.stringify(value)}` });
      return z.NEVER;
    }
    return n;
  })
  .pipe(
    z
      .number()
      .gt(0, { error: (issue) => `must be greater than 0, got ${issue.input}` })
      .max(5_000_000, { error: 'is above the 5,000,000 per-transfer limit of this demo' }),
  );

export const TRANSACTION_TYPES = ['card_payment', 'transfer', 'income', 'any'] as const;

export const SearchTransactionsInput = z.object({
  query: z.string().max(100).optional().describe('Merchant, category or free text, e.g. "restaurants" or "landlord". Empty for all'),
  period: z.string().max(60).optional().describe('Any natural range, e.g. "last month", "September", "2026-10-01..2026-10-31". Default: all'),
  type: z.enum(TRANSACTION_TYPES).optional().describe('Filter by kind of transaction. Default: any'),
  sort: z.enum(['newest', 'largest']).optional().describe('"largest" sorts by absolute amount. Default: newest'),
  page: z.number().int().min(1).max(50).optional().describe('Page number, 10 rows per page'),
});
export type SearchTransactionsInput = z.output<typeof SearchTransactionsInput>;

export const SpendingSummaryInput = z.object({
  period: z.string().max(60).optional().describe('Any natural range, e.g. "November", "last month", "last 3 months". Default: this month'),
  group_by: z.enum(['category', 'month']).optional().describe('Default: category'),
  category: z.string().max(40).optional().describe('Only this category, e.g. "restaurants"'),
});
export type SpendingSummaryInput = z.output<typeof SpendingSummaryInput>;

export const DraftTransferInput = z.object({
  to: z
    .string({ error: 'is required: a saved payee name or id, e.g. "Landlord" (see list_payees)' })
    .min(1, { error: 'is required: a saved payee name or id, e.g. "Landlord" (see list_payees)' })
    .max(80)
    .describe('Saved payee name or id, e.g. "Landlord"'),
  amount: amount.describe('Amount in the account currency, e.g. 25000'),
  currency: z.enum(CURRENCIES).optional().describe('Must match the source account. Default: its currency'),
  reference: z.string().max(140, { error: 'must be at most 140 characters' }).optional().describe('Payment reference shown to the payee, e.g. "Rent December 2026"'),
  from: z.string().max(60).optional().describe('Source account name or id. Default: Main account'),
});
export type DraftTransferInput = z.output<typeof DraftTransferInput>;

export const TransferStatusInput = z.object({
  plan_id: z.string({ error: 'is required: the plan_id returned by draft_transfer' }).min(1).max(40).describe('The plan_id returned by draft_transfer'),
});

export const ConfirmTransferInput = z.object({
  code: z.string().regex(/^\d{6}$/, { error: 'must be the 6-digit code' }),
});

export const CardInput = z.object({
  card: z
    .string({ error: 'is required: the last 4 digits, "debit card" or "credit card"' })
    .min(1)
    .max(60)
    .describe('Last 4 digits ("4821"), "debit card", "credit card" or a card id'),
});

export const BlockCardInput = z.object({
  card_id: z.string({ error: 'is required: choose the card to block' }).min(1, { error: 'is required: choose the card to block' }),
  reason: z.enum(['lost', 'stolen'], { error: 'must be "lost" or "stolen"' }),
});

export const StatementInput = z.object({
  month: z.string({ error: 'is required, e.g. "October" or "2026-10"' }).min(1).max(40).describe('Statement month, e.g. "October", "2026-10" or "last month"'),
  account: z.string().max(60).optional().describe('Account name or id. Default: Main account'),
});
