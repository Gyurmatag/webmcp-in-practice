import { ProposalInput } from '@/domain/schemas';
import { handler, initiator, parseInput, readJson } from '@/server/http';
import { createProposal, listOpenProposals } from '@/server/services/proposals';
import { currentUser } from '@/server/session';

export const GET = handler(async () => {
  await currentUser();
  return { proposals: await listOpenProposals() };
});

export const POST = handler(async (request) =>
  createProposal(await currentUser(), parseInput(ProposalInput, await readJson(request)), initiator(request)),
);
