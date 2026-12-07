import { getModelContext } from './shim';

export type ToolActivity =
  | { type: 'start'; tool: string; id: number; at: number; input?: unknown }
  | { type: 'end'; tool: string; id: number; at: number; ok: boolean; ms: number; input?: unknown; message?: string }
  | { type: 'activated' | 'cancel'; tool: string; at: number };

type Listener = (event: ToolActivity) => void;
const listeners = new Set<Listener>();
let nextId = 1;

export function emitToolActivity(event: ToolActivity): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch (error) {
      console.error('[webmcp-kit] telemetry listener failed', error);
    }
  }
}

export function newCallId(): number {
  return nextId++;
}

/** Subscribe to every execute() call plus the browser's toolactivated / toolcancel events. */
export function onToolActivity(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Forward `toolactivated` / `toolcancel` into the activity stream. From Chrome 156 they fire on
 * `document.modelContext`; older builds fire them on `window`.
 */
export function watchBrowserToolEvents(): () => void {
  const mc = getModelContext();
  const target: EventTarget | undefined = mc && 'addEventListener' in mc ? mc : typeof window !== 'undefined' ? window : undefined;
  if (!target) return () => {};
  const onActivated = (e: Event) =>
    emitToolActivity({ type: 'activated', tool: (e as Event & { toolName?: string }).toolName ?? '?', at: Date.now() });
  const onCancel = (e: Event) =>
    emitToolActivity({ type: 'cancel', tool: (e as Event & { toolName?: string }).toolName ?? '?', at: Date.now() });
  target.addEventListener('toolactivated', onActivated);
  target.addEventListener('toolcancel', onCancel);
  return () => {
    target.removeEventListener('toolactivated', onActivated);
    target.removeEventListener('toolcancel', onCancel);
  };
}
