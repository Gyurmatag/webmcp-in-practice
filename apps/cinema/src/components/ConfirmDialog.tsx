'use client';

import { useRef } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { type ConfirmRequest, useConfirmation } from '@/lib/confirm';

/**
 * The in-page confirmation dialog (shadcn/ui AlertDialog). Consequential tools wait for the customer's answer
 * here; the safe answer has the focus, Escape keeps the booking.
 */
export function ConfirmDialog() {
  const request = useConfirmation();
  // Keep the last request on screen while the dialog animates out
  const shown = useRef<ConfirmRequest | null>(null);
  if (request) shown.current = request;
  const r = request ?? shown.current;

  return (
    <AlertDialog open={!!request} onOpenChange={(open) => !open && request?.answer(false)}>
      {r && (
        <AlertDialogContent data-testid={request ? 'confirm-dialog' : undefined} className="gap-5 data-[size=default]:max-w-[440px]">
          <AlertDialogHeader>
            {r.requestedBy === 'assistant' && <p className="text-sm font-semibold text-blue">Requested by your assistant</p>}
            <AlertDialogTitle className="text-2xl">{r.title}</AlertDialogTitle>
            <AlertDialogDescription className="text-base">{r.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <dl className="space-y-1.5 text-base">
            {r.details.map(([label, value]) => (
              <div key={label} className="flex gap-4">
                <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
                <dd className="min-w-0 font-semibold [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus onClick={() => request?.answer(false)}>
              {r.cancelLabel}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => request?.answer(true)}>{r.confirmLabel}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}
