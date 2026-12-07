import 'server-only';
import { APP_TODAY } from '@/domain/dates';
import {
  DOCUMENT_LABELS,
  EMPLOYMENT_LABELS,
  PRODUCTS,
  eligibility,
  loanProblems,
  productForPurpose,
  quote,
  requiredDocuments,
  type ApplicationView,
  type DocumentStatus,
  type DocumentType,
  type EmploymentType,
  type IncomeDetails,
  type PersonalDetails,
  type ProductId,
  type Purpose,
  type Quote,
} from '@/domain/loans';
import { formatAmount } from '@/domain/money';
import type { CompareInput, DocumentUploadInput, EligibilityInput, IncomeDetailsInput, LoanDetailsInput, PersonalDetailsInput, QuoteInput } from '@/domain/schemas';
import { getDb } from '../db';
import { conflict, invalid, notFound } from '../errors';

/**
 * The loan application (/loans/apply). One service for the wizard, the API and every WebMCP tool:
 * the tools only read (quote, compare, eligibility, missing documents); the step forms save what the
 * customer confirmed with Next; only the customer's Sign and submit (with the SCA code) submits.
 */

interface ProfileRow {
  full_name: string;
  date_of_birth: string;
  address: string;
  phone: string;
  email: string;
  employer: string;
  employment_type: EmploymentType;
  employed_since: string;
  net_monthly_income: number;
  monthly_obligations: number;
  documents_on_file: string;
}

interface ApplicationRow {
  id: string;
  user_id: string;
  status: 'draft' | 'submitted';
  step: number;
  purpose: Purpose | null;
  product: ProductId | null;
  amount: number | null;
  term_months: number | null;
  personal: string | null;
  income: string | null;
  filled_by: string;
  sca_code: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
}

type Personal = PersonalDetails;
type Income = IncomeDetails;

const now = () => new Date().toISOString();

async function profile(userId: string): Promise<ProfileRow> {
  const row = await getDb().first<ProfileRow>('SELECT * FROM customer_profiles WHERE user_id = ?', userId);
  if (!row) throw notFound('No customer profile.');
  return row;
}

const personalOf = (p: ProfileRow): Personal => ({ full_name: p.full_name, date_of_birth: p.date_of_birth, address: p.address, phone: p.phone, email: p.email });
const incomeOf = (p: ProfileRow): Income => ({
  employer: p.employer,
  employment_type: p.employment_type,
  net_monthly_income: p.net_monthly_income,
  monthly_obligations: p.monthly_obligations,
});

const latestRow = (userId: string) =>
  getDb().first<ApplicationRow>('SELECT * FROM loan_applications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1', userId);

const nextId = async () => `LA-${1001 + (await getDb().first<{ n: number }>('SELECT COUNT(*) AS n FROM loan_applications'))!.n}`;

/** An empty application that is not stored yet: reading (the page, the read-only tools) never writes. */
async function blankRow(userId: string): Promise<ApplicationRow> {
  const at = now();
  return { id: await nextId(), user_id: userId, status: 'draft', step: 1, purpose: null, product: null, amount: null, term_months: null, personal: null, income: null, filled_by: '{}', sca_code: null, created_at: at, updated_at: at, submitted_at: null };
}

/** The customer's current application, for reading: the latest one, or an empty one (not stored). */
async function currentRow(userId: string): Promise<ApplicationRow> {
  return (await latestRow(userId)) ?? blankRow(userId);
}

/** Stored when the customer first saves a step (or starts a new application). */
async function createDraft(userId: string): Promise<ApplicationRow> {
  const db = getDb();
  const id = await nextId();
  const at = now();
  await db.run("INSERT INTO loan_applications (id, user_id, status, step, created_at, updated_at) VALUES (?, ?, 'draft', 1, ?, ?)", id, userId, at, at);
  return (await db.first<ApplicationRow>('SELECT * FROM loan_applications WHERE id = ?', id))!;
}

async function documentsOf(row: ApplicationRow, p: ProfileRow): Promise<DocumentStatus[]> {
  if (!row.product) return [];
  const income = row.income ? (JSON.parse(row.income) as Income) : null;
  const uploaded = await getDb().all<{ doc_type: DocumentType; file_name: string }>('SELECT doc_type, file_name FROM loan_documents WHERE application_id = ? ORDER BY id', row.id);
  const onFile = p.documents_on_file.split(',');
  return requiredDocuments(row.product, income?.employment_type ?? p.employment_type).map((type) => {
    const up = uploaded.filter((u) => u.doc_type === type).at(-1);
    if (onFile.includes(type)) return { type, label: DOCUMENT_LABELS[type], status: 'on_file' as const };
    if (up) return { type, label: DOCUMENT_LABELS[type], status: 'uploaded' as const, file_name: up.file_name };
    return { type, label: DOCUMENT_LABELS[type], status: 'missing' as const };
  });
}

async function view(row: ApplicationRow): Promise<ApplicationView> {
  const p = await profile(row.user_id);
  return {
    id: row.id,
    status: row.status,
    step: row.step,
    purpose: row.purpose,
    offer: row.product && row.amount && row.term_months ? quote(row.product, row.amount, row.term_months) : null,
    personal: row.personal ? (JSON.parse(row.personal) as Personal) : null,
    income: row.income ? (JSON.parse(row.income) as Income) : null,
    prefill: { personal: personalOf(p), income: incomeOf(p) },
    documents: await documentsOf(row, p),
    filled_by_assistant: Object.entries(JSON.parse(row.filled_by) as Record<string, string>)
      .filter(([, who]) => who === 'assistant')
      .map(([step]) => Number(step)),
    submitted_at: row.submitted_at,
  };
}

export async function getApplication(userId: string): Promise<ApplicationView> {
  return view(await currentRow(userId));
}

// ---------- Read-only: the tools' services ----------

function checkedQuote(product: ProductId, amount: number, termMonths: number): Quote {
  const problems = loanProblems(product, amount, termMonths);
  if (problems.length) throw invalid(`${problems.join('. ')}.`);
  return quote(product, amount, termMonths);
}

export async function calculateInstallment(_userId: string, input: QuoteInput): Promise<Quote> {
  return checkedQuote(input.product, input.amount, input.term_months);
}

export async function compareOffers(_userId: string, input: CompareInput) {
  const offers = (['car', 'personal'] as const).map((id) => {
    const problems = loanProblems(id, input.amount, input.term_months);
    return problems.length
      ? { product: id, product_name: PRODUCTS[id].name, available: false, reason: problems.join('. ') }
      : { ...quote(id, input.amount, input.term_months), available: true, for: PRODUCTS[id].summary };
  });
  const priced = offers.filter((o): o is Quote & { available: true; for: string } => o.available);
  const cheapest = priced.sort((a, b) => a.total_cost - b.total_cost)[0];
  return {
    amount: input.amount,
    term_months: input.term_months,
    offers,
    ...(cheapest ? { lowest_total_cost: cheapest.product_name } : {}),
    note: 'The car loan is only for buying a car and needs the purchase contract or a dealer quote.',
  };
}

export async function checkEligibility(userId: string, input: EligibilityInput) {
  const row = await currentRow(userId);
  const product = input.product ?? row.product;
  const amount = input.amount ?? row.amount;
  const term = input.term_months ?? row.term_months;
  if (!product || !amount || !term)
    throw invalid('Give amount, term_months and product (e.g. 3000000, 48, "car"), or fill in step 1 of the application first.');
  const q = checkedQuote(product, amount, term);
  const p = await profile(userId);
  const fromApplication = row.income ? (JSON.parse(row.income) as Income) : null;
  const income = fromApplication ?? incomeOf(p);
  const result = eligibility(q, { date_of_birth: p.date_of_birth, employment_type: income.employment_type, employed_since: p.employed_since, net_monthly_income: income.net_monthly_income, monthly_obligations: income.monthly_obligations }, APP_TODAY);
  return {
    product: q.product_name,
    amount: q.amount,
    term_months: q.term_months,
    monthly_installment: q.monthly_installment,
    ...result,
    based_on: fromApplication ? 'income details in the application' : "the customer's profile at the bank",
    finances_used: {
      employment: EMPLOYMENT_LABELS[income.employment_type],
      net_monthly_income: income.net_monthly_income,
      monthly_obligations: income.monthly_obligations,
    },
    note: 'A soft check on the bank’s own data, not a credit decision. Nothing is recorded.',
  };
}

export async function missingDocuments(userId: string) {
  const app = await view(await currentRow(userId));
  if (!app.offer) throw invalid('No loan chosen yet: fill in step 1 (amount, term and purpose) first, then ask again.');
  const missing = app.documents.filter((d) => d.status === 'missing');
  return {
    application: app.id,
    product: app.offer.product_name,
    required: app.documents.map((d) => ({ document: d.label, status: d.status.replace('_', ' ') })),
    missing: missing.map((d) => d.label),
    next: missing.length
      ? 'The customer uploads these on step 4 (Documents); an assistant cannot upload files.'
      : 'Nothing is missing. The customer can go on to Review and sign.',
  };
}

// ---------- The wizard: saved when the customer clicks Next ----------

async function draft(userId: string): Promise<ApplicationRow> {
  const row = (await latestRow(userId)) ?? (await createDraft(userId));
  if (row.status !== 'draft') throw conflict(`Application ${row.id} is already submitted. Start a new application to apply again.`);
  return row;
}

async function update(row: ApplicationRow, set: Record<string, string | number | null>, step: number, filled?: { step: number; agent: boolean }) {
  const filledBy = JSON.parse(row.filled_by) as Record<string, string>;
  if (filled) filledBy[filled.step] = filled.agent ? 'assistant' : 'customer';
  const cols = Object.keys(set);
  await getDb().run(
    `UPDATE loan_applications SET ${cols.map((c) => `${c} = ?`).join(', ')}${cols.length ? ', ' : ''}step = ?, filled_by = ?, updated_at = ? WHERE id = ?`,
    ...cols.map((c) => set[c]!),
    step,
    JSON.stringify(filledBy),
    now(),
    row.id,
  );
  return view((await getDb().first<ApplicationRow>('SELECT * FROM loan_applications WHERE id = ?', row.id))!);
}

export async function saveLoanDetails(userId: string, input: LoanDetailsInput, initiator: 'agent' | 'ui') {
  const row = await draft(userId);
  const product = productForPurpose(input.purpose);
  checkedQuote(product, input.amount, input.term_months);
  return update(row, { purpose: input.purpose, product, amount: input.amount, term_months: input.term_months }, 2, { step: 1, agent: initiator === 'agent' });
}

export async function savePersonalDetails(userId: string, input: PersonalDetailsInput, initiator: 'agent' | 'ui') {
  const row = await draft(userId);
  if (!row.product) throw conflict('Fill in step 1 (amount, term and purpose) first.');
  // Born on or before this day 18 years ago (ISO dates compare as strings)
  const adultBy = `${Number(APP_TODAY.slice(0, 4)) - 18}${APP_TODAY.slice(4)}`;
  if (input.date_of_birth > adultBy) throw invalid(`date_of_birth: the applicant must be at least 18, got ${input.date_of_birth}.`);
  return update(row, { personal: JSON.stringify(input) }, 3, { step: 2, agent: initiator === 'agent' });
}

export async function saveIncomeDetails(userId: string, input: IncomeDetailsInput, initiator: 'agent' | 'ui') {
  const row = await draft(userId);
  if (!row.personal) throw conflict('Fill in step 2 (personal details) first.');
  return update(row, { income: JSON.stringify(input) }, 4, { step: 3, agent: initiator === 'agent' });
}

export async function uploadDocument(userId: string, input: DocumentUploadInput) {
  const row = await draft(userId);
  const app = await view(row);
  const doc = app.documents.find((d) => d.type === input.doc_type);
  if (!doc) throw invalid(`${DOCUMENT_LABELS[input.doc_type]} is not needed for this application.`);
  if (doc.status === 'on_file') throw conflict(`${doc.label} is already on file at the bank.`);
  await getDb().run('INSERT INTO loan_documents (application_id, doc_type, file_name, size, uploaded_at) VALUES (?, ?, ?, ?, ?)', row.id, input.doc_type, input.file_name, input.size, now());
  return update(row, {}, row.step);
}

/** Back to an earlier step, or on to one whose earlier steps are complete. */
export async function goToStep(userId: string, step: number) {
  const row = await draft(userId);
  const app = await view(row);
  // done[k]: step k is complete (k = 1…4); going to step s needs steps 1…s-1
  const done = [true, !!app.offer, !!app.personal, !!app.income, app.documents.length > 0 && app.documents.every((d) => d.status !== 'missing')];
  const blocked = done.slice(1, step).findIndex((ok) => !ok) + 1;
  if (blocked > 0) throw conflict(blocked === 4 ? 'Upload the missing documents first.' : `Complete step ${blocked} first.`);
  return update(row, {}, step);
}

// ---------- Sign and submit: the customer's button, with the mock SCA. Never a tool. ----------

function scaCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function requestSignCode(userId: string): Promise<{ code: string }> {
  const row = await draft(userId);
  const app = await view(row);
  if (row.step !== 5 || !app.offer || !app.personal || !app.income || app.documents.some((d) => d.status === 'missing'))
    throw conflict('Complete every step and open Review and sign first.');
  const code = scaCode();
  await getDb().run('UPDATE loan_applications SET sca_code = ? WHERE id = ?', code, row.id);
  return { code };
}

export async function submitApplication(userId: string, code: string) {
  const row = await draft(userId);
  if (!row.sca_code) throw conflict('Request a code with Sign and submit first.');
  if (code !== row.sca_code) throw invalid('The code does not match. Check the 6-digit code on your phone.');
  const at = now();
  await getDb().run("UPDATE loan_applications SET status = 'submitted', submitted_at = ?, sca_code = NULL, updated_at = ? WHERE id = ?", at, at, row.id);
  const app = await view((await getDb().first<ApplicationRow>('SELECT * FROM loan_applications WHERE id = ?', row.id))!);
  return { ...app, message: `Application ${app.id} is submitted: ${app.offer!.product_name}, ${formatAmount(app.offer!.amount, 'HUF')} over ${app.offer!.term_months} months.` };
}

export async function startNewApplication(userId: string) {
  const row = await currentRow(userId);
  if (row.status === 'draft') return view(row);
  return view(await createDraft(userId));
}

/** For the test and benchmark probe (/api/dev/state). */
export async function loanState(userId: string) {
  const db = getDb();
  const rows = await db.all<ApplicationRow>('SELECT * FROM loan_applications WHERE user_id = ? ORDER BY created_at, id', userId);
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      status: r.status,
      step: r.step,
      product: r.product,
      amount: r.amount,
      term_months: r.term_months,
      personal: r.personal ? (JSON.parse(r.personal) as Personal) : null,
      income: r.income ? (JSON.parse(r.income) as Income) : null,
      filled_by: JSON.parse(r.filled_by) as Record<string, string>,
      documents: await db.all<{ doc_type: string; file_name: string }>('SELECT doc_type, file_name FROM loan_documents WHERE application_id = ? ORDER BY id', r.id),
      submitted_at: r.submitted_at,
    })),
  );
}
