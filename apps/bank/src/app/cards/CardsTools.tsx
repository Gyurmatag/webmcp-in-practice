'use client';

import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { useToast } from '@/components/Toasts';
import { cards } from '@/lib/api';
import { cardTools } from '@/tools/cards';

/** freeze_card / unfreeze_card, with an in-page toast the user can undo. */
export function CardsTools() {
  const router = useRouter();
  const toast = useToast();
  const tools = useMemo(
    () =>
      cardTools({
        changed(result, action) {
          router.refresh();
          if (!result.changed) return;
          const undo = action === 'freeze' ? cards.unfreeze : cards.freeze;
          toast({
            tone: 'agent',
            title: `${result.card} ${action === 'freeze' ? 'frozen' : 'unfrozen'} by your assistant`,
            body: action === 'freeze' ? 'Payments are declined until you unfreeze it.' : 'The card works again.',
            action: {
              label: 'Undo',
              onClick: () => {
                undo(result.id).then(() => router.refresh());
              },
            },
          });
        },
      }),
    [router, toast],
  );
  useWebMCPTools(tools);
  return null;
}
