# WebMCP in Practice: demo apps

Demo apps for the DEV.BG talk "WebMCP in Practice" (9 Dec 2026). The build brief is in [BRIEF.md](BRIEF.md), the
rules for working on the code are in [CLAUDE.md](CLAUDE.md).

| Path | What it is | Status |
|---|---|---|
| `apps/bank` | **Banking demo**: accounts, transactions, transfers with review + mock SCA, cards, statements | Phase 1 ✅ |
| `packages/webmcp-kit` | `defineTool` (zod → JSON Schema, fixable errors, budgets, telemetry), `useWebMCPTools` React hook, readiness signal, feature detection | Phase 1 ✅ |
| `tests/contract` | Playwright `page.webmcp` contract tests (own project with `--enable-features=WebMCP`) | Phase 1 ✅ |
| `scripts/devtools-mcp-check.mjs` | Runs every bank tool through Chrome DevTools MCP (`list_webmcp_tools`, `execute_webmcp_tool`) | Phase 1 ✅ |
| `packages/bench` | Benchmark harness: 10 tasks, UI automation (Playwright MCP) vs WebMCP (DevTools MCP), DB-checked | Phase 2 ✅ (N=10, Sonnet 5.5: `packages/bench/results/2026-12-07-claude-sonnet-5-5-n10`) |
| `apps/cms`, CI | CMS demo, GitHub Actions | Phases 3–4 |

## Requirements

- Node 24+ (the app uses the built-in `node:sqlite`), pnpm 11
- Chrome 149+ for WebMCP (Chrome 158 stable works with the flag below)

## Run the banking demo

```bash
pnpm install
pnpm dev:bank          # http://localhost:3000 (signs you in as "Demo customer")
pnpm reset:bank        # reload the deterministic seed while the server runs
```

Data lives in `apps/bank/.data/bank.db` (SQLite, created and seeded on first request). `APP_TODAY=2026-12-09` fixes
"today", so "last month" is always November 2026 and the same seed gives the same answers.

## Tools per route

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

## Contract tests

```bash
pnpm --filter contract-tests exec playwright install chromium   # first time only
pnpm test:contract
```

The Playwright config builds the app and starts it on port 3100 with its own database (`.data/test.db`). Each test
resets the seed and gets a fresh browser context. `tests/contract/bank/slide28.spec.ts` is the test from slide 28,
as written there.

## Check the tools with Chrome DevTools MCP

**Scripted** (headless Chrome, isolated profile; the dev server must be running):

```bash
pnpm check:devtools
```

**From Claude Code**: the project [.mcp.json](.mcp.json) adds `chrome-devtools-mcp` with
`--categoryExperimentalWebmcp`. The Chrome it launches also needs `--enable-features=WebMCP`, which `.mcp.json` passes
with `--chromeArg`. Start a new Claude Code session in this folder, approve the `chrome-devtools` server, then ask for
example: "Open http://localhost:3000/accounts, list the WebMCP tools and run get_accounts".

**By hand in Chrome**: open `chrome://flags`, enable `#enable-webmcp-testing` and `#devtools-webmcp-support`, relaunch,
open http://localhost:3000/accounts, then DevTools → Application → WebMCP. The header badge in the app ("WebMCP · 3
tools") shows the tools of the current page.

## Benchmark

```bash
pnpm bench:selftest     # no model calls: proves the checker (oracle passes, no-op and saboteur fail)
pnpm bench:mcp-check    # no model calls: what each mode's agent sees
pnpm bench --n 3        # real runs with the Claude Code CLI (your login): 60 runs
```

Details, the prompt, every check and the CSV columns: [packages/bench/README.md](packages/bench/README.md).

## Dev-only endpoints

With `BANK_DEV_ENDPOINTS=1` (set by `pnpm dev:bank` and the test server, never in production):

- `POST /api/dev/reset`: reload the seed
- `GET /api/dev/state`: DB probe (balances, cards, transfer plans, statement downloads, tool audit log)
