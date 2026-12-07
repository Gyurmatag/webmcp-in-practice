import { AbsenceInput } from '@/domain/schemas';
import { handler, initiator, parseInput, readJson } from '@/server/http';
import { reportAbsence } from '@/server/services/team';
import { currentUser } from '@/server/session';

export const POST = handler(async (request) => reportAbsence(await currentUser(), parseInput(AbsenceInput, await readJson(request)), initiator(request)));
