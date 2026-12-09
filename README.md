# WebMCP in Practice: demo apps

Demo apps for the DEV.BG talk "WebMCP in Practice" (9 Dec 2026). The build brief is in [BRIEF.md](BRIEF.md), the
rules for working on the code are in [CLAUDE.md](CLAUDE.md).

| Path | What it is | Status |
|---|---|---|
| `apps/cinema` | **Demo 1, Cinema (demo)**: seat booking for one week, 4 screens. Showtimes, seat maps, holds the customer confirms, bookings, refund requests, an audit log, and a Signed in / Guest switch | ✅ (live demo 1 and the mini demos since 8 Dec) |
| `apps/dispatch` | The earlier Demo 1, Dispatch board (demo): technicians, jobs, proposals (ghost blocks). Kept in the repo; the demo scripts no longer use it | Phase A ✅ |
| `apps/bank` | **Demo 2, Online banking (demo)**: the five-step loan application on `/loans/apply` (slides 33–35), plus the earlier accounts, transactions, transfers, cards and statements | Phase C ✅ |
| `packages/webmcp-kit` | `defineTool`, `instrumentTool` (telemetry, fixable errors, budgets), `useWebMCPTools` React hook (slide 16), readiness signal, feature detection | ✅ |
| `tests/contract` | Playwright `page.webmcp` contract tests (own project with `--enable-features=WebMCP`), one config per app | ✅ |
| `scripts/devtools-mcp-check-dispatch.mjs` | Runs every dispatch tool through Chrome DevTools MCP (`list_webmcp_tools`, `execute_webmcp_tool`) | ✅ |
| `packages/bench` | Benchmark harness, UI automation vs WebMCP, DB-checked: the cinema (default) and the dispatch board | ✅ (real runs: György's login) |

## Demo day

The runbook for the talk is [DEMO.md](DEMO.md). The mini demos are recorded clips; the two live demos run from one
command each. The apps run at once from production builds: the cinema on :3000, the bank on :3001, and a second cinema
on :3002 for the UI-automation side of live demo 1. Everything the demo scripts write
(databases, logs, Chrome profiles, MCP configs) goes to `.demo/`, which git ignores.

| Command | What it does |
|---|---|
| `pnpm demo:start` | Builds what changed, starts the three servers on fresh databases (foreground; Ctrl-C stops them) |
| `pnpm demo:reset` | Reseeds all three without restarting, clears the demo windows' cookies, reloads their tabs (a tab an agent moved goes back to its start page) |
| `pnpm demo:chrome` | The shared window: Chrome for Testing with WebMCP on, own profile, remote debugging on :9240, tabs cinema `/`, `/shows/S-1062`, `/bookings`, `/films/space-drama` and bank `/loans/apply` (`--restart`, `--chrome stable`, `--devtools`) |
| `pnpm demo:chrome:ui` | The second window for live demo 1: WebMCP off, :9241, cinema :3002 `/` |
| `pnpm demo:devtools` | Opens DevTools on Application → WebMCP in every tab of the shared window (`--close` closes them) |
| `pnpm demo:tile` | Live demo 1 side by side: UI-automation window left, shared window right (`--restore` puts both back to 1440×900, skipping a closed one) |
| `pnpm demo:live1 --go` | Live demo 1 in one command: opens either window if closed, `demo:reset`, `demo:tile`, then both agents at once with a live log and a scoreboard (`--dry-run` replays a real run without a model; without `--go` it only prepares) |
| `pnpm demo:live2 --go` | Live demo 2 in one command: the shared window, `demo:tile --restore`, `demo:reset`, then the loan agent with a live log (`--dry-run` as above) |
| `pnpm demo:agent [bank]` | The live demos' agent, interactive: Claude Code with Playwright MCP attached to the shared window as its only tool (uses your login; `--print` shows the command) |
| `pnpm demo:agent:ui` | The same with Playwright MCP `--no-webmcp`, attached to the second window |
| `pnpm demo:check` | The whole setup end to end without a model, including both `--go` dry runs, then back to the start |

## Requirements

- Node 24+ (the apps use the built-in `node:sqlite`), pnpm 11
- Chrome 149+ for WebMCP (Chrome 158 stable works with the flag below). WebMCP needs a secure context: use
  `http://localhost`, not another host name over plain http.

## Demo 1: the cinema

```bash
pnpm dev:cinema      # http://localhost:3000 (signed in as "Demo customer")
pnpm reset:cinema    # reload the deterministic seed while the dev server runs
pnpm test:contract   # the cinema's contract tests (builds into .next-test, test server on :3210)
```

One week of shows (Mon 7 – Sun 13 Dec 2026, `APP_TODAY=2026-12-09`) on 4 screens, rows A–L. The seed is busy on
purpose: the live demo 1 show (Space drama, Friday 20:00, `S-1062`) has few free pairs in the middle rows. Films are
generic descriptions ("Space drama", "Family animation", …), not real titles.

The app registers one tool set for every page (`components/CinemaTools.tsx` in the layout, `useWebMCPTools` from
`packages/webmcp-kit`), following Chrome's WebMCP best practices: static registration, the same definitions on every
page, one batch per state change, all or nothing. Tools that default to the show or film on screen read it when
called (`lib/on-screen.ts`); nothing page-specific is in a definition.

| State | Tools |
|---|---|
| Signed in, any page | `find_showtimes`, `find_seats`, `list_bookings`, `get_film` (read-only; `get_film` untrusted content), `hold_seats`, `cancel_booking` (consequential) |
| Guest, any page | the four read-only tools |
| `/bookings`, signed in | also the declarative form `request_refund` (with the rest, in the same change: `useToolForm`) |
| `/audit` | none: served with `Permissions-Policy: tools=()` |

`hold_seats` works from any page: it creates the hold, opens that show's seat map and returns once the hold is on
screen, where the customer confirms it.

Nothing an agent does is committed without the customer:
- `hold_seats` creates a hold, a proposal: "Held for you, not paid. Nothing is booked until you confirm." No tool
  books: only the customer's **Confirm** click on the seat map does, and that click is bound to the seats on screen.
- `cancel_booking` opens an in-page dialog labelled "Requested by your assistant"; **Keep booking** returns
  "Nothing was changed."
- `request_refund` has no `toolautosubmit`: the agent fills the form, the customer clicks **Send request**.
- Guests are refused on the server too (403), for the UI and the tools alike. A request without the session
  cookie is a guest; POST bodies must be JSON, and a POST from another origin's page (another demo app on
  localhost) is refused.

Every `execute` calls the same browser client as the UI (`apps/cinema/src/lib/api.ts`), which calls the same server
services (`apps/cinema/src/server/services`).

## The earlier Demo 1: the dispatch board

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

`time-travel.spec.ts` (both apps; Chrome's eval guidance) moves the world between the agent's call and the human's
click: a stale proposal is refused with what changed (booked from another tab, technician absent, job cancelled);
apply, then move back, leaves board, tools and audit log in step; an abandoned form call (the user leaves, reloads,
clicks Cancel, or clicks Back in the loan wizard) ends at once with `AbortError: Tool execution aborted`, saves
nothing, and the next call works; a double Apply books once (the proposal id plus its hash is the idempotency key)
and the second gets "already applied" with no second audit entry; browser back and forward re-register the page's
tools (`toolchange` fires), and loan step 3 → Back → Back lists `loan_details` again with the saved values. These
run at the `page.webmcp` level.

Through Playwright MCP 0.0.86 (checked by hand, 8 Dec 2026) a page tool call that waits for a human ends after a
fixed 30 s: the agent gets `isError` "browserBackend.callTool: Timeout 30000ms exceeded." (`--timeout-action` does not
change it). The page keeps waiting, though: the form stays filled, and a later Save still saves it, marked "filled
by the assistant", although the agent was told the call failed. In the live demos, click Save or Next within 30 s.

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

## Demo 2: online banking, the loan application

```bash
pnpm install
pnpm dev:bank          # http://localhost:3001/loans/apply (signs you in as "Demo customer")
pnpm reset:bank        # reload the deterministic seed while the server runs
```

Data lives in `apps/bank/.data/bank.db` (SQLite, created and seeded on first request). `APP_TODAY=2026-12-09` fixes
"today", so "last month" is always November 2026 and the same seed gives the same answers.

### The loan application (`/loans/apply`, slides 33–35)

Five steps: **1 Amount and term** (live calculator), **2 Personal details** and **3 Income** (prefilled from the demo
customer's profile), **4 Documents** (the customer uploads what is missing), **5 Review and sign** (the full offer,
then **Sign and submit** with the mock SCA code: a human button, never a tool).

| Tool | Kind | Where | Annotations |
|---|---|---|---|
| `calculate_installment` | imperative; the calculator on the page shows the result ("Calculated by your assistant") | every step | read-only |
| `check_eligibility` | imperative; soft check from the profile only (no credit bureau), likely / unlikely with reasons | every step | read-only |
| `compare_loan_offers` | imperative; car loan vs personal loan for the same amount and term | every step | read-only |
| `list_missing_documents` | imperative; for the current application | every step | read-only |
| `loan_details` | declarative form, no `toolautosubmit` | step 1 only | |
| `personal_details` | declarative form, no `toolautosubmit` | step 2 only | |
| `income_details` | declarative form, no `toolautosubmit` | step 3 only | |

Each step form is self-contained and registered only while its step is on screen. A step's surface (its form and
the four read-only tools) appears at once, on a page load and on a step change (`useToolForm`). Its submit handler
saves the step and, when the assistant filled it, answers the pending call with `respondWith`: what was saved and
which form is on screen now (with the profile values to fill it with), so the agent re-lists the tools and goes on.
The customer clicks Next every time. The read-only tools never write: an empty application is stored only at the
customer's first Next.

Products (fictional, fixed rates, whole forints): **Car loan** 9.9 % nominal, 1.5 % disbursement fee, 1–20 million
HUF; **Personal loan** 13.9 %, no fee, 0.2–10 million HUF; 12–84 months. The live demo (slide 35): "I need 3 million
forints for a car, over 4 years…" → car loan, 48 months, **75,944 HUF a month**, APR 11.2 %, total cost 690,312
HUF (the personal loan would be 81,829 a month). Eligibility: repayments up to 50 % of net income, at least 3 months
in the current job, at most 70 years old at the end of the term.

### Tools per route (bank)

| Route | Tools | Annotations |
|---|---|---|
| `/accounts` | `get_accounts`, `list_payees`, `draft_transfer` | read-only, read-only, consequential |
| `/transactions` | `search_transactions`, `get_spending_summary` | read-only + untrusted content, read-only |
| `/cards` | `freeze_card`, `unfreeze_card`, `report_lost_card` (declarative form, no `toolautosubmit`) | consequential |
| `/statements` | `get_statement` (downloads the PDF in the page) | read-only |
| `/transfers/[plan_id]` | `get_transfer_status` | read-only |
| `/loans/apply` | see the table above | |

The navigation shows two items, **Overview** (`/accounts`) and **Loans**: live demo 2 uses only the loan application.
The other routes keep working (the contract tests and the benchmark use them); they are just not in the sidebar.

Tools register when the route mounts and unregister (abort) when it unmounts. No tool can move money:
`draft_transfer` stores a plan bound to a SHA-256 hash of the exact values and opens the review screen; only the user's
click plus the 6-digit code (shown on a mock phone in the dialog) executes it.

Every tool's `execute` calls the same browser client (`apps/bank/src/lib/api.ts`) as the UI, which calls the same
server services (`apps/bank/src/server/services`). Input contracts are shared zod schemas
(`apps/bank/src/domain/schemas.ts`); the server re-validates and authorizes every call.

### Contract tests and DevTools MCP check (bank)

`pnpm test:contract:bank` builds the bank app and starts it on port 3100 with its own database (`.data/test.db`).
`tests/contract/bank/loans.spec.ts` covers the loan application: the tool list per step, read-only annotations,
`isError` for amount 0 and term 200, the agent filling steps 1–3 while the customer clicks Next, and that no tool can
submit (only the customer's Sign and submit with the code does). `pnpm check:devtools:bank` runs the earlier bank
tools through Chrome DevTools MCP.

## Benchmark

A = Playwright MCP 0.0.86 with `--no-webmcp` (Chrome for Testing 159 with WebMCP off), B = the same Playwright MCP
with the page's tools (the same Chrome with `--enable-features=WebMCP`). Ten everyday tasks per app; the harness
plays the customer's (or dispatcher's) clicks. Question tasks are checked against expected answers computed from
the database, write tasks against the database state.

Latest run, cinema, 8–9 Dec 2026, Claude Sonnet 5.5, N = 10 per task and mode
([`packages/bench/results/2026-12-08-cinema-claude-sonnet-5-5-n10/`](packages/bench/results/2026-12-08-cinema-claude-sonnet-5-5-n10/)):
both modes 96/100; medians UI automation 104,719 tokens, 11.8 s, 7 model calls, $0.058 a run; WebMCP 90,270
tokens, 11.8 s, 6 model calls, $0.090 a run. Live demo 1 is task 4 (UI automation 151,953 tokens, 15.4 s, 8 calls;
WebMCP 90,282 tokens, 12.3 s, 6 calls). Two things to know when quoting it:
- Fewer tokens is not lower cost here. Each change of the page's tool list (a new route) makes the client rebuild its
  prompt cache, about twice per WebMCP run, and cache writes cost more than reads.
- Task 3's WebMCP runs hit a bug in `find_showtimes`, fixed after the run: "Friday to Sunday" skipped Saturday. Nine
  of ten runs noticed and checked Saturday separately; one answered wrong. The dispatch run of 8 Dec is in
[`2026-12-08-dispatch-claude-sonnet-5-5-n10/`](packages/bench/results/2026-12-08-dispatch-claude-sonnet-5-5-n10/)
(`pnpm bench --app dispatch`). The earlier banking runs in `packages/bench/results/bank/` used Chrome DevTools MCP in
B and are not comparable.

```bash
pnpm bench:selftest     # no model calls: proves the checker (oracle passes, no-op and saboteur fail)
pnpm bench:mcp-check    # no model calls: what each mode's agent sees
pnpm bench:loan-check   # no model calls: Demo 2's live script (slide 35) through Playwright MCP, the harness clicks Next
pnpm bench:evals        # no model calls: the tool evals (slide 37) as a smoke run on the live pages
pnpm bench --n 3        # real runs with the Claude Code CLI (your login): 60 runs
pnpm bench:e2e          # end-to-end eval: task 4, 20 prompts × 5 runs in mode B, pass rate (your login)
```

Details, the prompt, every check and the CSV columns: [packages/bench/README.md](packages/bench/README.md).

## Dev-only endpoints

With `CINEMA_DEV_ENDPOINTS=1` / `DISPATCH_DEV_ENDPOINTS=1` / `BANK_DEV_ENDPOINTS=1` (set by `pnpm dev:*`, the test
servers and `pnpm demo:start`, never in a plain production start):

- `POST /api/dev/reset`: reload the seed
- `GET /api/dev/state`: DB probe (cinema: bookings, holds, refunds, tickets, audit; dispatch: jobs, proposals,
  absences, outbox, audit; bank: balances, cards,
  transfer plans, statement downloads, tool audit log, loan applications)
