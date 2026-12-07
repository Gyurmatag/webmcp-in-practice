import { UtilizationInput } from '@/domain/schemas';
import { handler, parseInput, query } from '@/server/http';
import { getUtilization } from '@/server/services/team';
import { currentUser } from '@/server/session';

export const GET = handler(async (request) => getUtilization(await currentUser(), parseInput(UtilizationInput, query(request))));
