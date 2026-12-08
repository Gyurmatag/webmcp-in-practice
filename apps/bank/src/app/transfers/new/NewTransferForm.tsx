'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Notice, inputClass, selectClass } from '@/components/common';
import { Button } from '@/components/ui/button';
import { transfers } from '@/lib/api';

interface Props {
  accounts: { id: string; name: string; currency: string; balance: string }[];
  payees: { id: string; name: string; iban: string; default_reference: string | null }[];
  initial: { to?: string; amount?: string; reference?: string; from?: string };
}

/** The human path to the same draftTransfer service the agent's tool uses. */
export function NewTransferForm({ accounts, payees, initial }: Props) {
  const router = useRouter();
  const [from, setFrom] = useState(accounts.find((a) => a.id === initial.from || a.name === initial.from)?.id ?? accounts[0]?.id ?? '');
  const [to, setTo] = useState(payees.find((p) => p.id === initial.to || p.name === initial.to)?.id ?? '');
  const [amount, setAmount] = useState(initial.amount ?? '');
  const [reference, setReference] = useState(initial.reference ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const currency = accounts.find((a) => a.id === from)?.currency ?? 'HUF';

  return (
    <form
      className="space-y-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const plan = await transfers.draft({ from, to, amount: amount as unknown as number, reference: reference || undefined });
          router.push(plan.review_url);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
          setBusy(false);
        }
      }}
    >
      <label className="block space-y-2">
        <span className="block text-sm font-semibold">From</span>
        <select className={selectClass} value={from} onChange={(e) => setFrom(e.target.value)} name="from">
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.balance}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-2">
        <span className="block text-sm font-semibold">To</span>
        <select
          className={selectClass}
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            const p = payees.find((x) => x.id === e.target.value);
            if (p?.default_reference && !reference) setReference(p.default_reference);
          }}
          name="to"
          required
        >
          <option value="" disabled>
            Choose a saved payee
          </option>
          {payees.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.iban}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-2">
        <span className="block text-sm font-semibold">Amount ({currency})</span>
        <input className={`${inputClass} tabular`} inputMode="decimal" placeholder="25,000" value={amount} onChange={(e) => setAmount(e.target.value)} name="amount" required />
      </label>
      <label className="block space-y-2">
        <span className="block text-sm font-semibold">Reference</span>
        <input className={inputClass} placeholder="Rent December 2026" value={reference} onChange={(e) => setReference(e.target.value)} name="reference" maxLength={140} />
      </label>
      {error && <Notice role="alert">{error}</Notice>}
      <div className="flex items-center gap-4 border-t pt-6">
        <Button size="lg" disabled={busy} type="submit">
          Review transfer
        </Button>
        <span className="text-sm text-muted-foreground">Nothing is sent until you confirm with your one-time code.</span>
      </div>
    </form>
  );
}
