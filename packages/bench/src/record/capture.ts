/**
 * Screen capture of one page target for the talk's recordings: CDP screencast frames (JPEG, with their swap time)
 * plus the pointer clicks in the page and caption events, written as frames.json for scripts/frames-to-video.swift.
 *
 * It opens its own CDP connection to the page, next to whoever drives it (Playwright MCP or the harness), and only
 * looks: the one thing it adds to the page is a passive pointerdown listener that reports click positions through a
 * CDP binding, so the video can show where a click landed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { listPages, type PageTarget } from '../cdp.ts';

export interface CaptureFile {
  width: number;
  height: number;
  end: number;
  frames: { file: string; t: number }[];
  clicks: { t: number; x: number; y: number; who: 'agent' | 'human' }[];
  events: { t: number; text: string }[];
}

type CdpMessage = { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { message: string } };

const CLICK_BINDING = '__recordClick';
const CLICK_LISTENER = `addEventListener('pointerdown', (e) => { try { ${CLICK_BINDING}(JSON.stringify({ x: e.clientX, y: e.clientY })); } catch {} }, true);`;

export class ScreenCapture {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private t0 = Date.now();
  private data: CaptureFile = { width: 0, height: 0, end: 0, frames: [], clicks: [], events: [] };
  private writes: Promise<void>[] = [];
  /** Who clicks from now on (for the colour of the click ring). */
  who: 'agent' | 'human' = 'human';

  private dir: string;

  private constructor(target: PageTarget, dir: string) {
    this.dir = dir;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    this.ws = new WebSocket(target.webSocketDebuggerUrl);
    this.ws.addEventListener('message', (event) => this.onMessage(JSON.parse(String(event.data)) as CdpMessage));
  }

  /** Attach to the first page whose URL matches, start the screencast. The timeline starts now. */
  static async start(cdpUrl: string, match: (url: string) => boolean, dir: string, opts: { quality?: number; everyNthFrame?: number } = {}): Promise<ScreenCapture> {
    const target = (await listPages(cdpUrl)).find((t) => match(t.url));
    if (!target) throw new Error(`capture: no page matching in ${cdpUrl}`);
    return ScreenCapture.attach(target, dir, opts);
  }

  /** Attach to this page and start the screencast (a tab in the background sends frames only once it is in front). */
  static async attach(target: PageTarget, dir: string, opts: { quality?: number; everyNthFrame?: number } = {}): Promise<ScreenCapture> {
    const cap = new ScreenCapture(target, dir);
    await new Promise<void>((resolve, reject) => {
      cap.ws.addEventListener('open', () => resolve(), { once: true });
      cap.ws.addEventListener('error', () => reject(new Error('capture: CDP connect failed')), { once: true });
    });
    await cap.send('Page.enable');
    await cap.send('Runtime.enable');
    await cap.send('Runtime.addBinding', { name: CLICK_BINDING });
    await cap.send('Page.addScriptToEvaluateOnNewDocument', { source: CLICK_LISTENER });
    await cap.send('Runtime.evaluate', { expression: CLICK_LISTENER });
    cap.t0 = Date.now();
    await cap.send('Page.startScreencast', { format: 'jpeg', quality: opts.quality ?? 90, everyNthFrame: opts.everyNthFrame ?? 1 });
    return cap;
  }

  /** Whether the page is the window's tab in front. */
  async visible(): Promise<boolean> {
    const r = (await this.send('Runtime.evaluate', { expression: 'document.visibilityState', returnByValue: true })) as { result: { value: string } };
    return r.result.value === 'visible';
  }

  /** Milliseconds since the capture started. */
  now(): number {
    return Date.now() - this.t0;
  }

  /** Move the timeline's zero (e.g. to when the recorded run started). */
  setZero(epochMs: number) {
    const shift = epochMs - this.t0;
    this.t0 = epochMs;
    for (const f of this.data.frames) f.t -= shift;
    for (const c of this.data.clicks) c.t -= shift;
    for (const e of this.data.events) e.t -= shift;
  }

  /** A caption line (shown in the band or under the pane from this moment on). */
  event(text: string) {
    this.data.events.push({ t: this.now(), text });
  }

  /** A caption line from a given time on the timeline (e.g. a terminal line printed then). Add them in time order. */
  eventAt(t: number, text: string) {
    this.data.events.push({ t, text });
  }

  async stop(): Promise<CaptureFile> {
    await this.send('Page.stopScreencast').catch(() => undefined);
    this.data.end = this.now();
    await Promise.all(this.writes);
    // A frame before the zero (setZero) is the starting picture: show it from t = 0.
    const before = this.data.frames.filter((f) => f.t <= 0);
    this.data.frames = [...(before.length ? [{ ...before[before.length - 1]!, t: 0 }] : []), ...this.data.frames.filter((f) => f.t > 0)];
    fs.writeFileSync(path.join(this.dir, 'frames.json'), JSON.stringify(this.data, null, 1));
    this.ws.close();
    return this.data;
  }

  private send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.nextId++;
    const p = new Promise<unknown>((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  private onMessage(msg: CdpMessage) {
    if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(msg.error.message));
      else p?.resolve(msg.result);
      return;
    }
    if (msg.method === 'Page.screencastFrame') {
      const { data, metadata, sessionId } = msg.params as { data: string; metadata: { timestamp: number; deviceWidth: number; deviceHeight: number }; sessionId: number };
      void this.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
      const file = `${String(this.data.frames.length).padStart(5, '0')}.jpg`;
      const t = Math.round(metadata.timestamp * 1000 - this.t0);
      this.data.frames.push({ file, t });
      this.data.width = Math.round(metadata.deviceWidth);
      this.data.height = Math.round(metadata.deviceHeight);
      this.writes.push(fs.promises.writeFile(path.join(this.dir, file), Buffer.from(data, 'base64')));
    }
    if (msg.method === 'Runtime.bindingCalled' && (msg.params as { name: string }).name === CLICK_BINDING) {
      const { x, y } = JSON.parse((msg.params as { payload: string }).payload) as { x: number; y: number };
      this.data.clicks.push({ t: this.now(), x, y, who: this.who });
    }
  }
}
