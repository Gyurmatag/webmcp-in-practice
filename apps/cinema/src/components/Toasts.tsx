'use client';

import { useCallback } from 'react';
import { toast as sonner } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';

export interface Toast {
  title: string;
  body?: string;
  tone?: 'agent' | 'success' | 'error' | 'info';
  action?: { label: string; onClick: () => void };
  ttl?: number;
}

/** The title's colour carries the tone: blue for what the assistant did. No icons. */
const TONES = { agent: 'text-blue', success: 'text-green', error: 'text-red-dark', info: 'text-foreground' } as const;

/** Toasts on sonner (shadcn/ui), rendered with our own card, top right under the header, clear of the content. */
export function useToast() {
  return useCallback((t: Toast) => {
    const color = TONES[t.tone ?? 'info'];
    sonner.custom(
      (id) => (
        <div data-testid="toast" data-tone={t.tone ?? 'info'} className="flex w-[340px] items-start gap-3 rounded-xl bg-popover px-4 py-3 text-popover-foreground shadow-md ring-1 ring-foreground/8">
          <div className="min-w-0 flex-1">
            <div className={cn('text-sm font-bold', color)}>{t.title}</div>
            {t.body && <div className="mt-0.5 text-base text-foreground">{t.body}</div>}
          </div>
          {t.action && (
            <button
              type="button"
              className="-my-1 shrink-0 rounded-md px-2 py-1 text-sm font-bold text-red-dark transition-colors hover:bg-red-tint"
              onClick={() => {
                t.action!.onClick();
                sonner.dismiss(id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ),
      { duration: t.ttl ?? (t.action ? 9000 : 4500) },
    );
  }, []);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Toaster position="top-right" expand visibleToasts={3} offset={{ top: 72, right: 'max(20px, calc((100vw - 1280px) / 2 + 32px))' }} mobileOffset={{ top: 64, right: 12 }} gap={8} />
    </>
  );
}
