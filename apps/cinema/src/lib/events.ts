import type { SeatSuggestions } from '@/domain/types';

/**
 * In-page events between the shared client (called by the UI and by WebMCP tools) and the screens, so a tool call
 * shows up in the UI while the customer watches: suggested seats light up on the map, the page refreshes.
 */
export interface CinemaEvents {
  /** find_seats finished: the seats to highlight, or null to clear */
  seats: (SeatSuggestions & { searchedAt: number }) | null;
  /** something changed on the server (hold, booking, cancellation, refund request) */
  changed: { what: string; by?: 'assistant' | 'ui'; text?: string };
}

const target = typeof window === 'undefined' ? null : new EventTarget();

export function emit<K extends keyof CinemaEvents>(type: K, detail: CinemaEvents[K]): void {
  target?.dispatchEvent(new CustomEvent(type, { detail }));
}

export function on<K extends keyof CinemaEvents>(type: K, listener: (detail: CinemaEvents[K]) => void): () => void {
  if (!target) return () => {};
  const handle = (event: Event) => listener((event as CustomEvent<CinemaEvents[K]>).detail);
  target.addEventListener(type, handle);
  return () => target.removeEventListener(type, handle);
}

/** The last suggestions per show survive a navigation (find_seats on / → the show's page). */
const KEY = 'cinema:suggested';
export function rememberSuggestions(s: SeatSuggestions | null, show?: string): void {
  try {
    const all = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, SeatSuggestions>;
    if (s) all[s.show] = s;
    else if (show) delete all[show];
    sessionStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // private mode: highlight only on this page
  }
}
export function recallSuggestions(show: string): SeatSuggestions | null {
  try {
    return (JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, SeatSuggestions>)[show] ?? null;
  } catch {
    return null;
  }
}
