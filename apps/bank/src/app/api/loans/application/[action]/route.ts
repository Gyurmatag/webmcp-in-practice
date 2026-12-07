import { DocumentUploadInput, IncomeDetailsInput, LoanDetailsInput, PersonalDetailsInput, SignInput, StepInput } from '@/domain/schemas';
import { notFound } from '@/server/errors';
import { handler, initiator, parseInput, readJson } from '@/server/http';
import {
  goToStep,
  requestSignCode,
  saveIncomeDetails,
  saveLoanDetails,
  savePersonalDetails,
  startNewApplication,
  submitApplication,
  uploadDocument,
} from '@/server/services/loans';
import { currentUser } from '@/server/session';

/**
 * The wizard's writes. details / personal / income are what the step forms send when the customer clicks Next
 * (the x-initiator header says whether an assistant filled the form). sign-code and submit are the customer's
 * Sign and submit with the mock SCA code; no WebMCP tool calls them.
 */
export const POST = handler<{ params: Promise<{ action: string }> }>(async (request, { params }) => {
  const user = await currentUser();
  const { action } = await params;
  const body = action === 'sign-code' || action === 'new' ? {} : await readJson(request);
  switch (action) {
    case 'details':
      return saveLoanDetails(user.id, parseInput(LoanDetailsInput, body), initiator(request));
    case 'personal':
      return savePersonalDetails(user.id, parseInput(PersonalDetailsInput, body), initiator(request));
    case 'income':
      return saveIncomeDetails(user.id, parseInput(IncomeDetailsInput, body), initiator(request));
    case 'upload':
      return uploadDocument(user.id, parseInput(DocumentUploadInput, body));
    case 'step':
      return goToStep(user.id, parseInput(StepInput, body).step);
    case 'sign-code':
      return requestSignCode(user.id);
    case 'submit':
      return submitApplication(user.id, parseInput(SignInput, body).code);
    case 'new':
      return startNewApplication(user.id);
    default:
      throw notFound(`No action ${action}.`);
  }
});
