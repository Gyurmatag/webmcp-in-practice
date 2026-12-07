/**
 * Loan products and the arithmetic behind them: one implementation for the server (the API and every tool) and
 * the page's live calculator. Fictional products, fixed rates, deterministic rounding (whole forints).
 *
 * Car loan at 9.9 % nominal: 3,000,000 HUF over 48 months is 75,944 HUF a month (the slide 35 demo stays under
 * 80,000; from about 12.7 % nominal it would not).
 */
import { formatAmount } from './money';

export const PRODUCT_IDS = ['car', 'personal'] as const;
export type ProductId = (typeof PRODUCT_IDS)[number];

export interface Product {
  id: ProductId;
  name: string;
  /** Nominal annual interest rate, percent. Fixed for the whole term. */
  nominal_rate_pct: number;
  /** One-off disbursement fee, percent of the amount, deducted at payout. Counts in the APR. */
  fee_pct: number;
  min_amount: number;
  max_amount: number;
  /** What it is for, as the agent should explain it. */
  summary: string;
}

export const PRODUCTS: Record<ProductId, Product> = {
  car: {
    id: 'car',
    name: 'Car loan',
    nominal_rate_pct: 9.9,
    fee_pct: 1.5,
    min_amount: 1_000_000,
    max_amount: 20_000_000,
    summary: 'For buying a new or used car. Lower rate; needs the purchase contract or a dealer quote.',
  },
  personal: {
    id: 'personal',
    name: 'Personal loan',
    nominal_rate_pct: 13.9,
    fee_pct: 0,
    min_amount: 200_000,
    max_amount: 10_000_000,
    summary: 'For any purpose, no collateral and no purchase documents.',
  },
};

export const MIN_TERM = 12;
export const MAX_TERM = 84;
/** Repayments (existing + new) may take at most this share of net monthly income. */
export const DTI_LIMIT_PCT = 50;
export const MAX_AGE_AT_END = 70;

/** Step 1 asks for the purpose; the purpose picks the product. */
export const PURPOSES = ['car', 'other'] as const;
export type Purpose = (typeof PURPOSES)[number];
export const productForPurpose = (purpose: Purpose): ProductId => (purpose === 'car' ? 'car' : 'personal');

export const EMPLOYMENT_TYPES = ['permanent', 'fixed_term', 'self_employed'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_LABELS: Record<EmploymentType, string> = {
  permanent: 'Permanent employee',
  fixed_term: 'Fixed-term employee',
  self_employed: 'Self-employed',
};

export interface Quote {
  product: ProductId;
  product_name: string;
  amount: number;
  term_months: number;
  nominal_rate_pct: number;
  monthly_installment: number;
  fee: number;
  /** Annual percentage rate (THM): interest and the fee, as an effective yearly rate, one decimal. */
  apr_pct: number;
  /** All installments plus the fee. */
  total_repayable: number;
  /** What the loan costs on top of the amount: interest plus the fee. */
  total_cost: number;
}

/** Annuity installment, rounded to whole forints. */
export function monthlyInstallment(amount: number, termMonths: number, nominalRatePct: number): number {
  const r = nominalRatePct / 100 / 12;
  if (r === 0) return Math.round(amount / termMonths);
  return Math.round((amount * r) / (1 - (1 + r) ** -termMonths));
}

/** APR as the EU defines it: the yearly rate i with payout = Σ installment / (1 + i)^(k/12). */
export function aprPct(payout: number, installment: number, termMonths: number): number {
  const pv = (monthly: number) => {
    let sum = 0;
    for (let k = 1; k <= termMonths; k++) sum += installment / (1 + monthly) ** k;
    return sum;
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > payout) lo = mid;
    else hi = mid;
  }
  const yearly = (1 + (lo + hi) / 2) ** 12 - 1;
  return Math.round(yearly * 1000) / 10;
}

export function quote(product: ProductId, amount: number, termMonths: number): Quote {
  const p = PRODUCTS[product];
  const installment = monthlyInstallment(amount, termMonths, p.nominal_rate_pct);
  const fee = Math.round((amount * p.fee_pct) / 100);
  const totalRepayable = installment * termMonths + fee;
  return {
    product,
    product_name: p.name,
    amount,
    term_months: termMonths,
    nominal_rate_pct: p.nominal_rate_pct,
    monthly_installment: installment,
    fee,
    apr_pct: aprPct(amount - fee, installment, termMonths),
    total_repayable: totalRepayable,
    total_cost: totalRepayable - amount,
  };
}

/** Problems with an amount or term for a product, phrased so the agent (or the customer) can fix them. */
export function loanProblems(product: ProductId, amount: number, termMonths: number): string[] {
  const p = PRODUCTS[product];
  const problems: string[] = [];
  if (!(amount > 0)) problems.push(`amount must be greater than 0, got ${amount}. Give the loan amount in HUF, e.g. 3000000`);
  else if (amount < p.min_amount || amount > p.max_amount)
    problems.push(`amount: a ${p.name.toLowerCase()} is ${formatAmount(p.min_amount, 'HUF')} to ${formatAmount(p.max_amount, 'HUF')}, got ${formatAmount(amount, 'HUF')}`);
  if (!Number.isInteger(termMonths) || termMonths < MIN_TERM || termMonths > MAX_TERM)
    problems.push(`term_months must be a whole number of months from ${MIN_TERM} to ${MAX_TERM} (4 years = 48), got ${termMonths}`);
  return problems;
}

/** "3 million", "3m", "3 000 000 Ft", "3,000,000", "1.5m", 3000000. NaN if it is not an amount. */
export function parseLoanAmount(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return Number.NaN;
  const s = raw.trim().toLowerCase().replace(/huf|ft|forints?/g, '').trim();
  const m = /^(\d+(?:[.,]\d+)?)\s*(million|mio|m|thousand|k)$/.exec(s);
  if (m) return Math.round(Number(m[1]!.replace(',', '.')) * (m[2]!.startsWith('m') ? 1_000_000 : 1_000));
  const digits = s.replace(/[\s,._]/g, '');
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
}

/** 48, "48", "48 months", "4 years", "4y". NaN if it is not a term. */
export function parseTermMonths(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return Number.NaN;
  const s = raw.trim().toLowerCase();
  const years = /^(\d+(?:[.,]\d+)?)\s*(years?|yrs?|y)$/.exec(s);
  if (years) return Math.round(Number(years[1]!.replace(',', '.')) * 12);
  const months = /^(\d+)\s*(months?|mos?|m)?$/.exec(s);
  return months ? Number(months[1]) : Number.NaN;
}

/** "car", "car loan", "auto" → car; "personal", "personal loan", "other" → personal. */
export function parseProduct(raw: unknown): ProductId | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (/^(car|auto|vehicle)( ?loan)?$/.test(s)) return 'car';
  if (/^(personal|other|cash)( ?loan)?$/.test(s)) return 'personal';
  return null;
}

// ---------- Eligibility (soft check: the bank's own data, no credit bureau) ----------

export interface Finances {
  date_of_birth: string;
  employment_type: EmploymentType;
  employed_since: string;
  net_monthly_income: number;
  monthly_obligations: number;
}

export interface Eligibility {
  result: 'likely' | 'unlikely';
  reasons: string[];
  debt_to_income_pct: number;
  limit_pct: number;
}

const yearsBetween = (fromIso: string, toIso: string) => {
  const a = new Date(`${fromIso}T00:00:00Z`);
  const b = new Date(`${toIso}T00:00:00Z`);
  let years = b.getUTCFullYear() - a.getUTCFullYear();
  if (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())) years--;
  return years;
};

const monthsBetween = (fromIso: string, toIso: string) => {
  const a = new Date(`${fromIso}T00:00:00Z`);
  const b = new Date(`${toIso}T00:00:00Z`);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
};

export function eligibility(q: Quote, f: Finances, today: string): Eligibility {
  const reasons: string[] = [];
  let ok = true;
  const dti = f.net_monthly_income > 0 ? Math.round(((f.monthly_obligations + q.monthly_installment) / f.net_monthly_income) * 100) : 100;
  if (dti <= DTI_LIMIT_PCT) reasons.push(`Repayments would be ${dti}% of net income (${formatAmount(f.monthly_obligations, 'HUF')} existing + ${formatAmount(q.monthly_installment, 'HUF')} new); the limit is ${DTI_LIMIT_PCT}%.`);
  else {
    ok = false;
    reasons.push(`Repayments would be ${dti}% of net income, above the ${DTI_LIMIT_PCT}% limit. A smaller amount or a longer term lowers the installment.`);
  }
  const employedMonths = monthsBetween(f.employed_since, today);
  if (employedMonths >= 3) reasons.push(`${EMPLOYMENT_LABELS[f.employment_type]} for ${Math.floor(employedMonths / 12)} years ${employedMonths % 12} months.`);
  else {
    ok = false;
    reasons.push('Current employment started less than 3 months ago.');
  }
  const ageAtEnd = yearsBetween(f.date_of_birth, today) + Math.ceil(q.term_months / 12);
  if (ageAtEnd <= MAX_AGE_AT_END) reasons.push(`Age at the end of the term: about ${ageAtEnd} (limit ${MAX_AGE_AT_END}).`);
  else {
    ok = false;
    reasons.push(`Age at the end of the term would be about ${ageAtEnd}, above ${MAX_AGE_AT_END}. A shorter term may work.`);
  }
  return { result: ok ? 'likely' : 'unlikely', reasons, debt_to_income_pct: dti, limit_pct: DTI_LIMIT_PCT };
}

// ---------- Documents ----------

export const DOCUMENT_TYPES = ['identity', 'address', 'payslips', 'tax_return', 'vehicle_contract'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const DOCUMENT_LABELS: Record<DocumentType, string> = {
  identity: 'Identity document',
  address: 'Proof of address',
  payslips: 'Payslips for the last 3 months',
  tax_return: "Last year's tax return",
  vehicle_contract: 'Vehicle purchase contract or dealer quote',
};

export function requiredDocuments(product: ProductId, employment: EmploymentType | null): DocumentType[] {
  return [
    'identity',
    'address',
    employment === 'self_employed' ? 'tax_return' : 'payslips',
    ...(product === 'car' ? (['vehicle_contract'] as const) : []),
  ];
}

// ---------- The application, as the API returns it ----------

export interface PersonalDetails {
  full_name: string;
  date_of_birth: string;
  address: string;
  phone: string;
  email: string;
}

export interface IncomeDetails {
  employer: string;
  employment_type: EmploymentType;
  net_monthly_income: number;
  monthly_obligations: number;
}

export interface DocumentStatus {
  type: DocumentType;
  label: string;
  status: 'on_file' | 'uploaded' | 'missing';
  file_name?: string;
}

export interface ApplicationView {
  id: string;
  status: 'draft' | 'submitted';
  /** The step on screen, 1–5. */
  step: number;
  purpose: Purpose | null;
  offer: Quote | null;
  personal: PersonalDetails | null;
  income: IncomeDetails | null;
  /** What the profile already knows: steps 2 and 3 start from it. */
  prefill: { personal: PersonalDetails; income: IncomeDetails };
  documents: DocumentStatus[];
  /** Steps saved with Next while an assistant had filled the form. */
  filled_by_assistant: number[];
  submitted_at: string | null;
}

export const STEPS = ['Amount and term', 'Personal details', 'Income', 'Documents', 'Review and sign'] as const;
