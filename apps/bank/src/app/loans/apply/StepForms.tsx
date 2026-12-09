'use client';

import { type AgentSubmitEvent, getModelContext, toolError } from '@webmcp-in-practice/webmcp-kit';
import { useToolForm } from '@webmcp-in-practice/webmcp-kit/react';
import { useEffect, useRef, useState } from 'react';
import { AssistantFilledLine } from '@/components/ToolFormChrome';
import { Notice, inputClass, selectClass } from '@/components/common';
import { Button } from '@/components/ui/button';
import { EMPLOYMENT_LABELS, EMPLOYMENT_TYPES, MAX_TERM, MIN_TERM, type ApplicationView } from '@/domain/loans';
import { formatAmount } from '@/domain/money';
import { loans } from '@/lib/api';
import { cn } from '@/lib/utils';

type StepName = 'details' | 'personal' | 'income';

/** Each step's declarative tool: from useToolForm, so it appears in the same commit as the page's other tools. */
const STEP_TOOLS: Record<StepName, { name: string; description: string }> = {
  details: {
    name: 'loan_details',
    description:
      'Step 1 of the loan application: amount, term and purpose. Fills the form; the customer checks it and clicks Next.',
  },
  personal: {
    name: 'personal_details',
    description:
      "Step 2 of the loan application: the applicant's personal details, prefilled from the bank's profile. Fills the form; the customer checks it and clicks Next.",
  },
  income: {
    name: 'income_details',
    description:
      "Step 3 of the loan application: employment, net monthly income and existing repayments, prefilled from the bank's profile. Fills the form; the customer checks it and clicks Next.",
  },
};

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
  const toolProps = useToolForm(ref, STEP_TOOLS[step]);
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

  return { ref, toolProps, error };
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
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
/** A unit inside the right edge of a field ("HUF", "months"). */
function Unit({ children }: { children: string }) {
  return (
    <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-muted-foreground" aria-hidden>
      {children}
    </span>
  );
}

function Huf() {
  return <Unit>HUF</Unit>;
}

function Actions({ onBack, error }: { onBack?(): void; error: string | null }) {
  return (
    <>
      {error && <Notice role="alert">{error}</Notice>}
      <div className="flex items-center gap-3 pt-2">
        {onBack && (
          <Button type="button" variant="outline" size="lg" onClick={onBack}>
            Back
          </Button>
        )}
        {/* no toolautosubmit: the customer clicks Next */}
        <Button size="lg" className="ml-auto min-w-32" data-testid="next">
          Next
        </Button>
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
  const { ref, toolProps, error } = useStepForm('details', nextPersonal, onSaved);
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
      {...toolProps}
      className="space-y-5 xl:space-y-6"
      data-testid="loan-details"
    >
      <AssistantFilledLine>Your assistant filled this in. Check it, then click Next.</AssistantFilledLine>
      <div className="grid grid-cols-2 gap-6">
        <Field label="Amount">
          <span className="relative block">
            <input type="number" name="amount" required min={1} className={MONEY_INPUT} defaultValue={app.offer?.amount ?? ''} toolparamdescription="Loan amount in HUF, e.g. 3000000" />
            <Huf />
          </span>
        </Field>
        <Field label={`Term (${MIN_TERM}–${MAX_TERM})`}>
          <span className="relative block">
            <input type="number" name="term_months" required min={MIN_TERM} max={MAX_TERM} className={cn(MONEY_INPUT, 'pr-20')} defaultValue={app.offer?.term_months ?? ''} toolparamdescription="Term in months, 12 to 84 (4 years = 48)" />
            <Unit>months</Unit>
          </span>
        </Field>
      </div>
      <Field label="Purpose">
        <select name="purpose" required className={selectClass} defaultValue={app.purpose ?? ''} toolparamdescription="car for a car loan, other for a personal loan">
          <option value="" disabled>
            Choose a purpose
          </option>
          <option value="car">Car</option>
          <option value="other">Something else</option>
        </select>
      </Field>
      <Actions error={error} />
    </form>
  );
}

/** Step 2: prefilled from the profile; the customer checks. */
export function PersonalDetailsForm({ app, onSaved, onBack }: StepFormProps) {
  const { ref, toolProps, error } = useStepForm('personal', nextIncome, onSaved);
  const v = app.personal ?? app.prefill.personal;
  return (
    <form
      ref={ref}
      {...toolProps}
      className="space-y-5 xl:space-y-6"
      data-testid="personal-details"
    >
      <AssistantFilledLine>Your assistant filled this in. Check it, then click Next.</AssistantFilledLine>
      <div className="grid grid-cols-2 gap-6">
        <Field label="Full name">
          <input name="full_name" required className={inputClass} defaultValue={v.full_name} toolparamdescription="As on the identity document" />
        </Field>
        <Field label="Date of birth">
          {/* A text field: a date field would show the browser's own order (04/12/1988 in a US-English Chrome). */}
          <input name="date_of_birth" required pattern="\d{4}-\d{2}-\d{2}" placeholder="YYYY-MM-DD" inputMode="numeric" className={cn(inputClass, 'tabular')} defaultValue={v.date_of_birth} toolparamdescription="YYYY-MM-DD, e.g. 1988-04-12" />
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
  const { ref, toolProps, error } = useStepForm('income', nextDocuments, onSaved);
  const v = app.income ?? app.prefill.income;
  return (
    <form
      ref={ref}
      {...toolProps}
      className="space-y-5 xl:space-y-6"
      data-testid="income-details"
    >
      <AssistantFilledLine>Your assistant filled this in. Check it, then click Next.</AssistantFilledLine>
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
        <Field label="Existing repayments per month">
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
