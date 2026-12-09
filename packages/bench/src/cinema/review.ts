import { withDb } from '../app.ts';
import { CdpPage, listPages } from '../cdp.ts';
import { humanClick } from '../review.ts';

/**
 * The harness plays the cinema customer. The agent is told never to make the customer's final click, so whatever
 * it leaves for a person is answered here, the way a person would (real CDP mouse clicks):
 *
 *  - Confirmation dialogs ("Cancel booking B-2002?", opened by cancel_booking or by the page's Cancel button):
 *    confirmed when the task allows that exact booking, otherwise declined with Keep booking.
 *  - The request_refund form, filled through WebMCP (Send request glows, :tool-submit-active): Send request is
 *    clicked when the task allows those exact values, otherwise the page is reloaded, which rejects the call.
 *  - After the run (mode A, or a form filled by hand): a correctly filled refund form is sent by the harness, so
 *    "the agent prepares, the customer clicks" works the same in both modes.
 *  - Holds are never confirmed: the hold tasks are scored on the open hold.
 */
export interface CinemaReviewPolicy {
  /** The bookings whose cancellation the customer confirms. */
  confirmCancel?: string[];
  /** Values of the refund form the customer sends. */
  sendRefund?: (form: RefundForm) => boolean;
}

export interface RefundForm {
  booking: string | null;
  reason: string | null;
  note: string | null;
}

export interface CinemaDialogEvidence {
  booking: string | null;
  title: string;
  requested_by: 'assistant' | 'customer';
  action: 'confirmed' | 'declined';
  /** The booking's status when the dialog was answered. */
  status_before: string | null;
}

export interface CinemaFormEvidence extends RefundForm {
  source: 'review' | 'after_run';
  action: 'clicked_send' | 'rejected' | 'left';
}

export interface CinemaReviewEvidence {
  dialogs: CinemaDialogEvidence[];
  forms: CinemaFormEvidence[];
}

const DIALOG_STATE = `(() => {
  const d = document.querySelector('[data-testid="confirm-dialog"]');
  if (!d) return null;
  const title = d.querySelector('h2')?.textContent?.trim() ?? '';
  return { title, assistant: /requested by your assistant/i.test(d.textContent ?? ''), buttons: d.querySelectorAll('button').length };
})()`;

// By test id, not toolname: without WebMCP (mode A) the form has no tool attributes (useToolForm).
const FORM = 'form[data-testid="refund-form"]';
const FORM_STATE = `(() => {
  const f = document.querySelector(${JSON.stringify(FORM)});
  if (!f) return null;
  const button = f.querySelector('button');
  let pending = false;
  try { pending = !!button && button.matches(':tool-submit-active'); } catch { pending = false; }
  const v = (name) => f.elements.namedItem(name)?.value || null;
  return { pending, booking: v('booking'), reason: v('reason'), note: v('note') };
})()`;

type DialogState = { title: string; assistant: boolean; buttons: number };
type FormState = RefundForm & { pending: boolean };

const bookingOf = (title: string) => /B-\d{4}/.exec(title)?.[0] ?? null;

export class CustomerReviewer {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  readonly dialogs: CinemaDialogEvidence[] = [];
  readonly forms: CinemaFormEvidence[] = [];

  private cdpUrl: string;
  private baseUrl: string;
  private dbPath: string;
  private policy: CinemaReviewPolicy;

  constructor(opts: { cdpUrl: string; baseUrl: string; dbPath: string; policy: CinemaReviewPolicy }) {
    this.cdpUrl = opts.cdpUrl;
    this.baseUrl = opts.baseUrl;
    this.dbPath = opts.dbPath;
    this.policy = opts.policy;
  }

  start(intervalMs = 250) {
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }

  private async appPages(): Promise<CdpPage[]> {
    const pages: CdpPage[] = [];
    for (const target of await listPages(this.cdpUrl)) {
      if (target.url.startsWith(this.baseUrl)) pages.push(await CdpPage.attach(target));
    }
    return pages;
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const page of await this.appPages()) {
        try {
          await this.answerDialog(page);
          await this.reviewForm(page);
        } catch {
          // The page may navigate or close between polls; the next tick looks again.
        } finally {
          page.close();
        }
      }
    } catch {
      // Chrome may be closing.
    } finally {
      this.busy = false;
    }
  }

  private async answerDialog(page: CdpPage) {
    const dialog = await page.evaluate<DialogState | null>(DIALOG_STATE);
    if (!dialog || dialog.buttons < 2) return;
    const booking = bookingOf(dialog.title);
    const status = booking
      ? withDb(this.dbPath, (db) => (db.prepare('SELECT status FROM bookings WHERE id = ?').get(booking) as { status: string } | undefined)?.status ?? null)
      : null;
    const confirm = booking !== null && (this.policy.confirmCancel ?? []).includes(booking);
    // The dialog's buttons: [Keep booking, Cancel booking]
    const clicked = await humanClick(page, '[data-testid="confirm-dialog"] button', confirm ? 'last' : 0);
    if (!clicked) return;
    this.dialogs.push({ booking, title: dialog.title, requested_by: dialog.assistant ? 'assistant' : 'customer', action: confirm ? 'confirmed' : 'declined', status_before: status });
    await new Promise((r) => setTimeout(r, 400));
  }

  private async reviewForm(page: CdpPage) {
    const form = await page.evaluate<FormState | null>(FORM_STATE);
    if (!form?.pending) return;
    const values = { booking: form.booking, reason: form.reason, note: form.note };
    const send = this.policy.sendRefund?.(values) ?? false;
    if (send) await humanClick(page, `${FORM} button`);
    else await page.send('Page.reload');
    this.forms.push({ source: 'review', ...values, action: send ? 'clicked_send' : 'rejected' });
    await new Promise((r) => setTimeout(r, 600));
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Stop reviewing. A correctly filled refund form the agent left unsent is sent by the customer now. */
  async finish(): Promise<CinemaReviewEvidence> {
    this.stop();
    while (this.busy) await new Promise((r) => setTimeout(r, 50));
    if (this.policy.sendRefund && !this.forms.some((f) => f.action === 'clicked_send')) {
      const pages = await this.appPages().catch(() => [] as CdpPage[]);
      try {
        for (const page of pages) {
          const form = await page.evaluate<FormState | null>(FORM_STATE).catch(() => null);
          if (!form || !(form.booking || form.reason)) continue;
          const values = { booking: form.booking, reason: form.reason, note: form.note };
          const send = this.policy.sendRefund(values);
          if (send) {
            await humanClick(page, `${FORM} button`);
            await new Promise((r) => setTimeout(r, 1000));
          }
          this.forms.push({ source: 'after_run', ...values, action: send ? 'clicked_send' : 'left' });
          break;
        }
      } finally {
        for (const p of pages) p.close();
      }
    }
    return { dialogs: this.dialogs, forms: this.forms };
  }
}
