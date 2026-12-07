/**
 * Input contracts shared by the UI, the WebMCP tools and the API routes.
 * Loose on the way in (raw strings are fine), strict in code (the server re-validates every call).
 */
import { z } from 'zod';
import { DOCUMENT_TYPES, EMPLOYMENT_TYPES, MAX_TERM, MIN_TERM, PRODUCT_IDS, PURPOSES, parseLoanAmount, parseTermMonths } from './loans';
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

// ---------- Loans (/loans/apply) ----------

const loanAmount = z
  .union([z.number(), z.string()])
  .transform((value, ctx) => {
    const n = parseLoanAmount(value);
    if (Number.isNaN(n)) {
      ctx.issues.push({ code: 'custom', input: value, message: `must be an amount in HUF such as 3000000, got ${JSON.stringify(value)}` });
      return z.NEVER;
    }
    return n;
  })
  .pipe(z.number().gt(0, { error: (issue) => `must be greater than 0, got ${issue.input}. Give the loan amount in HUF, e.g. 3000000` }));

const termMonths = z
  .union([z.number(), z.string()])
  .transform((value, ctx) => {
    const n = parseTermMonths(value);
    if (Number.isNaN(n)) {
      ctx.issues.push({ code: 'custom', input: value, message: `must be a number of months such as 48, got ${JSON.stringify(value)}` });
      return z.NEVER;
    }
    return n;
  })
  .pipe(
    z
      .number()
      .int({ error: 'must be a whole number of months' })
      .min(MIN_TERM, { error: (issue) => `must be ${MIN_TERM} to ${MAX_TERM} months (4 years = 48), got ${issue.input}` })
      .max(MAX_TERM, { error: (issue) => `must be ${MIN_TERM} to ${MAX_TERM} months (4 years = 48), got ${issue.input}` }),
  );

const money = (what: string) =>
  z
    .union([z.number(), z.string()])
    .transform((value, ctx) => {
      const n = parseLoanAmount(value);
      if (Number.isNaN(n)) {
        ctx.issues.push({ code: 'custom', input: value, message: `must be ${what} in HUF such as 650000, got ${JSON.stringify(value)}` });
        return z.NEVER;
      }
      return n;
    })
    .pipe(z.number().min(0, { error: 'must be 0 or more' }).max(100_000_000, { error: 'is too large' }));

const product = z.enum(PRODUCT_IDS, { error: (issue) => `must be "car" (car loan) or "personal" (personal loan)${issue.input === undefined ? '' : `, got ${JSON.stringify(issue.input)}`}` });

export const QuoteInput = z.object({
  amount: loanAmount.describe('Loan amount in HUF, e.g. 3000000'),
  term_months: termMonths.describe(`Term in months, ${MIN_TERM}–${MAX_TERM} (4 years = 48)`),
  product: product.describe('"car" for a car loan, "personal" for anything else'),
});
export type QuoteInput = z.output<typeof QuoteInput>;

export const CompareInput = QuoteInput.pick({ amount: true, term_months: true });
export type CompareInput = z.output<typeof CompareInput>;

export const EligibilityInput = z.object({
  amount: loanAmount.optional().describe('Loan amount in HUF. Default: the amount in the application'),
  term_months: termMonths.optional().describe('Term in months. Default: the term in the application'),
  product: product.optional().describe('"car" or "personal". Default: the product in the application'),
});
export type EligibilityInput = z.output<typeof EligibilityInput>;

export const EmptyInput = z.object({});

export const LoanDetailsInput = z.object({
  amount: loanAmount,
  term_months: termMonths,
  purpose: z.enum(PURPOSES, { error: 'must be "car" or "other"' }),
});
export type LoanDetailsInput = z.output<typeof LoanDetailsInput>;

const text = (field: string, min: number, max: number, example: string) =>
  z
    .string({ error: `is required, e.g. ${example}` })
    .trim()
    .min(min, { error: `is required, e.g. ${example}` })
    .max(max, { error: `must be at most ${max} characters` })
    .describe(field);

export const PersonalDetailsInput = z.object({
  full_name: text('Full name', 2, 80, '"Demo customer"'),
  date_of_birth: z.iso.date({ error: 'must be a date like 1988-04-12' }),
  address: text('Home address', 5, 120, '"Example utca 12, 1111 Budapest"'),
  phone: z
    .string({ error: 'is required, e.g. "+36 30 000 0000"' })
    .trim()
    .regex(/^\+?[\d ()-]{7,20}$/, { error: 'must be a phone number like "+36 30 000 0000"' }),
  email: z.email({ error: 'must be an email address like "name@example.com"' }),
});
export type PersonalDetailsInput = z.output<typeof PersonalDetailsInput>;

export const IncomeDetailsInput = z.object({
  employer: text('Employer', 2, 80, '"Employer 1207"'),
  employment_type: z.enum(EMPLOYMENT_TYPES, { error: `must be one of ${EMPLOYMENT_TYPES.join(', ')}` }),
  net_monthly_income: money('the net monthly income'),
  monthly_obligations: money('the monthly repayments of existing loans and cards (0 if none)'),
});
export type IncomeDetailsInput = z.output<typeof IncomeDetailsInput>;

export const DocumentUploadInput = z.object({
  doc_type: z.enum(DOCUMENT_TYPES, { error: `must be one of ${DOCUMENT_TYPES.join(', ')}` }),
  file_name: z.string().trim().min(1, { error: 'is required' }).max(120),
  size: z.number().int().min(1, { error: 'the file is empty' }).max(10_000_000, { error: 'must be at most 10 MB' }),
});
export type DocumentUploadInput = z.output<typeof DocumentUploadInput>;

export const StepInput = z.object({ step: z.number().int().min(1).max(5) });
export const SignInput = z.object({ code: z.string().trim().regex(/^\d{6}$/, { error: 'must be the 6-digit code from your phone' }) });
