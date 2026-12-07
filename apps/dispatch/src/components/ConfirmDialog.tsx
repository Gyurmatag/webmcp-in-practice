'use client';

import { useEffect, useRef } from 'react';
import { useConfirmation } from '@/lib/confirm';
import { buttonClass } from './ui';

/** The custom in-page confirmation dialog. Consequential tools wait for the dispatcher's answer here. */
export function ConfirmDialog() {
  const request = useConfirmation();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!request) return;
    keep.current?.focus(); // the safe answer has the focus
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && request.answer(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request]);
  if (!request) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/45 p-6" data-testid="confirm-dialog">
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" className="w-[460px] rounded-2xl bg-white p-6">
        {request.requestedBy === 'assistant' && (
          <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-blue/10 px-3 py-1 text-xs font-bold text-blue">
            <span className="h-2 w-2 rounded-full bg-blue" /> Requested by your assistant
          </div>
        )}
        <h2 id="confirm-title" className="text-[22px]">
          {request.title}
        </h2>
        <p className="mt-1.5 text-[15px] text-muted">{request.body}</p>
        <dl className="mt-4 space-y-1.5 rounded-xl bg-panel p-4 text-sm">
          {request.details.map(([label, value]) => (
            <div key={label} className="flex gap-3">
              <dt className="w-28 shrink-0 text-muted">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 flex justify-end gap-3">
          <button ref={keep} type="button" className={buttonClass.secondary} onClick={() => request.answer(false)}>
            {request.cancelLabel}
          </button>
          <button type="button" className={buttonClass.primary} onClick={() => request.answer(true)}>
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
