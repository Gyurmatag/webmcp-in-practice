import { Main, PageHeader } from '@/components/common';
import { getApplication } from '@/server/services/loans';
import { currentUser } from '@/server/session';
import { LoanWizard } from './LoanWizard';

export const metadata = { title: 'Apply for a loan' };

/**
 * Demo 2 (slides 26–27): a five-step loan application. Four read-only tools on every step; each of steps 1–3 is
 * a declarative form tool that exists only while its step is on screen; Sign and submit is the customer's alone.
 */
export default async function ApplyPage() {
  const user = await currentUser();
  const application = await getApplication(user.id);
  return (
    <>
      <PageHeader title="Apply for a loan" subtitle="Car loan or personal loan, 12 to 84 months. Your assistant can fill in the steps; you check each one and sign." />
      <Main>
        <LoanWizard initial={application} />
      </Main>
    </>
  );
}
