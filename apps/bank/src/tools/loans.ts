import { defineTool } from '@webmcp-in-practice/webmcp-kit';
import type { Quote } from '@/domain/loans';
import { CompareInput, EligibilityInput, EmptyInput, QuoteInput } from '@/domain/schemas';
import { loans } from '@/lib/api';

/**
 * /loans/apply: four read-only tools, registered on every step. The step forms (loan_details,
 * personal_details, income_details) are declarative tools in the page; Sign and submit is not a tool.
 */
export function loanTools(ui: { showQuote(quote: Quote): void }) {
  const calculateInstallment = defineTool({
    name: 'calculate_installment',
    description:
      'Monthly installment, APR (THM) and total cost of a loan for an amount, a term and a product. Use it before applying, ' +
      'for example to check whether a loan fits a monthly budget. The page’s calculator shows the result.',
    input: QuoteInput,
    annotations: { readOnlyHint: true },
    async execute(input, { signal }) {
      const quote = await loans.quote(input, { signal });
      ui.showQuote(quote);
      return quote;
    },
  });

  const checkEligibility = defineTool({
    name: 'check_eligibility',
    description:
      'Soft check whether the customer is likely to get a loan, from what the bank knows about them (income, existing ' +
      'repayments, employment, age). An estimate for planning; the bank decides on the application itself. Without arguments it checks the loan ' +
      'in the current application.',
    input: EligibilityInput,
    annotations: { readOnlyHint: true },
    async execute(input, { signal }) {
      return loans.eligibility(input, { signal });
    },
  });

  const compareLoanOffers = defineTool({
    name: 'compare_loan_offers',
    description:
      'The car loan and the personal loan side by side for the same amount and term: installment, APR and total cost. ' +
      'Use it when the customer asks which loan suits them or costs less.',
    input: CompareInput,
    annotations: { readOnlyHint: true },
    async execute(input, { signal }) {
      return loans.compare(input, { signal });
    },
  });

  const listMissingDocuments = defineTool({
    name: 'list_missing_documents',
    description:
      'Which documents the current application still needs and which the bank already has on file. Use it once the loan ' +
      'is chosen (step 1), to tell the customer what to upload. The customer uploads them on the Documents step.',
    input: EmptyInput,
    annotations: { readOnlyHint: true },
    async execute(_input, { signal }) {
      return loans.missingDocuments({ signal });
    },
  });

  return [calculateInstallment, checkEligibility, compareLoanOffers, listMissingDocuments];
}
