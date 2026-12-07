import { getModelContext } from './shim';

/**
 * Tool readiness. Tools register after hydration, so a consumer that reads the list right
 * after navigation can see nothing. Chrome 160+ offers waitForToolsUntil(); older builds and
 * tests read `data-webmcp-pending` on <html> (0 = settled) plus `data-webmcp-hydrated`.
 */
let pending = 0;

function publish() {
  if (typeof document !== 'undefined') document.documentElement.dataset.webmcpPending = String(pending);
}

export function trackRegistration(promise: Promise<unknown>): void {
  pending++;
  publish();
  const settled = promise.then(
    () => undefined,
    () => undefined,
  );
  const mc = getModelContext() as (WebMCP.ModelContext & { waitForToolsUntil?: (p: Promise<unknown>) => void }) | undefined;
  try {
    mc?.waitForToolsUntil?.(settled);
  } catch {
    // document not fully active: nothing to wait for
  }
  void settled.then(() => {
    pending--;
    publish();
  });
}

/** Call once from a component that mounts after the route's tool components (e.g. at the end of the layout). */
export function markHydrated(): void {
  publish();
  document.documentElement.dataset.webmcpHydrated = '1';
}
