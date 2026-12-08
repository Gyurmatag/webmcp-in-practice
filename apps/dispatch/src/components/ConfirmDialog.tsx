'use client';

import { BotIcon } from 'lucide-react';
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
 * The in-page confirmation dialog (shadcn/ui AlertDialog). Consequential tools wait for the dispatcher's
 * answer here; the safe answer has the focus, Escape keeps the job.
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
        <AlertDialogContent data-testid={request ? 'confirm-dialog' : undefined} className="data-[size=default]:max-w-[480px]">
          <AlertDialogHeader>
            {r.requestedBy === 'assistant' && (
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-blue/10 px-2.5 py-1 text-xs font-bold text-blue">
                <BotIcon className="size-3.5" aria-hidden /> Requested by your assistant
              </div>
            )}
            <AlertDialogTitle>{r.title}</AlertDialogTitle>
            <AlertDialogDescription>{r.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <dl className="space-y-2 rounded-xl bg-accent px-4 py-3 text-sm">
            {r.details.map(([label, value]) => (
              <div key={label} className="flex gap-3">
                <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => request?.answer(false)}>{r.cancelLabel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => request?.answer(true)}>{r.confirmLabel}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}
