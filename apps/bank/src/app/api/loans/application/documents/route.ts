import { handler } from '@/server/http';
import { missingDocuments } from '@/server/services/loans';
import { currentUser } from '@/server/session';

/** What the current application still needs (list_missing_documents). Uploads go to POST …/application/upload. */
export const GET = handler(async () => missingDocuments((await currentUser()).id));
