'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { buttonClass } from '@/components/ui';
import { cards } from '@/lib/api';

export function CardActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (status === 'blocked') return <span className="text-sm text-muted">Replacement on its way</span>;
  const frozen = status === 'frozen';
  return (
    <button
      type="button"
      className={buttonClass.secondary}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await (frozen ? cards.unfreeze(id) : cards.freeze(id));
        router.refresh();
        setBusy(false);
      }}
    >
      {frozen ? 'Unfreeze' : 'Freeze'}
    </button>
  );
}
