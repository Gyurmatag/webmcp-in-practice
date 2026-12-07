import { defineTool } from '@webmcp-in-practice/webmcp-kit';
import { TransferStatusInput } from '@/domain/schemas';
import { transfers } from '@/lib/api';

/** /transfers/[plan_id]: status only. Confirming is a human click plus a one-time code. */
export function transferTools() {
  const getTransferStatus = defineTool({
    name: 'get_transfer_status',
    description: 'Check whether a prepared transfer is still awaiting the user, completed or cancelled. Use after draft_transfer.',
    input: TransferStatusInput,
    annotations: { readOnlyHint: true },
    async execute({ plan_id }, { signal }) {
      const plan = await transfers.get(plan_id, { signal });
      return {
        plan_id: plan.plan_id,
        status: plan.status,
        to: plan.to,
        amount: plan.amount,
        currency: plan.currency,
        reference: plan.reference,
        ...(plan.decided_at ? { decided_at: plan.decided_at } : {}),
      };
    },
  });
  return [getTransferStatus];
}
