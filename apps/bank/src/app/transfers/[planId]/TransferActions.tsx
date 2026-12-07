'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { buttonClass, inputClass } from '@/components/ui';
import { useToast } from '@/components/Toasts';
import { transfers } from '@/lib/api';

interface Props {
  planId: string;
  summary: string;
  editHref: string;
}

/** The human signature: Confirm opens a mock SCA step with a 6-digit code. No tool can reach this. */
export function TransferActions({ planId, summary, editHref }: Props) {
  const router = useRouter();
  const toast = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState('');
  const [phoneCode, setPhoneCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (phoneCode) document.getElementById('sca-code')?.focus();
  }, [phoneCode]);

  const open = async () => {
    setError(null);
    setCode('');
    dialog.current?.showModal();
    const { code } = await transfers.requestCode(planId);
    setPhoneCode(code);
  };

  return (
    <>
      <div className="flex items-center gap-3">
        <button type="button" className={buttonClass.primary} onClick={open} data-testid="confirm-transfer">
          Confirm with code
        </button>
        <Link href={editHref} className={buttonClass.secondary}>
          Edit
        </Link>
        <button
          type="button"
          className={buttonClass.ghost}
          onClick={async () => {
            await transfers.cancel(planId);
            toast({ tone: 'info', title: 'Transfer cancelled', body: summary });
            router.refresh();
          }}
        >
          Cancel transfer
        </button>
      </div>

      <dialog ref={dialog} className="m-auto w-[440px] rounded-2xl bg-canvas p-0 backdrop:bg-navy/60" onClose={() => setPhoneCode(null)}>
        <form
          className="p-7"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await transfers.confirm(planId, code.trim());
              dialog.current?.close();
              toast({ tone: 'success', title: 'Transfer sent', body: summary });
              router.refresh();
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2 className="text-xl">Confirm it’s you</h2>
          <p className="mt-1 text-sm text-muted">Enter the 6-digit code we sent to your phone to send {summary}.</p>

          <div className="mt-5 rounded-xl bg-navy p-4 text-white" data-testid="mock-phone">
            <div className="text-[11px] font-semibold tracking-wide text-white/50 uppercase">Phone notification · demo</div>
            <div className="mt-1 text-sm">
              Online banking (demo): your code for {summary} is{' '}
              <span className="tabular font-mono text-base font-bold tracking-widest" data-testid="sca-code-hint">
                {phoneCode ?? '······'}
              </span>
            </div>
          </div>

          <label className="mt-5 block">
            <span className="mb-1.5 block text-sm font-semibold">One-time code</span>
            <input
              id="sca-code"
              className={`${inputClass} tabular text-center font-mono text-xl tracking-[0.5em]`}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              required
            />
          </label>
          {error && (
            <p className="mt-3 text-sm font-semibold text-red-dark" role="alert">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" className={buttonClass.secondary} onClick={() => dialog.current?.close()}>
              Back
            </button>
            <button type="submit" className={buttonClass.primary} disabled={busy || code.length !== 6}>
              Confirm and send
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
