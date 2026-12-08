'use client';

import { BotIcon, CircleAlertIcon, CircleCheckIcon, InfoIcon } from 'lucide-react';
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

const TONES = {
  agent: { icon: BotIcon, color: 'text-blue' },
  success: { icon: CircleCheckIcon, color: 'text-green' },
  error: { icon: CircleAlertIcon, color: 'text-red' },
  info: { icon: InfoIcon, color: 'text-navy' },
} as const;

/** Toasts on sonner (shadcn/ui), rendered with our own card so the tone stays readable at a glance. */
export function useToast() {
  return useCallback((t: Toast) => {
    const { icon: Icon, color } = TONES[t.tone ?? 'info'];
    sonner.custom(
      (id) => (
        <div data-testid="toast" data-tone={t.tone ?? 'info'} className="flex w-[360px] items-start gap-3 rounded-xl bg-popover px-4 py-3 text-popover-foreground shadow-lg ring-1 ring-foreground/8">
          <Icon className={cn('mt-0.5 size-4 shrink-0', color)} aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">{t.title}</div>
            {t.body && <div className="mt-0.5 text-sm text-muted-foreground">{t.body}</div>}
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
      <Toaster position="bottom-right" expand visibleToasts={4} offset={24} gap={8} />
    </>
  );
}
