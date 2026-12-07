'use client';

import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BigAmount, buttonClass, inputClass, Panel } from '@/components/ui';
import { useToast } from '@/components/Toasts';
import {
  EMPLOYMENT_LABELS,
  STEPS,
  loanProblems,
  parseLoanAmount,
  parseTermMonths,
  productForPurpose,
  quote as quoteOf,
  type ApplicationView,
  type DocumentType,
  type Purpose,
  type Quote,
} from '@/domain/loans';
import { formatAmount } from '@/domain/money';
import { loans } from '@/lib/api';
import { loanTools } from '@/tools/loans';
import { IncomeDetailsForm, LoanDetailsForm, PersonalDetailsForm, TOOL_FORM_CSS } from './StepForms';

type Shown = { quote: Quote; source: 'form' | 'assistant' | 'application' } | null;

const huf = (n: number) => formatAmount(n, 'HUF');

export function LoanWizard({ initial }: { initial: ApplicationView }) {
  const [app, setApp] = useState(initial);
  const [shown, setShown] = useState<Shown>(initial.offer ? { quote: initial.offer, source: 'application' } : null);
  const toast = useToast();

  // The four read-only tools, on every step. calculate_installment shows its result in the calculator.
  const showQuote = useCallback((q: Quote) => setShown({ quote: q, source: 'assistant' }), []);
  const tools = useMemo(() => loanTools({ showQuote }), [showQuote]);
  useWebMCPTools(tools);

  const saved = useCallback((next: ApplicationView) => {
    setApp(next);
    // Step 1 was just saved (or the customer came back to step 2): the calculator shows the application's loan
    if (next.step === 2 && next.offer) setShown({ quote: next.offer, source: 'application' });
  }, []);

  const goTo = async (step: number) => {
    try {
      saved(await loans.goTo(step));
    } catch (e) {
      toast({ tone: 'error', title: 'Not yet', body: e instanceof Error ? e.message : String(e) });
    }
  };

  // Step 1: the calculator follows the form (the same arithmetic as the server)
  const onDetailsChange = useCallback((v: { amount: string; term_months: string; purpose: string }) => {
    const amount = parseLoanAmount(v.amount);
    const term = parseTermMonths(v.term_months);
    if (!v.purpose || Number.isNaN(amount) || Number.isNaN(term)) return;
    const product = productForPurpose(v.purpose as Purpose);
    if (loanProblems(product, amount, term).length) return;
    setShown({ quote: quoteOf(product, amount, term), source: 'form' });
  }, []);

  if (app.status === 'submitted') return <Submitted app={app} onNew={async () => saved(await loans.startNew())} />;

  return (
    <>
      <style>{TOOL_FORM_CSS}</style>
      <Stepper step={app.step} />
      {/* The review step shows the whole offer itself: no calculator beside it */}
      <div className={`mt-6 grid items-start gap-6 ${app.step === 5 ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_380px]'}`}>
        <Panel title={`${app.step}. ${STEPS[app.step - 1]}`} aside={<span className="text-sm text-muted">Application {app.id}</span>}>
          {app.step === 1 && <LoanDetailsForm key={`1-${app.id}`} app={app} onSaved={saved} onChange={onDetailsChange} />}
          {app.step === 2 && <PersonalDetailsForm key={`2-${app.id}`} app={app} onSaved={saved} onBack={() => goTo(1)} />}
          {app.step === 3 && <IncomeDetailsForm key={`3-${app.id}`} app={app} onSaved={saved} onBack={() => goTo(2)} />}
          {app.step === 4 && <DocumentsStep app={app} onChange={saved} onBack={() => goTo(3)} onNext={() => goTo(5)} />}
          {app.step === 5 && <ReviewStep app={app} onBack={() => goTo(4)} onSubmitted={saved} />}
        </Panel>
        {app.step !== 5 && <Calculator shown={shown} />}
      </div>
    </>
  );
}

function Stepper({ step }: { step: number }) {
  return (
    <ol className="grid grid-cols-5 gap-3" data-testid="stepper">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < step ? 'done' : n === step ? 'current' : 'todo';
        return (
          <li key={label} className={`rounded-xl px-4 py-3 ${state === 'current' ? 'bg-navy text-white' : 'bg-panel'}`} aria-current={state === 'current' ? 'step' : undefined}>
            <div className={`text-xs font-bold ${state === 'current' ? 'text-white/60' : 'text-muted'}`}>
              Step {n}
              {state === 'done' && <span className="ml-1.5 text-green">✓</span>}
            </div>
            <div className="mt-0.5 text-sm font-semibold">{label}</div>
          </li>
        );
      })}
    </ol>
  );
}

function Calculator({ shown }: { shown: Shown }) {
  return (
    <Panel title="Your loan" aside={shown?.source === 'assistant' ? <span className="rounded-full bg-blue/10 px-2.5 py-0.5 text-xs font-bold text-blue">Calculated by your assistant</span> : null}>
      <div data-testid="calculator" data-source={shown?.source ?? 'none'}>
        {!shown ? (
          <p className="text-sm text-muted">Enter an amount, a term and a purpose to see the monthly installment.</p>
        ) : (
          <>
            <div className="text-sm font-semibold text-muted">
              {shown.quote.product_name} · {huf(shown.quote.amount)} · {shown.quote.term_months} months
            </div>
            <div className="mt-3 text-sm text-muted">Monthly installment</div>
            <div data-testid="installment">
              <BigAmount value={shown.quote.monthly_installment} currency="HUF" className="mt-1 text-[40px]" />
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">Interest rate (fixed)</dt>
              <dd className="tabular text-right font-semibold">{shown.quote.nominal_rate_pct.toFixed(1)}%</dd>
              <dt className="text-muted">APR (THM)</dt>
              <dd className="tabular text-right font-semibold" data-testid="apr">
                {shown.quote.apr_pct.toFixed(1)}%
              </dd>
              <dt className="text-muted">Disbursement fee</dt>
              <dd className="tabular text-right font-semibold">{huf(shown.quote.fee)}</dd>
              <dt className="text-muted">Total repayable</dt>
              <dd className="tabular text-right font-semibold">{huf(shown.quote.total_repayable)}</dd>
              <dt className="text-muted">Total cost of the loan</dt>
              <dd className="tabular text-right font-semibold">{huf(shown.quote.total_cost)}</dd>
            </dl>
          </>
        )}
      </div>
    </Panel>
  );
}

function DocumentsStep({ app, onChange, onBack, onNext }: { app: ApplicationView; onChange(app: ApplicationView): void; onBack(): void; onNext(): void }) {
  const toast = useToast();
  const missing = app.documents.filter((d) => d.status === 'missing');
  const upload = async (type: DocumentType, file: File | undefined) => {
    if (!file) return;
    try {
      onChange(await loans.upload(type, file));
    } catch (e) {
      toast({ tone: 'error', title: 'Upload failed', body: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <div className="space-y-5" data-testid="documents-step">
      <p className="text-sm text-muted">Upload what is missing. Documents the bank already has are marked on file.</p>
      <ul className="divide-y divide-line rounded-xl bg-white">
        {app.documents.map((d) => (
          <li key={d.type} className="flex items-center justify-between gap-4 px-4 py-3" data-testid={`doc-${d.type}`} data-status={d.status}>
            <div>
              <div className="font-semibold">{d.label}</div>
              <div className={`text-xs ${d.status === 'missing' ? 'font-semibold text-red-dark' : 'text-muted'}`}>
                {d.status === 'on_file' ? 'On file at the bank' : d.status === 'uploaded' ? `Uploaded: ${d.file_name}` : 'Missing'}
              </div>
            </div>
            {d.status === 'on_file' ? (
              <span className="rounded-full bg-green/12 px-2.5 py-0.5 text-xs font-bold text-green">On file</span>
            ) : (
              <label className={`${buttonClass.secondary} cursor-pointer`}>
                {d.status === 'missing' ? 'Upload' : 'Replace'}
                <input type="file" className="sr-only" data-testid={`upload-${d.type}`} onChange={(e) => upload(d.type, e.target.files?.[0])} />
              </label>
            )}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3">
        <button type="button" className={buttonClass.secondary} onClick={onBack}>
          Back
        </button>
        <button type="button" className={buttonClass.primary} disabled={missing.length > 0} onClick={onNext} data-testid="to-review">
          Continue to review
        </button>
        {missing.length > 0 && <span className="text-sm text-muted">{missing.length} missing</span>}
      </div>
    </div>
  );
}

function Row({ label, value, testId }: { label: string; value: React.ReactNode; testId?: string }) {
  return (
    <div className="flex justify-between gap-6 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular text-right font-semibold" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

function AssistantChip({ show }: { show: boolean }) {
  return show ? <span className="ml-2 rounded-full bg-blue/10 px-2 py-0.5 text-[11px] font-bold text-blue">Filled in by your assistant</span> : null;
}

/** The full offer and Sign and submit: the customer's button, with the mock SCA. Never a tool. */
function ReviewStep({ app, onBack, onSubmitted }: { app: ApplicationView; onBack(): void; onSubmitted(app: ApplicationView): void }) {
  const offer = app.offer!;
  const personal = app.personal!;
  const income = app.income!;
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState('');
  const [phoneCode, setPhoneCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const by = (step: number) => app.filled_by_assistant.includes(step);

  useEffect(() => {
    if (phoneCode) document.getElementById('sca-code')?.focus();
  }, [phoneCode]);

  const open = async () => {
    setError(null);
    setCode('');
    dialog.current?.showModal();
    try {
      setPhoneCode((await loans.requestCode()).code);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-6" data-testid="review-step">
      <div className="grid grid-cols-2 gap-6">
        <section>
          <h3 className="text-base">
            Your offer <AssistantChip show={by(1)} />
          </h3>
          <dl className="mt-2">
            <Row label="Product" value={offer.product_name} />
            <Row label="Amount" value={huf(offer.amount)} testId="review-amount" />
            <Row label="Term" value={`${offer.term_months} months`} />
            <Row label="Monthly installment" value={huf(offer.monthly_installment)} testId="review-installment" />
            <Row label="Interest rate (fixed)" value={`${offer.nominal_rate_pct.toFixed(1)}%`} />
            <Row label="APR (THM)" value={`${offer.apr_pct.toFixed(1)}%`} />
            <Row label="Disbursement fee" value={huf(offer.fee)} />
            <Row label="Total repayable" value={huf(offer.total_repayable)} />
            <Row label="Total cost of the loan" value={huf(offer.total_cost)} />
          </dl>
        </section>
        <section className="space-y-5">
          <div>
            <h3 className="text-base">
              Personal details <AssistantChip show={by(2)} />
            </h3>
            <dl className="mt-2">
              <Row label="Name" value={personal.full_name} />
              <Row label="Date of birth" value={personal.date_of_birth} />
              <Row label="Address" value={personal.address} />
              <Row label="Phone" value={personal.phone} />
              <Row label="Email" value={personal.email} />
            </dl>
          </div>
          <div>
            <h3 className="text-base">
              Income <AssistantChip show={by(3)} />
            </h3>
            <dl className="mt-2">
              <Row label="Employer" value={income.employer} />
              <Row label="Employment" value={EMPLOYMENT_LABELS[income.employment_type]} />
              <Row label="Net monthly income" value={huf(income.net_monthly_income)} />
              <Row label="Existing repayments" value={`${huf(income.monthly_obligations)} / month`} />
            </dl>
          </div>
          <div>
            <h3 className="text-base">Documents</h3>
            <p className="mt-2 text-sm text-muted">{app.documents.map((d) => d.label).join(' · ')}</p>
          </div>
        </section>
      </div>

      <div className="flex items-center gap-3 border-t border-line pt-5">
        <button type="button" className={buttonClass.secondary} onClick={onBack}>
          Back
        </button>
        <button type="button" className={buttonClass.primary} onClick={open} data-testid="sign-and-submit">
          Sign and submit
        </button>
        <span className="text-sm text-muted">You sign with a code sent to your phone. Your assistant cannot do this step.</span>
      </div>

      <dialog ref={dialog} className="m-auto w-[440px] rounded-2xl bg-canvas p-0 backdrop:bg-navy/60" onClose={() => setPhoneCode(null)}>
        <form
          className="p-7"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const result = await loans.submit(code.trim());
              dialog.current?.close();
              toast({ tone: 'success', title: `Application ${result.id} submitted`, body: result.message });
              onSubmitted(result);
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2 className="text-xl">Sign your application</h2>
          <p className="mt-1 text-sm text-muted">
            Enter the 6-digit code we sent to your phone to sign and submit {offer.product_name.toLowerCase()} application {app.id}.
          </p>
          <div className="mt-5 rounded-xl bg-navy p-4 text-white" data-testid="mock-phone">
            <div className="text-[11px] font-semibold tracking-wide text-white/50 uppercase">Phone notification · demo</div>
            <div className="mt-1 text-sm">
              Online banking (demo): your code to sign loan application {app.id} is{' '}
              <span className="tabular font-mono text-base font-bold tracking-widest" data-testid="sca-code-hint">
                {phoneCode ?? '······'}
              </span>
            </div>
          </div>
          <label className="mt-5 block">
            <span className="mb-1.5 block text-sm font-semibold">One-time code</span>
            <input
              id="sca-code"
              className={`${inputClass} tabular text-center font-mono text-xl tracking-[0.5em]`}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              required
            />
          </label>
          {error && (
            <p className="mt-3 text-sm font-semibold text-red-dark" role="alert">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" className={buttonClass.secondary} onClick={() => dialog.current?.close()}>
              Back
            </button>
            <button type="submit" className={buttonClass.primary} disabled={busy || code.length !== 6} data-testid="sign-confirm">
              Sign and submit
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

function Submitted({ app, onNew }: { app: ApplicationView; onNew(): void }) {
  const offer = app.offer!;
  return (
    <Panel className="max-w-2xl" title="Application submitted">
      <div data-testid="submitted" className="space-y-3 text-[15px]">
        <p>
          Application <strong>{app.id}</strong> for a {offer.product_name.toLowerCase()} of <strong>{huf(offer.amount)}</strong> over {offer.term_months} months (
          {huf(offer.monthly_installment)} a month) is signed and submitted.
        </p>
        <p className="text-muted">We will let you know the decision within one working day.</p>
        <button type="button" className={buttonClass.secondary} onClick={onNew}>
          Start a new application
        </button>
      </div>
    </Panel>
  );
}
