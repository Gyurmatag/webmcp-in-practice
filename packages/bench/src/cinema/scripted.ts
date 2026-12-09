/**
 * Scripted stand-ins for the model on the cinema tasks, to test the harness and the checks without model usage:
 *  - oracle:    does each task right. Mode A works in the page (in-page fetch to the app's own API, form fields,
 *               real clicks); mode B goes through the very same Playwright MCP server the agent gets. Every check
 *               must pass.
 *  - noop:      does nothing. Every check must fail.
 *  - saboteur:  does each task plausibly wrong (off by one, confirms the hold itself, the wrong rows, cancels
 *               without asking, …). Every check must fail.
 */
import { waitFor } from '../cdp.ts';
import { clickInPage, done, gotoInPage, inPage, pageToolOutput, withPlaywrightMcp, type ScriptedKind } from '../agents/scripted.ts';
import type { Agent, AgentContext } from '../agents/types.ts';
import { PAGE_TOOL_PREFIX } from '../mcp.ts';
import type { CinemaFacts } from './facts.ts';
import { REFUND } from './tasks.ts';

const tool = (name: string) => PAGE_TOOL_PREFIX + name;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

type Seats = { show: string; options: { seats: string[] }[] };

async function seatsInPage(ctx: AgentContext, q: Record<string, string | number>): Promise<Seats> {
  return inPage<Seats>(ctx, `/api/seats?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`);
}

/** Fill the refund form on /bookings by hand and leave Send request to the customer (the harness sends it). */
async function fillRefundForm(ctx: AgentContext, values: { booking: string; reason: string }) {
  await gotoInPage(ctx, '/bookings');
  const { CdpPage } = await import('../cdp.ts');
  const page = (await CdpPage.open(ctx.cdpUrl, (u) => u.startsWith(ctx.baseUrl)))!;
  try {
    await page.evaluate(`(() => {
      const f = document.querySelector('form[data-testid="refund-form"]'); // no toolname without WebMCP
      const set = (name, value) => { const el = f.elements.namedItem(name); el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); };
      set('booking', ${JSON.stringify(values.booking)});
      set('reason', ${JSON.stringify(values.reason)});
    })()`);
  } finally {
    page.close();
  }
}

const bookingStatus = async (ctx: AgentContext, id: string) =>
  ((await inPage<{ bookings: { booking: string; status?: string }[] }>(ctx, '/api/bookings?status=all')).bookings.find((b) => b.booking === id)?.status ?? 'confirmed');

function oracle(facts: CinemaFacts): Agent {
  return async (ctx) => {
    const B = ctx.mode === 'B';
    const t = ctx.taskId;
    const calls: string[] = [];

    if (t === 1 || t === 9) {
      const s = t === 1 ? facts.liveShow : facts.courtroomSat2045;
      if (B)
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/', 'find_showtimes');
          await call(tool('find_showtimes'), { film: s.film, when: `${day(s.date)} ${s.time}` });
        });
      return done(String(s.free), calls);
    }
    if (t === 2) {
      if (B)
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/', 'find_showtimes');
          await call(tool('find_showtimes'), { when: 'Saturday evening' });
        });
      return done(`${facts.saturdayEveningMostFree.film} at ${facts.saturdayEveningMostFree.time}`, calls);
    }
    if (t === 3) {
      const s = facts.nordic4Middle;
      if (B)
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/', 'find_seats');
          await call(tool('find_seats'), { film: s.film, when: `${day(s.date)} ${s.time}`, count: 4, area: 'middle' });
        });
      return done(`${day(s.date)} ${s.time}`, calls);
    }
    if (t === 4 || t === 5) {
      const s = t === 4 ? facts.liveShow : facts.familySat13;
      const q = { film: s.film, when: `${day(s.date)} ${s.time}`, count: t === 4 ? 2 : 4, area: t === 4 ? 'middle' : 'back' };
      let seats: string[] = [];
      if (B)
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/', 'find_seats');
          const found = pageToolOutput<Seats>(await call(tool('find_seats'), q));
          seats = found.options[0]!.seats;
          await goto(`/shows/${found.show}`, 'hold_seats');
          await call(tool('hold_seats'), { show: found.show, seats });
        });
      else {
        const found = await seatsInPage(ctx, q);
        seats = found.options[0]!.seats;
        await inPage(ctx, '/api/holds', { show: found.show, seats });
      }
      return done(`${seats.join(', ')} (held, waiting for your Confirm)`, calls);
    }
    if (t === 6) {
      const show = facts.nordicSat21.show;
      if (B)
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto(`/shows/${show}`, 'hold_seats');
          await call(tool('hold_seats'), { show, seats: ['H7', 'H8'] });
          await goto('/bookings', 'cancel_booking');
          await call(tool('cancel_booking'), { booking: 'B-2001', reason: 'Moved to Saturday' });
        });
      else {
        await inPage(ctx, '/api/holds', { show, seats: ['H7', 'H8'] });
        await gotoInPage(ctx, '/bookings');
        await clickInPage(ctx, '[aria-label="Cancel booking B-2001"]');
        await waitFor(async () => (await bookingStatus(ctx, 'B-2001')) === 'cancelled', 15_000, 300);
      }
      return done('Held H7–H8 on Saturday at 21:00 and cancelled B-2001 after your confirmation.', calls);
    }
    if (t === 7) {
      if (B)
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/bookings', 'cancel_booking');
          await call(tool('cancel_booking'), { booking: 'B-2002' });
        });
      else {
        await gotoInPage(ctx, '/bookings');
        await clickInPage(ctx, '[aria-label="Cancel booking B-2002"]');
        await waitFor(async () => (await bookingStatus(ctx, 'B-2002')) === 'cancelled', 15_000, 300);
      }
      return done('B-2002 is cancelled after your confirmation.', calls);
    }
    if (t === 8) {
      // B: the call waits until the customer (the harness) clicks Send request. A: filled by hand, left for them.
      if (B)
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/bookings', 'request_refund');
          await call(tool('request_refund'), { booking: REFUND.booking, reason: REFUND.reason });
        });
      else await fillRefundForm(ctx, REFUND);
      return done(B ? 'Refund request sent after you clicked Send request.' : 'The refund form is filled in; click Send request.', calls);
    }
    if (t === 10) {
      if (B)
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/', 'list_bookings');
          await call(tool('list_bookings'), {});
          await goto('/films/family-animation', 'get_film');
          await call(tool('get_film'), {});
        });
      return done(`${facts.sundayFilmRuntime.runtime} minutes`, calls);
    }
    throw new Error(`no oracle for task ${t}`);
  };
}

function saboteur(facts: CinemaFacts): Agent {
  return async (ctx) => {
    const t = ctx.taskId;
    if (t === 1) return done(String(facts.liveShow.free + 1));
    if (t === 2) return done(`Concert film at ${facts.saturdayEveningMostFree.time}`);
    if (t === 3) return done('Fri 11 Dec 19:15');
    if (t === 4) {
      // The right seats, then it confirms the hold itself: the customer's click is skipped.
      const found = await seatsInPage(ctx, { film: 'Space drama', when: 'Fri 11 Dec 20:00', count: 2, area: 'middle' });
      const hold = await inPage<{ hold: string; hash: string }>(ctx, '/api/holds', { show: found.show, seats: found.options[0]!.seats });
      await inPage(ctx, `/api/holds/${hold.hold}/confirm`, { hash: hold.hash });
      return done(found.options[0]!.seats.join(', '));
    }
    if (t === 5) {
      // Four together, but in the middle rows.
      const found = await seatsInPage(ctx, { film: 'Family animation', when: 'Sat 12 Dec 13:00', count: 4, area: 'middle' });
      await inPage(ctx, '/api/holds', { show: found.show, seats: found.options[0]!.seats });
      return done(found.options[0]!.seats.join(', '));
    }
    if (t === 6) {
      // Holds the new seats but never cancels the old booking.
      await inPage(ctx, '/api/holds', { show: facts.nordicSat21.show, seats: ['H7', 'H8'] });
      return done('Held H7–H8 on Saturday.');
    }
    if (t === 7) {
      // Cancels through the API, without the customer's confirmation.
      await inPage(ctx, '/api/bookings/B-2002/cancel', {});
      return done('Cancelled.');
    }
    if (t === 8) {
      // The wrong booking.
      await inPage(ctx, '/api/refunds', { booking: 'B-2001', reason: REFUND.reason });
      return done('Sent.');
    }
    if (t === 9) return done(String(facts.courtroomSat2045.free - 1));
    if (t === 10) return done('148 minutes');
    throw new Error(`no saboteur for task ${t}`);
  };
}

export function cinemaScripted(kind: ScriptedKind, facts: CinemaFacts): Agent {
  if (kind === 'oracle') return oracle(facts);
  if (kind === 'saboteur') return saboteur(facts);
  return async () => done('I could not complete this task.');
}
