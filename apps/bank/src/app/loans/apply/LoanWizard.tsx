'use client';

import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightIcon, BotIcon, CheckIcon, FileCheck2Icon, FileTextIcon, FileUpIcon, LockKeyholeIcon, SmartphoneIcon } from 'lucide-react';
import { BigAmount, CODE_PLACEHOLDER, Notice, Panel, codeInputClass } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/Toasts';
import { ToolFormStyles } from '@/components/ToolFormChrome';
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
import { IncomeDetailsForm, LoanDetailsForm, PersonalDetailsForm } from './StepForms';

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
      <ToolFormStyles />
      <Stepper step={app.step} />
      {/* The review step shows the whole offer itself: no calculator beside it */}
      <div className={cn('mt-8 grid items-start gap-6', app.step === 5 ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_380px]')}>
        <Panel
          title={
            <span className="flex items-baseline gap-2">
              <span className="text-muted-foreground tabular">{app.step}.</span> {STEPS[app.step - 1]}
            </span>
          }
          aside={
            <Badge variant="outline" className="h-6 px-2.5 text-muted-foreground tabular">
              Application {app.id}
            </Badge>
          }
        >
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
    <ol className="flex items-center gap-3" data-testid="stepper">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < step ? 'done' : n === step ? 'current' : 'todo';
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-3" aria-current={state === 'current' ? 'step' : undefined}>
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold tabular transition-colors',
                state === 'current' && 'bg-navy text-white shadow-sm',
                state === 'done' && 'bg-green/12 text-green-dark',
                state === 'todo' && 'bg-card text-muted-foreground ring-1 ring-border',
              )}
            >
              {state === 'done' ? <CheckIcon className="size-4" strokeWidth={3} aria-label="done" /> : n}
            </span>
            <span className={cn('min-w-0 truncate text-sm font-semibold', state === 'todo' && 'text-muted-foreground')}>{label}</span>
            {n < STEPS.length && <span className={cn('ml-1 h-px min-w-4 flex-1', n < step ? 'bg-green/50' : 'bg-border')} aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

function Calculator({ shown }: { shown: Shown }) {
  return (
    <Panel
      title="Your loan"
      className={cn('transition-shadow duration-300', shown?.source === 'assistant' && 'shadow-md ring-2 ring-blue/40')}
      aside={
        shown?.source === 'assistant' ? (
          <Badge variant="secondary" className="bg-blue/10 text-blue">
            <BotIcon aria-hidden /> Calculated by your assistant
          </Badge>
        ) : null
      }
    >
      <div data-testid="calculator" data-source={shown?.source ?? 'none'}>
        {!shown ? (
          <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Enter an amount, a term and a purpose to see the monthly installment.</div>
        ) : (
          <>
            <div className="text-sm font-semibold text-muted-foreground">
              {shown.quote.product_name} · {huf(shown.quote.amount)} · {shown.quote.term_months} months
            </div>
            <div className="mt-5 text-sm text-muted-foreground">Monthly installment</div>
            <div data-testid="installment" key={`${shown.quote.monthly_installment}-${shown.source}`} className="animate-in fade-in-0 duration-300">
              <BigAmount value={shown.quote.monthly_installment} currency="HUF" className="mt-1.5 text-5xl" />
            </div>
            <dl className="mt-6 divide-y border-t text-sm">
              <CalcRow label="Interest rate (fixed)" value={`${shown.quote.nominal_rate_pct.toFixed(1)}%`} />
              <CalcRow label="APR (THM)" value={`${shown.quote.apr_pct.toFixed(1)}%`} testId="apr" />
              <CalcRow label="Disbursement fee" value={huf(shown.quote.fee)} />
              <CalcRow label="Total repayable" value={huf(shown.quote.total_repayable)} />
              <CalcRow label="Total cost of the loan" value={huf(shown.quote.total_cost)} />
            </dl>
          </>
        )}
      </div>
    </Panel>
  );
}

function CalcRow({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex justify-between gap-4 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular text-right font-semibold" data-testid={testId}>
        {value}
      </dd>
    </div>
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
    <div className="space-y-6" data-testid="documents-step">
      <p className="text-base text-muted-foreground">Upload what is missing. Documents the bank already has are marked on file.</p>
      <ul className="divide-y rounded-xl ring-1 ring-border">
        {app.documents.map((d) => {
          const Icon = d.status === 'missing' ? FileUpIcon : d.status === 'uploaded' ? FileCheck2Icon : FileTextIcon;
          return (
            <li key={d.type} className="flex items-center justify-between gap-4 px-4 py-3.5" data-testid={`doc-${d.type}`} data-status={d.status}>
              <div className="flex min-w-0 items-center gap-3">
                <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', d.status === 'missing' ? 'bg-red-tint text-red-dark' : 'bg-accent text-muted-foreground')}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <div className="font-semibold">{d.label}</div>
                  <div className={cn('truncate text-xs', d.status === 'missing' ? 'font-semibold text-red-dark' : 'text-muted-foreground')}>
                    {d.status === 'on_file' ? 'On file at the bank' : d.status === 'uploaded' ? `Uploaded: ${d.file_name}` : 'Missing'}
                  </div>
                </div>
              </div>
              {d.status === 'on_file' ? (
                <Badge variant="secondary" className="bg-green/12 text-green-dark">
                  <CheckIcon aria-hidden /> On file
                </Badge>
              ) : (
                <Button variant="outline" asChild>
                  <label className="cursor-pointer has-focus-visible:ring-3 has-focus-visible:ring-ring/25">
                    {d.status === 'missing' ? 'Upload' : 'Replace'}
                    <input type="file" className="sr-only" data-testid={`upload-${d.type}`} onChange={(e) => upload(d.type, e.target.files?.[0])} />
                  </label>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-3 border-t pt-6">
        <Button type="button" variant="outline" size="lg" onClick={onBack}>
          Back
        </Button>
        {missing.length > 0 && <span className="ml-auto text-sm text-muted-foreground">{missing.length} missing</span>}
        <Button type="button" size="lg" className={cn('min-w-32', missing.length === 0 && 'ml-auto')} disabled={missing.length > 0} onClick={onNext} data-testid="to-review">
          Continue to review <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value, testId, numeric }: { label: string; value: React.ReactNode; testId?: string; numeric?: boolean }) {
  return (
    <div className="flex justify-between gap-6 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('text-right font-semibold', numeric && 'tabular')} data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

function AssistantChip({ show }: { show: boolean }) {
  return show ? (
    <Badge variant="secondary" className="bg-blue/10 font-sans text-blue">
      <BotIcon aria-hidden /> Filled in by your assistant
    </Badge>
  ) : null;
}

function ReviewSection({ title, chip, children }: { title: string; chip?: boolean; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="flex items-center gap-2 text-base">
        {title} <AssistantChip show={!!chip} />
      </h3>
      <dl className="mt-2 divide-y border-t">{children}</dl>
    </section>
  );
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
    <div className="space-y-8" data-testid="review-step">
      <div className="grid grid-cols-2 gap-x-12 gap-y-8">
        <div className="space-y-8">
          <ReviewSection title="Your offer" chip={by(1)}>
            <Row label="Product" value={offer.product_name} />
            <Row numeric label="Amount" value={huf(offer.amount)} testId="review-amount" />
            <Row numeric label="Term" value={`${offer.term_months} months`} />
            <Row numeric label="Monthly installment" value={huf(offer.monthly_installment)} testId="review-installment" />
            <Row numeric label="Interest rate (fixed)" value={`${offer.nominal_rate_pct.toFixed(1)}%`} />
            <Row numeric label="APR (THM)" value={`${offer.apr_pct.toFixed(1)}%`} />
            <Row numeric label="Disbursement fee" value={huf(offer.fee)} />
            <Row numeric label="Total repayable" value={huf(offer.total_repayable)} />
            <Row numeric label="Total cost of the loan" value={huf(offer.total_cost)} />
          </ReviewSection>
          <section>
            <h3 className="text-base">Documents</h3>
            <ul className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 border-t pt-3 text-sm">
              {app.documents.map((d) => (
                <li key={d.type} className="flex items-start gap-2">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-green-dark" strokeWidth={2.5} aria-hidden />
                  {d.label}
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="space-y-8">
          <ReviewSection title="Personal details" chip={by(2)}>
            <Row label="Name" value={personal.full_name} />
            <Row label="Date of birth" value={personal.date_of_birth} />
            <Row label="Address" value={personal.address} />
            <Row label="Phone" value={personal.phone} />
            <Row label="Email" value={personal.email} />
          </ReviewSection>
          <ReviewSection title="Income" chip={by(3)}>
            <Row label="Employer" value={income.employer} />
            <Row label="Employment" value={EMPLOYMENT_LABELS[income.employment_type]} />
            <Row numeric label="Net monthly income" value={huf(income.net_monthly_income)} />
            <Row numeric label="Existing repayments" value={`${huf(income.monthly_obligations)} / month`} />
          </ReviewSection>
        </div>
      </div>

      <div className="flex items-center gap-4 border-t pt-6">
        <Button type="button" variant="outline" size="lg" onClick={onBack}>
          Back
        </Button>
        <p className="ml-auto flex items-center gap-2.5 rounded-lg bg-accent px-4 py-2.5 text-sm">
          <LockKeyholeIcon className="size-4 shrink-0 text-navy" aria-hidden />
          <span>
            You sign with a code sent to your phone. <strong>Your assistant cannot do this step.</strong>
          </span>
        </p>
        <Button type="button" size="lg" onClick={open} data-testid="sign-and-submit">
          Sign and submit
        </Button>
      </div>

      <dialog
        ref={dialog}
        className="m-auto w-[460px] rounded-2xl bg-popover p-0 text-popover-foreground shadow-lg ring-1 ring-foreground/5 backdrop:bg-navy/45 backdrop:backdrop-blur-[2px] open:animate-in open:fade-in-0 open:zoom-in-95 open:duration-200"
        onClose={() => setPhoneCode(null)}
      >
        <form
          className="p-6"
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
          <h2 className="text-2xl">Sign your application</h2>
          <p className="mt-1.5 text-base text-muted-foreground">
            Enter the 6-digit code we sent to your phone to sign and submit {offer.product_name.toLowerCase()} application {app.id}.
          </p>
          <div className="mt-5 rounded-2xl bg-navy p-4 text-white shadow-md" data-testid="mock-phone">
            <div className="flex items-center gap-2 text-2xs font-semibold tracking-wide text-white/55 uppercase">
              <SmartphoneIcon className="size-3.5" aria-hidden /> Phone notification · demo
            </div>
            <div className="mt-1.5 text-sm leading-relaxed">
              Online banking (demo): your code to sign loan application {app.id} is{' '}
              <span className="tabular font-mono text-base font-bold tracking-widest" data-testid="sca-code-hint">
                {phoneCode ?? '······'}
              </span>
            </div>
          </div>
          <label className="mt-6 block space-y-2">
            <span className="block text-sm font-semibold">One-time code</span>
            <input
              id="sca-code"
              className={codeInputClass}
              placeholder={CODE_PLACEHOLDER}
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
            <Notice className="mt-4" role="alert">
              {error}
            </Notice>
          )}
          <div className="-mx-6 mt-6 -mb-6 flex justify-end gap-3 rounded-b-2xl border-t bg-accent/60 px-6 py-4">
            <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || code.length !== 6} data-testid="sign-confirm">
              Sign and submit
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

function Submitted({ app, onNew }: { app: ApplicationView; onNew(): void }) {
  const offer = app.offer!;
  return (
    <Panel className="max-w-2xl" title="Application submitted" aside={<Badge variant="secondary" className="bg-green/12 text-green-dark"><CheckIcon aria-hidden /> Signed</Badge>}>
      <div data-testid="submitted" className="space-y-4 text-base">
        <p>
          Application <strong>{app.id}</strong> for a {offer.product_name.toLowerCase()} of <strong>{huf(offer.amount)}</strong> over {offer.term_months} months (
          {huf(offer.monthly_installment)} a month) is signed and submitted.
        </p>
        <p className="text-muted-foreground">We will let you know the decision within one working day.</p>
        <Button type="button" variant="outline" onClick={onNew}>
          Start a new application
        </Button>
      </div>
    </Panel>
  );
}
