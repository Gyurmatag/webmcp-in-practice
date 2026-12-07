import { SearchJobsInput } from '@/domain/schemas';
import { handler, parseInput, query } from '@/server/http';
import { searchJobs } from '@/server/services/jobs';
import { currentUser } from '@/server/session';

export const GET = handler(async (request) => searchJobs(await currentUser(), parseInput(SearchJobsInput, query(request))));
