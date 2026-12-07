# WebMCP in Practice: demo apps

Demo apps for the DEV.BG talk "WebMCP in Practice" (9 Dec 2026). The build brief is in [BRIEF.md](BRIEF.md), the
rules for working on the code are in [CLAUDE.md](CLAUDE.md).

| Path | What it is | Status |
|---|---|---|
| `apps/dispatch` | **Demo 1, Dispatch board (demo)**: a field-service board with 8 technicians, jobs, proposals (ghost blocks), role switch | Phase A ✅ |
| `apps/bank` | **Demo 2, Online banking (demo)**: accounts, transactions, transfers, cards, statements; the loan application comes in Phase C | Phase 1 ✅, Phase C next |
| `packages/webmcp-kit` | `defineTool`, `instrumentTool` (telemetry, fixable errors, budgets), `useWebMCPTools` React hook (slide 17), readiness signal, feature detection | ✅ |
| `tests/contract` | Playwright `page.webmcp` contract tests (own project with `--enable-features=WebMCP`), one config per app | ✅ |
| `scripts/devtools-mcp-check-dispatch.mjs` | Runs every dispatch tool through Chrome DevTools MCP (`list_webmcp_tools`, `execute_webmcp_tool`) | ✅ |
| `packages/bench` | Benchmark harness, UI automation vs WebMCP, DB-checked | bank version ✅, dispatch version in Phase B |

## Requirements

- Node 24+ (the apps use the built-in `node:sqlite`), pnpm 11
- Chrome 149+ for WebMCP (Chrome 158 stable works with the flag below). WebMCP needs a secure context: use
  `http://localhost`, not another host name over plain http.

## Demo 1: the dispatch board

```bash
pnpm install
pnpm dev:dispatch      # http://localhost:3000/board (signed in as "Dispatcher 1")
pnpm reset:dispatch    # reload the deterministic seed while the server runs
```

For the live demos, prefer the production build, which is what the contract tests run:

```bash
pnpm build:dispatch && pnpm --filter dispatch start   # http://localhost:3000, no dev overlay
```

(`start` has no dev endpoints, so `reset:dispatch` only works with `pnpm dev:dispatch` or `start:test`.)

Data lives in `apps/dispatch/.data/dispatch.db` (SQLite, created and seeded on first request). `APP_TODAY=2026-12-09`
(a Wednesday) fixes "today": "Thursday" is 10 Dec, "next week" is 14–18 Dec, and the same seed gives the same answers.
The expected answers are listed at the top of `apps/dispatch/src/server/seed.ts`.

### Tools per route

| Route | Tools | Annotations |
|---|---|---|
| `/board` | `get_schedule`, `find_free_slots`, `assign_job`, `reschedule_job` | read-only, read-only, none, none |
| `/jobs` | `search_jobs` (max 20 rows, `page_token`) | read-only + untrusted content |
| `/jobs/[id]` | `get_job`, `find_free_slots` (for this job), `cancel_job` | read-only + untrusted, read-only, consequential |
| `/team` | `get_utilization`, `report_absence` (declarative form, no `toolautosubmit`) | read-only |

The role switch in the header (Dispatcher / Viewer) re-registers the tools: the viewer gets the read-only tools only
(2 / 1 / 2 / 1), and the server refuses a viewer's writes too. The badge ("WebMCP · 4 tools") lists the current
page's tools.

Nothing an agent does is committed without the dispatcher:

- `assign_job` and `reschedule_job` create a **proposal**, a dashed red ghost block on the board, bound to a SHA-256
  hash of the change. Only the dispatcher's **Apply** books it and notifies the customer (outbox); **Reject** drops it.
  A second call for the same job replaces the open proposal. Drag and drop on the board creates the same proposals.
- `cancel_job` opens an in-page dialog ("Requested by your assistant"); **Keep job** returns an `isError` result and
  changes nothing.
- `report_absence` only fills the form; the dispatcher clicks **Save absence**.

Every `execute` calls the same browser client as the UI (`apps/dispatch/src/lib/api.ts`), which calls the same server
services (`apps/dispatch/src/server/services`). Free text ("Thursday afternoon", "next week") is parsed and
validated on the server (`apps/dispatch/src/domain/when.ts`). The audit log (`/audit`) shows every tool call, every
browser tool event and every change.

### Mini demos (by hand, from DevTools → Application → WebMCP)

1. **Slide 12:** on `/board` run `find_free_slots` with `{"skill":"gas","hours":2,"when":"Thursday afternoon"}`.
   Three slots light up on Thursday (Technician 2 13–17, Technician 3 14–18, Technician 7 15–18) and the panel lists them.
2. **Slide 14:** on `/team` run `report_absence` with
   `{"technician":"Technician 3","date":"2026-12-10","reason":"sick"}`. The form fills and Save absence glows; click
   it. The call resolves with the result (the two affected jobs), and `/board` hatches Technician 3's Thursday.
3. **Slide 18:** `/board` shows 4 tools, `/jobs/1042` shows 3; switch to Viewer and only the read-only ones stay.
4. **Slide 28:** open `/jobs/1077`; its customer note is the injection. When an agent calls `cancel_job`, the dialog
   opens; click Keep job. Nothing is cancelled and `/audit` shows the refused call with its input.

`pnpm reset:dispatch` between runs.

### Contract tests

```bash
pnpm --filter contract-tests exec playwright install chromium   # first time only
pnpm test:contract          # dispatch: builds the app, starts it on port 3200 with .data/test.db
pnpm test:contract:bank     # bank: port 3100
```

Each test resets the seed and gets a fresh browser context. `tests/contract/dispatch/slide38.spec.ts` is the test from
slide 38; `team.spec.ts` checks that a `report_absence` call resolves with the `respondWith` result when the *user*
clicks Save (`agentInvoked` is true on that submit).

### Check the tools with Chrome DevTools MCP

```bash
pnpm check:devtools          # dispatch, against http://localhost:3000 (dev server running)
pnpm check:devtools:bank     # bank
```

The script lists and runs every tool, checks the database after the proposal calls, and checks that `cancel_job` and
`report_absence` stay pending until a human answers. DevTools MCP runs one call at a time across all pages, so each
call that waits for a human gets its own session.

**From Claude Code**: the project [.mcp.json](.mcp.json) adds `chrome-devtools-mcp` with
`--categoryExperimentalWebmcp` and passes `--enable-features=WebMCP` to its Chrome. Start a new Claude Code session in
this folder, approve the `chrome-devtools` server, then ask for example: "Open http://localhost:3000/board, list the
WebMCP tools and find a 2-hour gas slot on Thursday afternoon".

**By hand in Chrome**: open `chrome://flags`, enable `#enable-webmcp-testing` and `#devtools-webmcp-support`, relaunch,
open http://localhost:3000/board, then DevTools → Application → WebMCP.

## Demo 2: online banking

```bash
pnpm install
pnpm dev:bank          # http://localhost:3000 (signs you in as "Demo customer")
pnpm reset:bank        # reload the deterministic seed while the server runs
```

Data lives in `apps/bank/.data/bank.db` (SQLite, created and seeded on first request). `APP_TODAY=2026-12-09` fixes
"today", so "last month" is always November 2026 and the same seed gives the same answers.

### Tools per route (bank)

| Route | Tools | Annotations |
|---|---|---|
| `/accounts` | `get_accounts`, `list_payees`, `draft_transfer` | read-only, read-only, consequential |
| `/transactions` | `search_transactions`, `get_spending_summary` | read-only + untrusted content, read-only |
| `/cards` | `freeze_card`, `unfreeze_card`, `report_lost_card` (declarative form, no `toolautosubmit`) | consequential |
| `/statements` | `get_statement` (downloads the PDF in the page) | read-only |
| `/transfers/[plan_id]` | `get_transfer_status` | read-only |

Tools register when the route mounts and unregister (abort) when it unmounts. No tool can move money:
`draft_transfer` stores a plan bound to a SHA-256 hash of the exact values and opens the review screen; only the user's
click plus the 6-digit code (shown on a mock phone in the dialog) executes it.

Every tool's `execute` calls the same browser client (`apps/bank/src/lib/api.ts`) as the UI, which calls the same
server services (`apps/bank/src/server/services`). Input contracts are shared zod schemas
(`apps/bank/src/domain/schemas.ts`); the server re-validates and authorizes every call.

### Contract tests and DevTools MCP check (bank)

`pnpm test:contract:bank` builds the bank app and starts it on port 3100 with its own database (`.data/test.db`);
`tests/contract/bank/slide28.spec.ts` is the contract test from the earlier deck. `pnpm check:devtools:bank` runs every
bank tool through Chrome DevTools MCP.

## Benchmark (on the dispatch board)

A = Playwright MCP with `--no-webmcp` (Chrome with WebMCP off), B = the same Playwright MCP with the page's tools
(Chrome with `--enable-features=WebMCP`). Ten dispatcher tasks; the harness plays the dispatcher's clicks.

```bash
pnpm bench:selftest     # no model calls: proves the checker (oracle passes, no-op and saboteur fail)
pnpm bench:mcp-check    # no model calls: what each mode's agent sees
pnpm bench:evals        # no model calls: the tool evals (slide 37) as a smoke run on the live pages
pnpm bench --n 3        # real runs with the Claude Code CLI (your login): 60 runs
pnpm bench:e2e          # end-to-end eval: task 4, 20 prompts × 5 runs in mode B, pass rate (your login)
```

Details, the prompt, every check and the CSV columns: [packages/bench/README.md](packages/bench/README.md).

## Dev-only endpoints

With `DISPATCH_DEV_ENDPOINTS=1` / `BANK_DEV_ENDPOINTS=1` (set by `pnpm dev:dispatch`, `pnpm dev:bank` and the test
servers, never in production):

- `POST /api/dev/reset`: reload the seed
- `GET /api/dev/state`: DB probe (dispatch: jobs, proposals, absences, outbox, audit; bank: balances, cards,
  transfer plans, statement downloads, tool audit log)
