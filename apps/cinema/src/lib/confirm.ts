'use client';

import { useSyncExternalStore } from 'react';

/**
 * The in-page confirmation dialog (not window.confirm). A consequential tool awaits the
 * customer's answer here; the UI's own buttons use the same dialog.
 */
export interface ConfirmRequest {
  id: number;
  title: string;
  body: string;
  details: [label: string, value: string][];
  confirmLabel: string;
  cancelLabel: string;
  requestedBy: 'assistant' | 'customer';
  answer(ok: boolean): void;
}

let current: ConfirmRequest | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function isConfirmationOpen(): boolean {
  return current !== null;
}

export function requestConfirmation(
  request: Omit<ConfirmRequest, 'id' | 'answer'>,
  signal?: AbortSignal,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    // The agent gave up before the dialog opened: open nothing.
    if (signal?.aborted) return reject(signal.reason);
    const id = nextId++;
    const close = () => {
      if (current?.id !== id) return false;
      current = null;
      notify();
      return true;
    };
    current = { ...request, id, answer: (ok) => close() && resolve(ok) };
    notify();
    // The agent gave up (or the page is going away): close the dialog. That is not the customer's answer.
    signal?.addEventListener('abort', () => close() && reject(signal.reason), { once: true });
  });
}

export function useConfirmation(): ConfirmRequest | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => null,
  );
}
