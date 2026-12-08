'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SmartphoneIcon } from 'lucide-react';
import { Notice, inputClass } from '@/components/common';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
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
        <Button type="button" size="lg" onClick={open} data-testid="confirm-transfer">
          Confirm with code
        </Button>
        <Button variant="outline" size="lg" asChild>
          <Link href={editHref}>Edit</Link>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="ml-auto"
          onClick={async () => {
            await transfers.cancel(planId);
            toast({ tone: 'info', title: 'Transfer cancelled', body: summary });
            router.refresh();
          }}
        >
          Cancel transfer
        </Button>
      </div>

      <dialog
        ref={dialog}
        className="m-auto w-[460px] rounded-2xl bg-popover p-0 text-popover-foreground shadow-lg ring-1 ring-foreground/5 backdrop:bg-navy/35 backdrop:backdrop-blur-[2px] open:animate-in open:fade-in-0 open:zoom-in-95 open:duration-200"
        onClose={() => setPhoneCode(null)}
      >
        <form
          className="p-6"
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
          <h2 className="text-2xl">Confirm it’s you</h2>
          <p className="mt-1.5 text-base text-muted-foreground">Enter the 6-digit code we sent to your phone to send {summary}.</p>

          <div className="mt-5 rounded-2xl bg-navy p-4 text-white shadow-md" data-testid="mock-phone">
            <div className="flex items-center gap-2 text-2xs font-semibold tracking-wide text-white/55 uppercase">
              <SmartphoneIcon className="size-3.5" aria-hidden /> Phone notification · demo
            </div>
            <div className="mt-1.5 text-sm leading-relaxed">
              Online banking (demo): your code for {summary} is{' '}
              <span className="tabular font-mono text-base font-bold tracking-widest" data-testid="sca-code-hint">
                {phoneCode ?? '······'}
              </span>
            </div>
          </div>

          <label className="mt-6 block space-y-2">
            <span className="block text-sm font-semibold">One-time code</span>
            <input
              id="sca-code"
              className={cn(inputClass, 'h-14 text-center font-mono text-2xl tracking-[0.5em] tabular')}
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
            <Notice className="mt-4" role="alert">
              {error}
            </Notice>
          )}
          <div className="-mx-6 mt-6 -mb-6 flex justify-end gap-3 rounded-b-2xl border-t bg-accent/60 px-6 py-4">
            <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>
              Back
            </Button>
            <Button type="submit" disabled={busy || code.length !== 6}>
              Confirm and send
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
