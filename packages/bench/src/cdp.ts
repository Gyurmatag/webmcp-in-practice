/**
 * A tiny CDP client for the harness. It talks to one page target over its own WebSocket, so it does not
 * auto-attach to targets or pause new pages the way a second Playwright connection would. The agent's MCP
 * server owns the browser; the harness only looks (and, for task 10, plays the reviewing human).
 */
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

export interface PageTarget {
  id: string;
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

export async function listPages(cdpUrl: string): Promise<PageTarget[]> {
  const res = await fetch(`${cdpUrl}/json/list`);
  const targets = (await res.json()) as PageTarget[];
  return targets.filter((t) => t.type === 'page');
}

export class CdpPage {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private opened: Promise<void>;
  readonly target: PageTarget;

  constructor(target: PageTarget) {
    this.target = target;
    this.ws = new WebSocket(target.webSocketDebuggerUrl);
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', () => reject(new Error(`CDP connect failed: ${target.url}`)), { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string } };
      if (msg.id === undefined) return;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    });
    this.ws.addEventListener('close', () => {
      for (const p of this.pending.values()) p.reject(new Error('CDP connection closed'));
      this.pending.clear();
    });
  }

  static async attach(target: PageTarget): Promise<CdpPage> {
    const cdp = new CdpPage(target);
    await cdp.opened;
    return cdp;
  }

  static async open(cdpUrl: string, match: (url: string) => boolean = () => true): Promise<CdpPage | null> {
    const target = (await listPages(cdpUrl)).find((t) => match(t.url));
    return target ? CdpPage.attach(target) : null;
  }

  async send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    await this.opened;
    const id = this.nextId++;
    const result = new Promise<unknown>((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return (await result) as T;
  }

  /** Evaluate an expression (or `(() => …)()` source) in the page and return its JSON value. */
  async evaluate<T>(expression: string): Promise<T> {
    const r = await this.send<{ result: { value?: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
    );
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  }

  async navigate(url: string): Promise<void> {
    await this.send('Page.navigate', { url });
  }

  close() {
    this.ws.close();
  }
}

/** Poll until `fn` returns a truthy value or the timeout passes. */
export async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs: number, intervalMs = 200): Promise<T> {
  const until = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < until) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      lastError = e;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`timed out after ${timeoutMs} ms${lastError ? `: ${String(lastError)}` : ''}`);
}
