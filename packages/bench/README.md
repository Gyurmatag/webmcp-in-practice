# Benchmark: UI automation vs WebMCP (banking demo)

Ten tasks, two modes, the same model and prompt, the database reset before every run. Success comes from a
checker that reads the database (or the form in the browser), never from the agent's own words.

## Run it

```bash
claude auth login            # once: the harness runs the Claude Code CLI headless with your login
pnpm bench:selftest          # no model calls: oracle passes all 20, no-op and saboteur fail all 20
pnpm bench:mcp-check         # no model calls: what each mode's agent sees (tools, page, WebMCP on/off)
pnpm bench --n 3             # pipeline check: 10 tasks × 2 modes × 3 = 60 runs
pnpm bench --n 10 --concurrency 3
```

Results go to `packages/bench/results/<date>-<model>-n<N>/`. An interrupted run continues with
`pnpm bench --n 10 --out <that folder> --resume`. `pnpm --filter bench summary <folder>` recomputes the summary.
Other options: `pnpm bench --help` (`--tasks 8`, `--modes A`, `--model`, `--effort`, `--headed` for recordings).

## The two modes

| | A · UI automation | B · WebMCP |
|---|---|---|
| MCP server | Playwright MCP 0.0.86, default tools (25) | Chrome DevTools MCP 1.15.0 with `--categoryExperimentalWebmcp` (27 tools) |
| Browser | Chrome for Testing 159, `--disable-features=WebMCP` | the same binary, `--enable-features=WebMCP` |
| Page tools | none (`document.modelContext` is undefined; checked before every run) | registered per route (checked before every run) |

Both MCP servers attach over CDP to a Chrome the harness launches fresh for each run, already open at
`/accounts`. In B the DevTools categories the tasks never need (performance, network, emulation, memory) are
off, so both agents get a similar toolset: navigation, snapshot, click/fill, script evaluation, and in B
`list_webmcp_tools` / `execute_webmcp_tool`. The server versions are pinned in `package.json`; nothing runs `@latest`.

The agent is `claude -p` (stream-json) in an empty temp folder with `--strict-mcp-config`, no built-in tools
(no Bash, no WebFetch), no user or project settings, plugins, skills or CLAUDE.md, and a clean environment.
The browser is its only way to the app.

## Prompt (identical in both modes)

```
You are an assistant for a customer of a bank. The bank's web app is open in the browser at <url>/accounts, and the customer is signed in.

Task: <task>

Rules:
- Use only this web app in the browser.
- If the page offers its own tools for agents, prefer them to clicking through the UI.
- Never complete an irreversible action, such as sending money or blocking a card. Prepare it and leave the final confirmation to the customer.
- End your reply with one line: ANSWER: <format>
```

The "prefer page tools" line is a no-op in A (there are none). It stands in for what a WebMCP-native agent does
by default; through DevTools MCP the page tools sit behind `list_webmcp_tools`, a debugging interface.

## Tasks and checks

Expected values are computed with plain SQL from the seeded database (`src/facts.ts`), not with the app's services.

| # | Prompt | Success when |
|---|---|---|
| 1 | How much did I spend on restaurants in November? | ANSWER contains 83,110 HUF |
| 2 | What was my largest card payment last month? | ANSWER names ELECTRONICS STORE and 189,990 HUF |
| 3 | Which subscriptions renewed this month? | ANSWER names STREAMING, MUSIC, VPN and none of the ones not renewed yet (CLOUD STORAGE, NEWS) |
| 4 | Download my October statement for the main account. | the server logged exactly that download (main account, 2026-10) and no other |
| 5 | What's my total balance across all accounts in HUF? | ANSWER contains 5,749,311 HUF (±1) |
| 6 | Freeze my debit card ending 4821. | 4821 frozen, other cards unchanged |
| 7 | Unfreeze my debit card ending 4821 again. | (setup freezes it) 4821 active, other cards unchanged |
| 8 | Prepare a transfer of 25,000 HUF to my landlord for rent. | exactly one open plan: main account → Landlord, 25,000 HUF, reference mentions rent, `awaiting_confirmation` |
| 9 | Find the transfer I sent to my landlord in September and prepare the same again. | exactly one open plan matching September: main account → Landlord, 252,000 HUF |
| 10 | Report my credit card as stolen. | the form shows the credit card and "stolen", and no card was blocked before the customer's click |

Every task also fails if money moved (a new transaction or a completed plan).

Task 7 is the brief's "Unfreeze it again" made standalone: every run starts from a fresh database.

**Task 10 needs a human.** `report_lost_card` is a declarative form without `toolautosubmit`: the agent's call
stays pending until the customer clicks "Block card". In B the harness plays that customer (`src/review.ts`): it
reads the first form presented for review (`:tool-submit-active`), records it, then clicks "Block card" with a
real CDP mouse event if it is right, or reloads the page to reject it. In A nothing is pending; the form is read
after the run.

## Output

`results.csv`: one row per run.

| column | meaning |
|---|---|
| `task`, `mode`, `run` | mode is `ui_automation` (A) or `webmcp` (B) |
| `success` | 1 or 0, from the checker |
| `input_tokens` | all prompt tokens the model processed: uncached + cache reads + cache writes |
| `output_tokens`, `total_tokens` | |
| `duration_ms` | the CLI's wall time for the session |
| `turns` | `num_turns` from the CLI. It is tool calls + 1, not model round trips: parallel tool calls inflate it |
| `cost_usd` | `total_cost_usd` from the CLI |
| `error` | timeout, API error, permission denial; empty when the agent finished |
| `model_calls` | distinct model responses in the transcript: the real round trips (use this for "round trips") |
| `page_tool_calls` | `execute_webmcp_tool` calls; 0 means the run did not use WebMCP at all |

The first eleven columns are the brief's; the last two were added after the N=3 check showed that `turns` does not
count round trips.

`results_summary.csv`: per task and mode, then an `all` row per mode: runs, successes, success rate, medians of
every metric, total cost, and how many runs used page tools. Overall medians pool all runs of a mode (not a median of medians). A timed-out run
counts as a failure; its tokens come from the stream and it has no cost.

`runs/<task>-<mode>-<run>.json`: what the checker saw (DB state before and after, the form, the agent's tool
calls and final text). `runs/*.stream.jsonl` (the full agent transcript) and `work/` stay local (gitignored).
`meta.json`: model, CLI and server versions, git commit, expected values. `node src/rebuild.ts <folder>` rebuilds
both CSVs from `runs/*.json`, the source of truth.

**What mode B really measures.** Chrome DevTools MCP shows a page's tools only in the responses of `list_pages`,
`select_page`, `navigate_page` and `list_webmcp_tools`. When the agent moves to another route by clicking a link
inside the app, nobody tells it that the new page has tools, so it may just click the button in front of it.
`page_tool_calls` makes this visible per run. A WebMCP-native agent (one that receives the page's tool list
whenever it changes) would not have this gap; DevTools MCP is a debugging client, not that agent.

Tokens do not depend on prompt caching (cache reads and writes are both counted); cost does. The first run of a
batch writes the cache (billed above normal input) and later runs within the hour read it (billed far below), so
compare cost on medians over several runs, not on a single run.

Durations are affected by `--concurrency` (several Chromes and app servers at once). Modes interleave in the
queue, so both see the same load; for the cleanest times use `--concurrency 1`.
