# webmcp-in-practice

Two demo apps for György Márk Varga's DEV.BG talk "WebMCP in Practice" (online, 9 Dec 2026, 19:30 Sofia time).
The full build brief is in `BRIEF.md`. Read it first. Background research: `../02_research_notes.md`.

## Hard rules

- **No invented brand or person names.** The apps are called "Banking demo" and "CMS demo". Payees, merchants and
  authors are generic labels ("Landlord", "Electricity provider", "GROCERY #0421", "Editor 1"). Nothing may look like a
  real bank or a real company.
- **No logos in the UI**, including the Shiwaforce logo (DEV.BG allows a company logo only on the speaker slide, and
  these apps appear in screenshots). Use the Shiwaforce *design* (see below), not the brand mark.
- **Deterministic seed data.** Fixed "today" via `APP_TODAY=2026-12-09`. The same seed must produce the same answers.
- **Every number on the slides comes from a real run.** Never fabricate benchmark results or fill CSVs by hand.
- Do not push to GitHub or publish anything without asking György first.

## WebMCP API (current shape, checked against developer.chrome.com on 2026-12-07)

- Entry point is `document.modelContext`. `navigator.modelContext` is deprecated since Chrome 150, and `provideContext`
  no longer exists. Many tutorials online are outdated; trust the Chrome docs.
- `await document.modelContext.registerTool({ name, description, inputSchema, outputSchema?, annotations?, execute }, { signal, exposedTo? })`
- `execute(input, { signal })`: the second argument carries an `AbortSignal`.
- Unregister by aborting the `AbortController` whose signal you passed. There is no `unregisterTool()`.
- Annotations: `readOnlyHint`, `consequentialHint`, `untrustedContentHint` (all default false).
- Declarative forms: `toolname`, `tooldescription`, optional `toolautosubmit`, `toolparamdescription` on inputs or
  fieldsets. In the submit handler: `preventDefault()`, then `event.respondWith(promise)` when `event.agentInvoked`.
- `toolactivated` / `toolcancel` fire on `document.modelContext` (Chrome 156+), not on `window`.
- Shim for older builds: `const mc = document.modelContext ?? navigator.modelContext;`

## Tool design rules

- Tool names are `verb_noun`. Descriptions say *when* to use the tool, not how the UI works, and do not list fields.
- Budgets: name ≤ 30 chars, parameter description ≤ 150, tool description ≤ 500, output ≤ ~1,500 chars.
- Accept raw input ("last month", "11:00 to 15:00") and validate strictly in code.
- Self-explanatory enum values ("lost" | "stolen").
- Errors the agent can fix: say what was wrong and how to fix it.
- `execute` is a thin adapter over the **same service** the UI uses. Never a second implementation.
- Server-side authorization and validation in every call. Small, paginated outputs.
- **No tool ever moves money or publishes without a human click.** Banking: `draft_transfer` returns
  `plan_id` + hash of the exact values and opens a review screen; the user confirms with a mock SCA step.
- Mark third-party text (merchant names, comments) with `untrustedContentHint`.

## Design (Shiwaforce look, no logo)

- Background warm canvas `#FFFAF6`, panels warm gray `#EFEAE6`, dark navy `#0E1126` for the sidebar or header.
- One accent: Shiwaforce red `#E51F40` (dark `#BD0B28`) for primary buttons, badges and the active state. Red is a
  scalpel, not a brush. Extra categorical colors: blue `#1F36E5`, green `#0EB30B`. Secondary text gray `#5F606D`.
- Headings in **Bricolage Grotesque** (bold, sentence case), body in **Manrope**, via `next/font/google`.
- Flat surfaces, generous whitespace, true black body text. No heavy shadows, no gradients.
- Screens must look good in a 1440×900 screenshot and in a split-screen live demo.

## Stack

Next.js App Router, TypeScript, Tailwind, pnpm workspaces. Cloudflare Workers via OpenNext with D1 and R2 for deploys.
Local dev can use SQLite or D1-local. Playwright 1.64+ for tests.
Chrome for WebMCP: 149+ with `chrome://flags/#enable-webmcp-testing` (and `#devtools-webmcp-support`), or launch with
`--enable-features=WebMCP`.
