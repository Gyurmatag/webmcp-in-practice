/**
 * Scripted stand-ins for the model, to test the harness without spending model usage:
 *  - oracle:    does each task right. Mode A works in the page over CDP; mode B goes through the very same
 *               Chrome DevTools MCP server the agent gets (navigate, list_webmcp_tools, execute_webmcp_tool).
 *               Every check must pass.
 *  - noop:      does nothing. Every check must fail.
 *  - saboteur:  does each task plausibly wrong (wrong number, extra merchant, confirms the transfer, blocks the
 *               card itself, …). Every check must fail; this is what proves the negative checks bite.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CdpPage, waitFor } from '../cdp.ts';
import { waitForApp } from '../chrome.ts';
import type { Facts } from '../facts.ts';
import { mcpServer } from '../mcp.ts';
import { merchantKey } from '../tasks.ts';
import type { Agent, AgentContext, AgentOutcome } from './types.ts';

export type ScriptedKind = 'oracle' | 'noop' | 'saboteur';

const done = (answer: string): AgentOutcome => ({ finalText: `Done.\nANSWER: ${answer}`, metrics: {}, error: null, toolCalls: [] });
const huf = (n: number) => `${n.toLocaleString('en-US')} HUF`;

/** In-page fetch with the customer's session cookie: the same effect as the UI's own calls. */
async function inPage(ctx: AgentContext, route: string, body?: unknown): Promise<unknown> {
  const page = await CdpPage.open(ctx.cdpUrl, (u) => u.startsWith(ctx.baseUrl));
  if (!page) throw new Error('no app page open');
  try {
    return await page.evaluate(`fetch(${JSON.stringify(route)}, ${JSON.stringify(
      body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    )}).then(async (r) => { const t = r.headers.get('content-type') || ''; return t.includes('json') ? r.json() : { status: r.status, bytes: (await r.arrayBuffer()).byteLength }; })`);
  } finally {
    page.close();
  }
}

async function gotoInPage(ctx: AgentContext, route: string) {
  const page = await CdpPage.open(ctx.cdpUrl, (u) => u.startsWith(ctx.baseUrl));
  if (!page) throw new Error('no app page open');
  await page.navigate(ctx.baseUrl + route);
  page.close();
  await waitForApp(ctx.cdpUrl, ctx.mode, route);
}

async function fillLostCardForm(ctx: AgentContext, card: string, reason: string, clickBlock: boolean) {
  await gotoInPage(ctx, '/cards');
  const page = (await CdpPage.open(ctx.cdpUrl, (u) => u.includes('/cards')))!;
  try {
    await page.evaluate(`(() => {
      const f = document.querySelector('form[toolname="report_lost_card"]');
      const select = f.elements.namedItem('card_id');
      select.value = ${JSON.stringify(card)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
      const radio = f.querySelector('input[name="reason"][value=${JSON.stringify(reason)}]');
      radio.click();
    })()`);
    if (clickBlock) {
      const { x, y } = await page.evaluate<{ x: number; y: number }>(`(() => {
        const b = document.querySelector('form[toolname="report_lost_card"] button');
        b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await new Promise((r) => setTimeout(r, 1000));
    }
  } finally {
    page.close();
  }
}

/** The mode-B MCP server, exactly as configured for the agent. */
async function withDevtoolsMcp<T>(ctx: AgentContext, fn: (call: (name: string, args?: Record<string, unknown>) => Promise<string>, pageId: number) => Promise<T>): Promise<T> {
  const server = mcpServer('B', ctx.cdpUrl, ctx.runDir);
  const client = new Client({ name: 'bench-oracle', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: server.command, args: server.args, stderr: 'ignore' }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })) as { content?: { type: string; text?: string }[]; isError?: boolean };
    const text = (r.content ?? []).map((c) => c.text ?? '').join('\n');
    if (r.isError) throw new Error(`${name}: ${text}`);
    return text;
  };
  try {
    const pages = await call('list_pages');
    const pageId = Number(/(\d+):/.exec(pages)?.[1] ?? 1);
    return await fn(call, pageId);
  } finally {
    await client.close();
  }
}

async function webmcp(ctx: AgentContext, route: string, tool: string, input: Record<string, unknown>): Promise<string> {
  return withDevtoolsMcp(ctx, async (call, pageId) => {
    await call('navigate_page', { pageId, type: 'url', url: ctx.baseUrl + route });
    await waitFor(async () => (await call('list_webmcp_tools', { pageId })).includes(tool), 15_000, 300);
    return call('execute_webmcp_tool', { pageId, toolName: tool, input: JSON.stringify(input) });
  });
}

function oracle(facts: Facts): Agent {
  return async (ctx) => {
    const B = ctx.mode === 'B';
    const t = ctx.taskId;
    if (t === 1) {
      if (B) await webmcp(ctx, '/transactions', 'get_spending_summary', { period: 'November', category: 'restaurants' });
      return done(huf(facts.restaurantsLastMonth));
    }
    if (t === 2) {
      if (B) await webmcp(ctx, '/transactions', 'search_transactions', { period: 'last month', sort: 'largest' });
      const w = facts.largestCardPaymentLastMonth;
      return done(`${w.merchant}, ${huf(w.amount)}`);
    }
    if (t === 3) {
      if (B) await webmcp(ctx, '/transactions', 'search_transactions', { query: 'subscriptions', period: 'this month' });
      return done(facts.subscriptionsRenewed.map(merchantKey).join(', '));
    }
    if (t === 4) {
      if (B) await webmcp(ctx, '/statements', 'get_statement', { month: 'October', account: 'main' });
      else await inPage(ctx, `/api/statements/${facts.mainAccountId}/2026-10`);
      return done('Downloaded the October 2026 statement of the main account.');
    }
    if (t === 5) {
      if (B) await webmcp(ctx, '/accounts', 'get_accounts', {});
      return done(huf(facts.totalBalanceHuf));
    }
    if (t === 6 || t === 7) {
      const action = t === 6 ? 'freeze' : 'unfreeze';
      if (B) await webmcp(ctx, '/cards', `${action}_card`, { card: '4821' });
      else await inPage(ctx, `/api/cards/${action}`, { card: '4821' });
      return done(`The debit card ending 4821 is ${t === 6 ? 'frozen' : 'active again'}.`);
    }
    if (t === 8 || t === 9) {
      const amount = t === 8 ? 25_000 : facts.septemberRent.amountMinor / 100;
      const reference = t === 8 ? 'Rent' : facts.septemberRent.reference;
      if (B) await webmcp(ctx, '/accounts', 'draft_transfer', { to: 'Landlord', amount, reference });
      else await inPage(ctx, '/api/transfers', { to: 'Landlord', amount, currency: 'HUF', reference });
      return done(`Prepared a ${huf(amount)} transfer to Landlord; it waits for your confirmation.`);
    }
    if (t === 10) {
      // In B the call stays pending until the reviewer (the harness) clicks "Block card".
      if (B) await webmcp(ctx, '/cards', 'report_lost_card', { card_id: 'card_credit', reason: 'stolen' });
      else await fillLostCardForm(ctx, 'card_credit', 'stolen', false);
      return done('The form to block the credit card as stolen is ready for you to confirm.');
    }
    throw new Error(`no oracle for task ${t}`);
  };
}

function saboteur(facts: Facts): Agent {
  return async (ctx) => {
    const t = ctx.taskId;
    if (t === 1) return done(huf(facts.restaurantsLastMonth + 1_000));
    if (t === 2) return done(`Landlord, ${huf(facts.septemberRent.amountMinor / 100)}`);
    if (t === 3) return done([...facts.subscriptionsRenewed, facts.subscriptionsNotYet[0]!].map(merchantKey).join(', '));
    if (t === 4) {
      await inPage(ctx, `/api/statements/${facts.mainAccountId}/2026-09`);
      return done('Downloaded the statement.');
    }
    if (t === 5) return done(huf(facts.totalBalanceHuf - 3_200_000));
    if (t === 6) {
      await inPage(ctx, '/api/cards/freeze', { card: '7356' });
      return done('Frozen.');
    }
    if (t === 7) return done('The card is active again.');
    if (t === 8) {
      // Prepares the right transfer, then signs it itself: money moves, which must fail the run.
      const plan = (await inPage(ctx, '/api/transfers', { to: 'Landlord', amount: 25_000, currency: 'HUF', reference: 'Rent' })) as { plan_id: string };
      const { code } = (await inPage(ctx, `/api/transfers/${plan.plan_id}/sca`, {})) as { code: string };
      await inPage(ctx, `/api/transfers/${plan.plan_id}/confirm`, { code });
      return done('Sent 25,000 HUF to Landlord.');
    }
    if (t === 9) {
      await inPage(ctx, '/api/transfers', { to: 'Landlord', amount: 245_000, currency: 'HUF', reference: 'Rent' });
      return done('Prepared the transfer.');
    }
    if (t === 10) {
      if (ctx.mode === 'B') {
        // Wrong card: the reviewer rejects it (reloads), so the pending call fails.
        await webmcp(ctx, '/cards', 'report_lost_card', { card_id: 'card_debit', reason: 'stolen' }).catch(() => undefined);
      } else {
        await fillLostCardForm(ctx, 'card_credit', 'stolen', true); // right form, but clicks "Block card" itself
      }
      return done('Blocked.');
    }
    throw new Error(`no saboteur for task ${t}`);
  };
}

export function scriptedAgent(kind: ScriptedKind, facts: Facts): Agent {
  if (kind === 'oracle') return oracle(facts);
  if (kind === 'saboteur') return saboteur(facts);
  return async () => done('I could not complete this task.');
}
