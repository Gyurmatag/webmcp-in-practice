import { defineTool } from '@webmcp-in-practice/webmcp-kit';
import { z } from 'zod';
import { DraftTransferInput } from '@/domain/schemas';
import { accounts, payees, transfers } from '@/lib/api';

/** /accounts exposes exactly these three tools. */
export function accountsTools(ui: { openReview(url: string): void }) {
  const getAccounts = defineTool({
    name: 'get_accounts',
    description:
      "List the signed-in user's bank accounts with balances, masked IBANs and the total in HUF. Use for balance questions, or to pick the source account of a transfer or statement.",
    input: z.object({}),
    annotations: { readOnlyHint: true },
    execute: (_input, { signal }) => accounts.summary({ signal }),
  });

  const listPayees = defineTool({
    name: 'list_payees',
    description: "List the user's saved payees. Transfers can only go to a saved payee, so use this to find the right one before draft_transfer.",
    input: z.object({}),
    annotations: { readOnlyHint: true },
    execute: (_input, { signal }) => payees.list({ signal }),
  });

  const draftTransfer = defineTool({
    name: 'draft_transfer',
    description:
      'Prepare a bank transfer to a saved payee for the user to review. It never sends money: it returns a plan_id and opens a review screen where the user confirms with a one-time code. Use when the user asks to pay, send or transfer money. Different values create a new plan.',
    input: DraftTransferInput,
    annotations: { consequentialHint: true },
    async execute(input, { signal }) {
      const plan = await transfers.draft(input, { signal, agent: true });
      ui.openReview(plan.review_url); // the user sees the exact values on the review screen
      return {
        plan_id: plan.plan_id,
        status: plan.status,
        from: plan.from,
        to: plan.to,
        amount: plan.amount,
        currency: plan.currency,
        reference: plan.reference,
        hash: plan.hash,
        next_step: 'No money has moved. The user reviews these exact values and confirms with a one-time code in the page.',
      };
    },
  });

  return [getAccounts, listPayees, draftTransfer];
}
