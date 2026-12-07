/**
 * Browser client for the dispatch API. The UI and the WebMCP tools both call these functions, which
 * call the same server services. One implementation, two callers.
 */
import { ToolError } from '@webmcp-in-practice/webmcp-kit';
import type { Role } from '@/domain/session';
import type { FreeSlots, Proposal, ProposalResult } from '@/domain/types';
import { emit } from './events';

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
  /** Marks calls made by a WebMCP tool, so the audit log and the board can say "assistant". */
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
    // 4xx: the caller can fix it (an isError result for agents). 5xx: our bug, throw.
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

export const schedule = {
  get: (input: Raw, { signal }: Options = {}) => request<Record<string, unknown>>(`/api/schedule${qs(input)}`, { signal }),
  /** Also lights up the slots on the board while it runs. */
  async findFreeSlots(input: Raw, { signal }: Options = {}): Promise<FreeSlots> {
    emit('slots-searching', input);
    try {
      const result = await request<FreeSlots>(`/api/slots${qs(input)}`, { signal });
      emit('slots', { ...result, searchedAt: Date.now() });
      return result;
    } catch (error) {
      emit('slots', null);
      throw error;
    }
  },
};

export const proposals = {
  async create(input: Raw & { kind: 'assign' | 'reschedule' }, { signal, agent }: Options = {}): Promise<ProposalResult> {
    const result = await request<ProposalResult>('/api/proposals', { method: 'POST', body: input, signal, agent });
    emit('changed', { what: 'proposal', by: agent ? 'assistant' : 'ui', text: result.change });
    return result;
  },
  async apply(id: string, hash: string) {
    const result = await request<Proposal & { notified: string }>(`/api/proposals/${encodeURIComponent(id)}/apply`, { method: 'POST', body: { hash } });
    emit('changed', { what: 'proposal' });
    return result;
  },
  async reject(id: string) {
    const result = await request<Proposal>(`/api/proposals/${encodeURIComponent(id)}/reject`, { method: 'POST' });
    emit('changed', { what: 'proposal' });
    return result;
  },
};

export const jobs = {
  async search(input: Raw, { signal }: Options = {}) {
    const result = await request<Record<string, unknown>>(`/api/jobs${qs(input)}`, { signal });
    emit('jobs-search', input);
    return result;
  },
  get: (id: string, { signal }: Options = {}) => request<Record<string, unknown>>(`/api/jobs/${encodeURIComponent(id)}`, { signal }),
  async cancel(id: string, reason: string, { signal, agent }: Options = {}) {
    const result = await request<{ job: string; status: 'cancelled'; reason: string; customer_notified: string }>(
      `/api/jobs/${encodeURIComponent(id)}/cancel`,
      { method: 'POST', body: { reason }, signal, agent },
    );
    emit('changed', { what: 'job', by: agent ? 'assistant' : 'ui', text: `${id} cancelled` });
    return result;
  },
};

export type AbsenceResult = {
  technician: string;
  name: string;
  date: string;
  day: string;
  reason: string;
  affected_jobs: { job: string; title: string; time: string }[];
  message: string;
};

export const team = {
  utilization: (input: Raw, { signal }: Options = {}) => request<Record<string, unknown>>(`/api/utilization${qs(input)}`, { signal }),
  async reportAbsence(input: { technician: string; date: string; reason: string }, { agent }: Options = {}) {
    const result = await request<AbsenceResult>('/api/absences', { method: 'POST', body: input, agent });
    emit('changed', { what: 'absence', by: agent ? 'assistant' : 'ui', text: result.message });
    return result;
  },
};

export const audit = {
  record: (entry: { tool: string; ok: boolean; ms: number; input?: unknown; message?: string; event?: 'call' | 'activated' | 'cancel' }) =>
    request<void>('/api/audit', { method: 'POST', body: entry }).catch(() => undefined),
};

export const session = {
  setRole: (role: Role) => request<{ role: Role }>('/api/session', { method: 'POST', body: { role } }),
};
