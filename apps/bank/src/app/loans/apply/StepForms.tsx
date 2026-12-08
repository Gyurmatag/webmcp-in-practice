'use client';

import { type AgentSubmitEvent, getModelContext, toolError } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useRef, useState } from 'react';
import { ArrowRightIcon } from 'lucide-react';
import { AssistantFillingChip, WaitingCaption } from '@/components/ToolFormChrome';
import { Notice, inputClass, selectClass } from '@/components/common';
import { Button } from '@/components/ui/button';
import { EMPLOYMENT_LABELS, EMPLOYMENT_TYPES, MAX_TERM, MIN_TERM, type ApplicationView } from '@/domain/loans';
import { formatAmount } from '@/domain/money';
import { loans } from '@/lib/api';
import { cn } from '@/lib/utils';

type StepName = 'details' | 'personal' | 'income';

interface StepFormProps {
  app: ApplicationView;
  onSaved(app: ApplicationView): void;
  onBack?(): void;
}

/**
 * One step = one self-contained declarative form (Chrome's guidance: whole multi-step wizards suit the imperative
 * API better, so each step is its own tool, registered only while the step is on screen). No toolautosubmit: the
 * assistant fills the fields, the customer clicks Next. The submit handler saves the step and, when the assistant
 * filled it, answers the pending call with respondWith: what was saved and which form comes next.
 */
function useStepForm(step: StepName, describe: (app: ApplicationView) => string, onSaved: (app: ApplicationView) => void) {
  const ref = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ describe, onSaved });
  latest.current = { describe, onSaved };

  useEffect(() => {
    const form = ref.current!;
    async function save(agent: boolean) {
      setError(null);
      try {
        const app = await loans.save(step, Object.fromEntries(new FormData(form)), { agent });
        // Show the next step only after the pending call got this result: removing the form while the
        // call is still open would abort it (the assistant would see an AbortError instead).
        setTimeout(() => latest.current.onSaved(app), 50);
        return latest.current.describe(app);
      } catch (e) {
        const text = e instanceof Error ? e.message : String(e);
        setError(text);
        return toolError(text);
      }
    }
    const onSubmit = (event: Event) => {
      const e = event as AgentSubmitEvent;
      e.preventDefault();
      const done = save(!!e.agentInvoked);
      if (e.agentInvoked) e.respondWith?.(done);
    };
    form.addEventListener('submit', onSubmit);
    return () => form.removeEventListener('submit', onSubmit);
  }, [step]);

  return { ref, error };
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-2">
      <span className="block text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-sm text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** A money field with the currency inside it. No live formatting: the assistant fills these inputs too. */
const MONEY_INPUT = cn(
  inputClass,
  'tabular pr-14 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
);
function Huf() {
  return (
    <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-muted-foreground" aria-hidden>
      HUF
    </span>
  );
}

function Actions({ onBack, error }: { onBack?(): void; error: string | null }) {
  return (
    <>
      {error && <Notice role="alert">{error}</Notice>}
      <div className="flex items-center gap-3 border-t pt-6">
        {onBack && (
          <Button type="button" variant="outline" size="lg" onClick={onBack}>
            Back
          </Button>
        )}
        {/* Next before the caption in the DOM (the CSS uses a sibling selector); the caption shows on its left */}
        <div className="ml-auto flex items-center gap-4">
          <Button size="lg" className="min-w-32" data-testid="next">
            Next <ArrowRightIcon data-icon="inline-end" />
          </Button>
          {/* no toolautosubmit: the customer clicks Next */}
          <WaitingCaption className="order-first" />
        </div>
      </div>
    </>
  );
}

const nextPersonal = (app: ApplicationView) => {
  const p = app.prefill.personal;
  return `Step 1 saved: ${app.offer!.product_name}, ${formatAmount(app.offer!.amount, 'HUF')} over ${app.offer!.term_months} months, ${formatAmount(app.offer!.monthly_installment, 'HUF')} a month (APR ${app.offer!.apr_pct}%). Step 2 is on screen now: the personal_details form, prefilled from the customer's profile: full_name "${p.full_name}", date_of_birth ${p.date_of_birth}, address "${p.address}", phone "${p.phone}", email "${p.email}". Its tool appears when you list the page's tools again (look at the page once more). Fill it with these values (or the customer's corrections); the customer checks it and clicks Next.`;
};

const nextIncome = (app: ApplicationView) => {
  const i = app.prefill.income;
  return `Step 2 saved. Step 3 is on screen now: the income_details form. The bank's profile says: employer "${i.employer}", employment_type ${i.employment_type}, net_monthly_income ${i.net_monthly_income}, monthly_obligations ${i.monthly_obligations}. Its tool appears when you list the page's tools again (look at the page once more). Fill it with these values (or the customer's corrections); the customer checks it and clicks Next.`;
};

const nextDocuments = (app: ApplicationView) => {
  const missing = app.documents.filter((d) => d.status === 'missing').map((d) => d.label);
  return `Step 3 saved. Step 4 (Documents) is on screen now; it has no form for an assistant. ${
    missing.length ? `Missing: ${missing.join('; ')}. The customer uploads them.` : 'Nothing is missing.'
  } Then the customer reviews the offer and signs; signing is the customer's alone.`;
};

/** Step 1: amount, term, purpose. The calculator beside it follows every change, also the assistant's. */
export function LoanDetailsForm({ app, onSaved, onChange }: StepFormProps & { onChange(values: { amount: string; term_months: string; purpose: string }): void }) {
  const { ref, error } = useStepForm('details', nextPersonal, onSaved);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const form = ref.current!;
    const read = () => {
      const d = new FormData(form);
      onChangeRef.current({ amount: String(d.get('amount') ?? ''), term_months: String(d.get('term_months') ?? ''), purpose: String(d.get('purpose') ?? '') });
    };
    read();
    form.addEventListener('input', read);
    form.addEventListener('change', read);
    // The assistant fills the fields without input events in some builds: read them when the tool runs, too.
    const mc = getModelContext() as (EventTarget & object) | undefined;
    const onActivated = (e: Event) => {
      if ((e as Event & { toolName?: string }).toolName === 'loan_details') setTimeout(read, 0);
    };
    if (mc && 'addEventListener' in mc) mc.addEventListener('toolactivated', onActivated);
    return () => {
      form.removeEventListener('input', read);
      form.removeEventListener('change', read);
      if (mc && 'removeEventListener' in mc) mc.removeEventListener('toolactivated', onActivated);
    };
  }, [ref]);

  return (
    <form
      ref={ref}
      toolname="loan_details"
      tooldescription="Step 1 of the loan application: amount, term and purpose. Fills the form; the customer checks it and clicks Next."
      className="relative mt-2 space-y-6 pt-2"
      data-testid="loan-details"
    >
      <AssistantFillingChip />
      <div className="grid grid-cols-2 gap-6">
        <Field label="Amount" hint="Car loan 1–20 million, personal loan 0.2–10 million">
          <span className="relative block">
            <input type="number" name="amount" required min={1} className={MONEY_INPUT} defaultValue={app.offer?.amount ?? ''} toolparamdescription="Loan amount in HUF, e.g. 3000000" />
            <Huf />
          </span>
        </Field>
        <Field label="Term (months)" hint={`${MIN_TERM} to ${MAX_TERM} months`}>
          <input type="number" name="term_months" required min={MIN_TERM} max={MAX_TERM} className={inputClass} defaultValue={app.offer?.term_months ?? ''} toolparamdescription="Term in months, 12 to 84 (4 years = 48)" />
        </Field>
      </div>
      <Field label="Purpose">
        <select name="purpose" required className={selectClass} defaultValue={app.purpose ?? ''} toolparamdescription="car for a car loan, other for a personal loan">
          <option value="" disabled>
            Choose a purpose
          </option>
          <option value="car">Buying a car (car loan)</option>
          <option value="other">Something else (personal loan)</option>
        </select>
      </Field>
      <Actions error={error} />
    </form>
  );
}

/** Step 2: prefilled from the profile; the customer checks. */
export function PersonalDetailsForm({ app, onSaved, onBack }: StepFormProps) {
  const { ref, error } = useStepForm('personal', nextIncome, onSaved);
  const v = app.personal ?? app.prefill.personal;
  return (
    <form
      ref={ref}
      toolname="personal_details"
      tooldescription="Step 2 of the loan application: the applicant's personal details, prefilled from the bank's profile. Fills the form; the customer checks it and clicks Next."
      className="relative mt-2 space-y-6 pt-2"
      data-testid="personal-details"
    >
      <AssistantFillingChip />
      <div className="grid grid-cols-2 gap-6">
        <Field label="Full name">
          <input name="full_name" required className={inputClass} defaultValue={v.full_name} toolparamdescription="As on the identity document" />
        </Field>
        <Field label="Date of birth">
          <input type="date" name="date_of_birth" required className={inputClass} defaultValue={v.date_of_birth} />
        </Field>
      </div>
      <Field label="Home address">
        <input name="address" required className={inputClass} defaultValue={v.address} />
      </Field>
      <div className="grid grid-cols-2 gap-6">
        <Field label="Phone">
          <input type="tel" name="phone" required className={inputClass} defaultValue={v.phone} />
        </Field>
        <Field label="Email">
          <input type="email" name="email" required className={inputClass} defaultValue={v.email} />
        </Field>
      </div>
      <Actions error={error} onBack={onBack} />
    </form>
  );
}

/** Step 3: employer, employment type, net income, existing repayments. */
export function IncomeDetailsForm({ app, onSaved, onBack }: StepFormProps) {
  const { ref, error } = useStepForm('income', nextDocuments, onSaved);
  const v = app.income ?? app.prefill.income;
  return (
    <form
      ref={ref}
      toolname="income_details"
      tooldescription="Step 3 of the loan application: employment, net monthly income and existing repayments, prefilled from the bank's profile. Fills the form; the customer checks it and clicks Next."
      className="relative mt-2 space-y-6 pt-2"
      data-testid="income-details"
    >
      <AssistantFillingChip />
      <div className="grid grid-cols-2 gap-6">
        <Field label="Employer">
          <input name="employer" required className={inputClass} defaultValue={v.employer} />
        </Field>
        <Field label="Employment type">
          <select name="employment_type" required className={selectClass} defaultValue={v.employment_type}>
            {EMPLOYMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EMPLOYMENT_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-6">
        <Field label="Net monthly income">
          <span className="relative block">
            <input type="number" name="net_monthly_income" required min={0} className={MONEY_INPUT} defaultValue={v.net_monthly_income} toolparamdescription="Take-home pay per month in HUF" />
            <Huf />
          </span>
        </Field>
        <Field label="Existing repayments per month" hint="Loans, credit cards, leasing; 0 if none">
          <span className="relative block">
            <input type="number" name="monthly_obligations" required min={0} className={MONEY_INPUT} defaultValue={v.monthly_obligations} toolparamdescription="Monthly repayments of existing loans and cards in HUF, 0 if none" />
            <Huf />
          </span>
        </Field>
      </div>
      <Actions error={error} onBack={onBack} />
    </form>
  );
}
