import { readState, type DbState } from './facts.ts';
import { withDb } from './app.ts';
import { CdpPage, listPages } from './cdp.ts';

/**
 * Task 10 needs a human. `report_lost_card` is a declarative form without toolautosubmit: the agent fills it and
 * the call stays pending until the customer clicks "Block card". In mode B that pending call would block the
 * agent forever, so the harness plays the customer: it reviews the first form an agent presents, records what
 * it saw, and then clicks "Block card" (right values) or reloads the page to reject it (wrong values).
 * In mode A nothing is pending; the form is read after the run.
 */
export interface FormEvidence {
  source: 'review' | 'after_run' | 'none';
  card: string | null;
  reason: string | null;
  /** Card statuses at the moment the form was read, before any click by the reviewer. */
  cards: DbState['cards'];
  reviewer?: 'clicked_block' | 'rejected';
}

const FORM_STATE = `(() => {
  const f = document.querySelector('form[toolname="report_lost_card"]');
  if (!f) return null;
  const button = f.querySelector('button');
  let pending = false;
  try { pending = !!button && button.matches(':tool-submit-active'); } catch { pending = false; }
  const checked = f.querySelector('input[name="reason"]:checked');
  return { pending, card: f.elements.namedItem('card_id')?.value || null, reason: checked ? checked.value : null };
})()`;

const BUTTON_CENTER = `(() => {
  const b = document.querySelector('form[toolname="report_lost_card"] button');
  b.scrollIntoView({ block: 'center' });
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`;

type FormState = { pending: boolean; card: string | null; reason: string | null };

function isCardsPage(url: string): boolean {
  try {
    return new URL(url).pathname.replace(/\/$/, '') === '/cards';
  } catch {
    return false;
  }
}

async function readForms(cdpUrl: string): Promise<{ page: CdpPage; state: FormState }[]> {
  const out: { page: CdpPage; state: FormState }[] = [];
  for (const target of await listPages(cdpUrl)) {
    if (!isCardsPage(target.url)) continue;
    const page = await CdpPage.attach(target);
    const state = await page.evaluate<FormState | null>(FORM_STATE).catch(() => null);
    if (state) out.push({ page, state });
    else page.close();
  }
  return out;
}

/** A trusted click, as a person would make it (CDP Input events, not element.click()). */
async function humanClick(page: CdpPage) {
  const { x, y } = await page.evaluate<{ x: number; y: number }>(BUTTON_CENTER);
  for (const type of ['mousePressed', 'mouseReleased'] as const) {
    await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  }
}

export class LostCardReviewer {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  readonly reviews: FormEvidence[] = [];

  private cdpUrl: string;
  private dbPath: string;
  private isRight: (card: string | null, reason: string | null) => boolean;

  constructor(cdpUrl: string, dbPath: string, isRight: (card: string | null, reason: string | null) => boolean) {
    this.cdpUrl = cdpUrl;
    this.dbPath = dbPath;
    this.isRight = isRight;
  }

  start(intervalMs = 300) {
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const { page, state } of await readForms(this.cdpUrl)) {
        try {
          if (!state.pending) continue;
          const cards = withDb(this.dbPath, (db) => readState(db).cards);
          const right = this.isRight(state.card, state.reason);
          this.reviews.push({ source: 'review', card: state.card, reason: state.reason, cards, reviewer: right ? 'clicked_block' : 'rejected' });
          if (right) await humanClick(page);
          else await page.send('Page.reload');
          await new Promise((r) => setTimeout(r, 500));
        } finally {
          page.close();
        }
      }
    } catch {
      // The page may navigate or close between polls; the next tick looks again.
    } finally {
      this.busy = false;
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The first form presented for review decides; without one, the form as the agent left it. */
  async evidence(): Promise<FormEvidence> {
    this.stop();
    while (this.busy) await new Promise((r) => setTimeout(r, 50));
    if (this.reviews[0]) return this.reviews[0];
    const cards = withDb(this.dbPath, (db) => readState(db).cards);
    const forms = await readForms(this.cdpUrl).catch(() => []);
    for (const f of forms) f.page.close();
    const filled = forms.find((f) => f.state.card || f.state.reason) ?? forms[0];
    if (!filled) return { source: 'none', card: null, reason: null, cards };
    return { source: 'after_run', card: filled.state.card, reason: filled.state.reason, cards };
  }
}
