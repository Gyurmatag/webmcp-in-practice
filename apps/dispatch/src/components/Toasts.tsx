'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

export interface Toast {
  id: number;
  title: string;
  body?: string;
  tone?: 'agent' | 'success' | 'error' | 'info';
  action?: { label: string; onClick: () => void };
  ttl?: number;
}

type ToastInput = Omit<Toast, 'id'>;
const ToastContext = createContext<(toast: ToastInput) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

const TONES: Record<NonNullable<Toast['tone']>, string> = {
  agent: 'border-l-blue',
  success: 'border-l-green',
  error: 'border-l-red',
  info: 'border-l-navy',
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      setToasts((all) => [...all.slice(-3), { ...input, id }]);
      setTimeout(() => dismiss(id), input.ttl ?? (input.action ? 9000 : 4500));
    },
    [dismiss],
  );
  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-6 bottom-6 z-50 flex w-96 flex-col gap-2" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} data-testid="toast" className={`toast-in pointer-events-auto rounded-xl border border-line border-l-4 bg-white px-4 py-3 ${TONES[t.tone ?? 'info']}`}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold">{t.title}</div>
                {t.body && <div className="mt-0.5 text-sm text-muted">{t.body}</div>}
              </div>
              {t.action && (
                <button
                  type="button"
                  className="shrink-0 rounded-md px-2 py-1 text-sm font-bold text-red hover:bg-red/10"
                  onClick={() => {
                    t.action!.onClick();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
