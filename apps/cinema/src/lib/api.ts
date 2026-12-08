/**
 * Browser client for the cinema API. The UI and the WebMCP tools both call these functions, which call the same
 * server services. One implementation, two callers.
 */
import { ToolError } from '@webmcp-in-practice/webmcp-kit';
import type { Role } from '@/domain/session';
import type { BookingView, Film, HoldView, Review, SeatSuggestions } from '@/domain/types';
import { emit, rememberSuggestions } from './events';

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

type Raw = Record<string, unknown>;
interface Options {
  signal?: AbortSignal;
  /** Marks calls made by a WebMCP tool, so the audit log and the seat map can say "assistant". */
  agent?: boolean;
}

async function request<T>(path: string, { method = 'GET', body, signal, agent }: Options & { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<T> {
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
    // 4xx: the caller can fix it (an isError result for agents). 5xx: our side failed; instrumentTool turns the
    // throw into an isError result too, because Chrome does not pass a thrown error's message to the agent.
    if (response.status < 500) throw new ApiError(message, response.status, data?.error?.code);
    throw new Error(message);
  }
  return data as T;
}

/** Raw tool input → query string. Unknown keys are dropped by the server's schema. */
function qs(params: Raw): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
}

export const showtimes = {
  find: (input: Raw, { signal }: Options = {}) => request<Record<string, unknown>>(`/api/showtimes${qs(input)}`, { signal }),
};

export const seats = {
  /** Also lights the suggested seats up on the show's seat map. */
  async find(input: Raw, { signal }: Options = {}): Promise<SeatSuggestions> {
    const result = await request<SeatSuggestions>(`/api/seats${qs(input)}`, { signal });
    rememberSuggestions(result);
    emit('seats', { ...result, searchedAt: Date.now() });
    return result;
  },
};

export type HoldResult = HoldView & { message: string; next: string };

export const holds = {
  async create(input: Raw, { signal, agent }: Options = {}): Promise<HoldResult> {
    const result = await request<HoldResult>('/api/holds', { method: 'POST', body: input, signal, agent });
    emit('changed', { what: 'hold', by: agent ? 'assistant' : 'ui', text: `Held ${result.seats.join(', ')} for ${result.film}, ${result.day} ${result.time}. Confirm to book.` });
    return result;
  },
  async confirm(id: string, hash: string) {
    const result = await request<BookingView>(`/api/holds/${encodeURIComponent(id)}/confirm`, { method: 'POST', body: { hash } });
    emit('changed', { what: 'booking' });
    return result;
  },
  async release(id: string) {
    const result = await request<HoldView>(`/api/holds/${encodeURIComponent(id)}/release`, { method: 'POST', body: {} });
    emit('changed', { what: 'hold' });
    return result;
  },
};

export type CancelResult = { booking: string; status: 'cancelled'; film: string; day: string; time: string; seats: string; message: string };
export type RefundResult = { refund: string; booking: string; film: string; reason: string; status: 'pending'; message: string };

export const bookings = {
  list: (input: Raw, { signal }: Options = {}) => request<Record<string, unknown>>(`/api/bookings${qs(input)}`, { signal }),
  async cancel(id: string, reason: string | undefined, { signal, agent }: Options = {}): Promise<CancelResult> {
    const result = await request<CancelResult>(`/api/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: reason ? { reason } : {}, signal, agent });
    emit('changed', { what: 'booking', by: agent ? 'assistant' : 'ui', text: result.message });
    return result;
  },
  async requestRefund(input: { booking: string; reason: string; note?: string }, { agent }: Options = {}): Promise<RefundResult> {
    const result = await request<RefundResult>('/api/refunds', { method: 'POST', body: input, agent });
    emit('changed', { what: 'refund', by: agent ? 'assistant' : 'ui', text: result.message });
    return result;
  },
};

export const films = {
  get: (id: string, { signal }: Options = {}) => request<Film & { reviews: Review[] }>(`/api/films/${encodeURIComponent(id)}`, { signal }),
};

export const audit = {
  record: (entry: { tool: string; ok: boolean; ms: number; input?: unknown; message?: string; event?: 'call' | 'activated' | 'cancel' }) =>
    request<void>('/api/audit', { method: 'POST', body: entry }).catch(() => undefined),
};

export const session = {
  setRole: (role: Role) => request<{ role: Role }>('/api/session', { method: 'POST', body: { role } }),
};
