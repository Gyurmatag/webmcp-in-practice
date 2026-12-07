import { defineTool } from '@webmcp-in-practice/webmcp-kit';
import { CardInput } from '@/domain/schemas';
import { type CardResult, cards } from '@/lib/api';

/** /cards: reversible card controls. Blocking a lost card is the declarative form, which the user submits. */
export function cardTools(ui: { changed(result: CardResult, action: 'freeze' | 'unfreeze'): void }) {
  const freezeCard = defineTool({
    name: 'freeze_card',
    description: 'Temporarily freeze a payment card so new payments are declined. Reversible with unfreeze_card. For a lost or stolen card use the report_lost_card form instead.',
    input: CardInput,
    annotations: { consequentialHint: true },
    async execute({ card }, { signal }) {
      const result = await cards.freeze(card, { signal });
      ui.changed(result, 'freeze');
      return result;
    },
  });

  const unfreezeCard = defineTool({
    name: 'unfreeze_card',
    description: 'Reactivate a frozen payment card so it can be used again.',
    input: CardInput,
    annotations: { consequentialHint: true },
    async execute({ card }, { signal }) {
      const result = await cards.unfreeze(card, { signal });
      ui.changed(result, 'unfreeze');
      return result;
    },
  });

  return [freezeCard, unfreezeCard];
}
