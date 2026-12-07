# webmcp-in-practice

Demo apps for György Márk Varga's DEV.BG talk "WebMCP in Practice" (online, 9 Dec 2026, 19:30 Sofia time).
The build brief is in `BRIEF.md` (v3, 7 Dec night: Demo 2 is now a bank loan application). Read it first.
Background research: `../02_research_notes.md` (partly outdated; where it disagrees with this file, this file wins).

## Hard rules

- **No invented brand or person names.** Apps: "Dispatch board (demo)" and "Online banking (demo)". People and customers
  are generic labels ("Technician 3", "Customer 1042", "Demo customer"). Nothing may look like a real company.
- **No logos in the UI**, including the Shiwaforce logo (DEV.BG allows a company logo only on the speaker slide, and
  these apps appear in screenshots). Use the Shiwaforce *design* (see below), not the brand mark.
- **Deterministic seed data.** Fixed "today" via `APP_TODAY=2026-12-09`. The same seed must produce the same answers.
- **Every number on the slides comes from a real run.** Never fabricate benchmark results or fill CSVs by hand.
- **No tool commits a consequential change without a human click.** Proposals (ghost blocks) are applied by the
  dispatcher; cancellations go through an in-page dialog; forms that send data never auto-submit.
- Do not push to GitHub or publish anything without asking György first.
- `apps/bank` is the shell of Demo 2 (the loan application, Phase C). Until Phase C starts, don't touch it.

## WebMCP API (current shape, fact-checked against developer.chrome.com on 2026-12-07)

- Entry point is `document.modelContext`. `navigator.modelContext` was deprecated in Chrome 150 and **removed in
  Chrome 152**; `provideContext` was removed in 147; `unregisterTool` was replaced by an AbortSignal in 148.
  Many tutorials online are outdated; trust the Chrome docs.
- `document.modelContext.registerTool({ name, description, inputSchema, outputSchema?, annotations?, execute }, { signal, exposedTo? })`
- `execute(input, { signal })`: the second argument carries an `AbortSignal` (Chrome 153+). Since 153, aborting the
  registration does not cancel calls already running.
- Unregister by aborting the `AbortController` whose signal you passed.
- Annotations: `readOnlyHint`, `consequentialHint`, `untrustedContentHint` (plus a `debugging` flag), all default false.
  Playwright reports them as `readOnly`, `consequential`, `untrustedContent`.
- `registerTool` returns a promise (Chrome 151+); await it. It rejects on a duplicate name or when the `tools`
  permissions policy blocks it.
- Results: return a short string or a JSON-serializable value (the browser serializes it; don't stringify it
  yourself). For errors return an MCP-style result `{ content: [{ type: 'text', text }], isError: true }`;
  Playwright passes it through instead of throwing.
- Declarative forms: `toolname`, `tooldescription`, optional `toolautosubmit`, `toolparamdescription` on inputs,
  selects or fieldsets. In the submit handler: `preventDefault()`, then `event.respondWith(promise)` when
  `event.agentInvoked`. `toolactivated` / `toolcancel` fire on `document.modelContext` (Chrome 156+).
- `exposedTo` / `getTools({ fromOrigins })` for cross-origin; cross-origin iframes need `allow="tools"`.
  `Permissions-Policy: tools=()` turns tools off on a page.
- Playwright MCP lists page WebMCP tools by default; `--no-webmcp` turns that off. It does not enable WebMCP in
  Chrome: launch Chrome with `--enable-features=WebMCP` (or use an origin-trial token).

## Tool design rules

- Tool names are `verb_noun`. Descriptions say *when* to use the tool, not how the UI works, and do not list fields.
- Budgets (Chrome recommendations): tool and parameter names ≤ 30 chars, parameter description ≤ 150, tool
  description ≤ 500, output ≤ ~1,500 chars.
- Accept raw input ("Thursday afternoon", "next week") and validate strictly in code.
- Self-explanatory enum values ("urgent" | "normal" | "low").
- Errors the agent can fix: say what was wrong and what to try instead.
- `execute` is a thin adapter over the **same service** the UI uses. Never a second implementation.
- Server-side authorization and validation in every call. Small, paginated outputs.
- Mark third-party text (customer notes, reviews, comments) with `untrustedContentHint`.
- Register per route and per role: a viewer never gets write tools.

## Design (Shiwaforce look, no logo)

- Background warm canvas `#FFFAF6`, panels warm gray `#EFEAE6`, dark navy `#0E1126` for the sidebar or header.
- One accent: Shiwaforce red `#E51F40` (dark `#BD0B28`) for primary buttons, badges and the active state. Red is a
  scalpel, not a brush. Extra categorical colors: blue `#1F36E5`, green `#0EB30B`. Secondary text gray `#5F606D`.
- Headings in **Bricolage Grotesque** (bold, sentence case), body in **Manrope**, via `next/font/google`.
- Flat surfaces, generous whitespace, true black body text. No heavy shadows, no gradients.
- Screens must look good in a 1440×900 screenshot and in a split-screen live demo. Ghost blocks (proposals) must
  be clearly visible on the board.

## Stack

Next.js App Router, TypeScript, Tailwind, pnpm workspaces, SQLite via `node:sqlite` locally. Playwright 1.64+ for
tests. Chrome for WebMCP: 149+ with `chrome://flags/#enable-webmcp-testing` and `#devtools-webmcp-support`, or
launch with `--enable-features=WebMCP`.
