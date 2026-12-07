import type { FreeSlots } from '@/domain/types';

/**
 * In-page events between the shared client (called by the UI and by WebMCP tools) and the screens,
 * so a tool call shows up in the UI while the user watches: slots light up, the board refreshes.
 */
export interface DispatchEvents {
  /** find_free_slots started (input) */
  'slots-searching': Record<string, unknown>;
  /** find_free_slots finished: the slots to highlight, or null to clear */
  slots: (FreeSlots & { searchedAt: number }) | null;
  /** something changed on the server (proposal, cancellation, absence) */
  changed: { what: string; by?: 'assistant' | 'ui'; text?: string };
  /** search_jobs ran: the jobs list mirrors the agent's filters */
  'jobs-search': Record<string, unknown>;
}

const target = typeof window === 'undefined' ? null : new EventTarget();

export function emit<K extends keyof DispatchEvents>(type: K, detail: DispatchEvents[K]): void {
  target?.dispatchEvent(new CustomEvent(type, { detail }));
}

export function on<K extends keyof DispatchEvents>(type: K, listener: (detail: DispatchEvents[K]) => void): () => void {
  if (!target) return () => {};
  const handle = (event: Event) => listener((event as CustomEvent<DispatchEvents[K]>).detail);
  target.addEventListener(type, handle);
  return () => target.removeEventListener(type, handle);
}
