import { ScheduleInput } from '@/domain/schemas';
import { handler, parseInput, query } from '@/server/http';
import { getSchedule } from '@/server/services/schedule';
import { currentUser } from '@/server/session';

export const GET = handler(async (request) => getSchedule(await currentUser(), parseInput(ScheduleInput, query(request))));
