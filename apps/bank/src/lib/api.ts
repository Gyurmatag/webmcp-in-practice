/**
 * Browser client for the bank API. The UI and the WebMCP tools both call these functions,
 * which call the same server services. One implementation, two callers.
 */
import { ToolError } from '@webmcp-in-practice/webmcp-kit';
import type { ApplicationView, DocumentType, Quote } from '@/domain/loans';
import type { SearchTransactionsInput, SpendingSummaryInput, DraftTransferInput } from '@/domain/schemas';

export class ApiError extends ToolError {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  signal?: AbortSignal;
  /** Marks calls made by a WebMCP tool, so the review screen can say "prepared by your assistant". */
  agent?: boolean;
}

async function request<T>(path: string, { method = 'GET', body, signal, agent }: RequestOptions = {}): Promise<T> {
  const response = await fetch(path, {
    method,
    signal,
    credentials: 'same-origin',
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(agent ? { 'x-initiator': 'agent' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message: string = data?.error?.message ?? `Request failed with HTTP ${response.status}`;
    // 4xx: the caller can fix it (becomes isError for agents). 5xx: our bug, throw.
    if (response.status < 500) throw new ApiError(message, response.status, data?.error?.code);
    throw new Error(message);
  }
  return data as T;
}

function qs(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value));
  const s = search.toString();
  return s ? `?${s}` : '';
}

export type AccountsSummary = {
  accounts: { id: string; name: string; currency: 'HUF' | 'EUR'; balance: number; iban: string }[];
  total_in_huf: number;
  eur_huf_rate: number;
  as_of: string;
};
export type Payee = { id: string; name: string; iban: string; default_reference: string | null };
export type TransactionPage = {
  period: string;
  total: number;
  page: number;
  pages: number;
  rows: { date: string; description: string; amount: number; currency: string; category: string; card?: string; reference?: string; account?: string }[];
};
export type TransferPlan = {
  plan_id: string;
  status: 'awaiting_confirmation' | 'completed' | 'cancelled';
  from: string;
  to: string;
  to_iban?: string;
  amount: number;
  currency: string;
  reference: string;
  hash: string;
  created_by: string;
  created_at: string;
  decided_at?: string;
  review_url: string;
};
export type CardResult = { id: string; card: string; kind: string; status: string; block_reason?: string; changed?: boolean; note?: string };
export type StatementRef = { account: string; account_id: string; month: string; label: string; file: string; url: string; transactions: number };

type WithSignal = { signal?: AbortSignal };

export const accounts = {
  summary: ({ signal }: WithSignal = {}) => request<AccountsSummary>('/api/accounts', { signal }),
};

export const payees = {
  list: ({ signal }: WithSignal = {}) => request<{ payees: Payee[] }>('/api/payees', { signal }),
};

export const tx = {
  search: ({ signal, ...input }: Partial<SearchTransactionsInput> & WithSignal) =>
    request<TransactionPage>(`/api/transactions${qs(input)}`, { signal }),
};

export const spending = {
  summary: ({ signal, ...input }: Partial<SpendingSummaryInput> & WithSignal) =>
    request<Record<string, unknown>>(`/api/spending${qs(input)}`, { signal }),
};

export const transfers = {
  draft: (input: DraftTransferInput, { signal, agent }: WithSignal & { agent?: boolean } = {}) =>
    request<TransferPlan>('/api/transfers', { method: 'POST', body: input, signal, agent }),
  get: (planId: string, { signal }: WithSignal = {}) => request<TransferPlan>(`/api/transfers/${encodeURIComponent(planId)}`, { signal }),
  requestCode: (planId: string) => request<{ code: string }>(`/api/transfers/${encodeURIComponent(planId)}/sca`, { method: 'POST' }),
  confirm: (planId: string, code: string) =>
    request<TransferPlan>(`/api/transfers/${encodeURIComponent(planId)}/confirm`, { method: 'POST', body: { code } }),
  cancel: (planId: string) => request<TransferPlan>(`/api/transfers/${encodeURIComponent(planId)}/cancel`, { method: 'POST' }),
};

export const cards = {
  freeze: (card: string, { signal }: WithSignal = {}) => request<CardResult>('/api/cards/freeze', { method: 'POST', body: { card }, signal }),
  unfreeze: (card: string, { signal }: WithSignal = {}) => request<CardResult>('/api/cards/unfreeze', { method: 'POST', body: { card }, signal }),
  block: (card_id: string, reason: string) => request<CardResult>('/api/cards/block', { method: 'POST', body: { card_id, reason } }),
};

export const statements = {
  resolve: (input: { month: string; account?: string }, { signal }: WithSignal = {}) =>
    request<StatementRef>('/api/statements/resolve', { method: 'POST', body: input, signal }),
};

export const audit = {
  record: (entry: { tool: string; ok: boolean; ms: number; message?: string }) =>
    request<void>('/api/audit', { method: 'POST', body: entry }).catch(() => undefined),
};

type Raw = string | number | undefined;

/** /loans/apply. The tools read; the step forms save on the customer's Next; only the customer signs. */
export const loans = {
  quote: (input: { amount?: Raw; term_months?: Raw; product?: string }, { signal }: WithSignal = {}) =>
    request<Quote>(`/api/loans/quote${qs(input)}`, { signal }),
  compare: (input: { amount?: Raw; term_months?: Raw }, { signal }: WithSignal = {}) =>
    request<Record<string, unknown>>(`/api/loans/compare${qs(input)}`, { signal }),
  eligibility: (input: { amount?: Raw; term_months?: Raw; product?: string }, { signal }: WithSignal = {}) =>
    request<Record<string, unknown>>(`/api/loans/eligibility${qs(input)}`, { signal }),
  missingDocuments: ({ signal }: WithSignal = {}) => request<Record<string, unknown>>('/api/loans/application/documents', { signal }),
  application: () => request<ApplicationView>('/api/loans/application'),
  save: (step: 'details' | 'personal' | 'income', values: Record<string, unknown>, { agent }: { agent?: boolean } = {}) =>
    request<ApplicationView>(`/api/loans/application/${step}`, { method: 'POST', body: values, agent }),
  upload: (doc_type: DocumentType, file: { name: string; size: number }) =>
    request<ApplicationView>('/api/loans/application/upload', { method: 'POST', body: { doc_type, file_name: file.name, size: file.size } }),
  goTo: (step: number) => request<ApplicationView>('/api/loans/application/step', { method: 'POST', body: { step } }),
  requestCode: () => request<{ code: string }>('/api/loans/application/sign-code', { method: 'POST' }),
  submit: (code: string) => request<ApplicationView & { message: string }>('/api/loans/application/submit', { method: 'POST', body: { code } }),
  startNew: () => request<ApplicationView>('/api/loans/application/new', { method: 'POST' }),
};
