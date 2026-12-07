'use client';

import { useSyncExternalStore } from 'react';

/**
 * The in-page confirmation dialog (not window.confirm). A consequential tool awaits the
 * dispatcher's answer here; the UI's own buttons use the same dialog.
 */
export interface ConfirmRequest {
  id: number;
  title: string;
  body: string;
  details: [label: string, value: string][];
  confirmLabel: string;
  cancelLabel: string;
  requestedBy: 'assistant' | 'dispatcher';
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
  return new Promise((resolve) => {
    const id = nextId++;
    const finish = (ok: boolean) => {
      if (current?.id !== id) return;
      current = null;
      notify();
      resolve(ok);
    };
    current = { ...request, id, answer: finish };
    notify();
    // The agent gave up (or the page is going away): close the dialog, nothing happens
    signal?.addEventListener('abort', () => finish(false), { once: true });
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
