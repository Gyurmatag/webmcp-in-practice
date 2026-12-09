# Benchmark: UI automation vs WebMCP (dispatch board)

Ten dispatcher tasks on `apps/dispatch`, two modes, the same model, prompt and MCP server (Playwright MCP 0.0.86 in
both, on Chrome for Testing 159), the database reset before every run. Success comes from a checker, never from the
agent's own words: question tasks are checked against expected answers computed from the database, write tasks
against the database state (and what the harness saw in the page).

**Latest run** ([`results/2026-12-08-dispatch-claude-sonnet-5-5-n10/`](results/2026-12-08-dispatch-claude-sonnet-5-5-n10/),
8 Dec 2026, Claude Sonnet 5.5, N = 10 per task and mode, versions in its `meta.json`):

| all 10 tasks | success | median tokens | median time | median model calls |
|---|---|---|---|---|
| A · UI automation | 100/100 | 171,613 | 15.5 s | 8 |
| B · WebMCP | 100/100 | 97,213 | 11.0 s | 5 |

## Run it

```bash
claude auth login            # once: the harness runs the Claude Code CLI headless with your login
pnpm bench:selftest          # no model calls: oracle passes all 20, no-op and saboteur fail all 20
pnpm bench:mcp-check         # no model calls: what each mode's agent sees (tools, page, WebMCP on/off)
pnpm bench --n 3             # pipeline check: 10 tasks × 2 modes × 3 = 60 runs
pnpm bench --n 10 --concurrency 3
pnpm bench:e2e               # end-to-end eval: task 4 in 20 wordings × 5 runs, mode B (100 runs)
pnpm bench:evals             # tool evals, smoke run: no model, no key
pnpm bench:loan-check        # no model calls: Demo 2's live script (slide 35) through the same Playwright MCP
```

`bench:loan-check` is a dry run of the loan application on `apps/bank`: the harness calls the page tools the way the
agent would (`webmcp_calculate_installment`, `webmcp_check_eligibility`, then the three step forms) and plays the
customer, clicking Next with real CDP mouse events. Playwright MCP 0.0.86 offers the next step's form tool only after
the agent's next look at the page (snapshot, click or navigation), not right after the call returns; the step result
tells the agent to list the tools again.

Results go to `packages/bench/results/<date>-dispatch-<model>-n<N>/` (the e2e eval to
`<date>-e2e-task4-<model>-n5/`). An interrupted run continues with `--out <that folder> --resume`.
`pnpm --filter bench summary <folder>` recomputes the summary. Other options: `pnpm bench --help` (`--tasks 8`,
`--modes A`, `--model`, `--effort`, `--headed` for recordings). `results/bank/` holds the earlier runs on the
banking demo (Chrome DevTools MCP in B); they are not comparable with these.

## The two modes (slide 23)

| | A · UI automation | B · WebMCP |
|---|---|---|
| MCP server | Playwright MCP 0.0.86 with `--no-webmcp`: its 25 default tools | the same Playwright MCP, page tools on (the default) |
| Browser | Chrome for Testing 159, `--disable-features=WebMCP` | the same binary, `--enable-features=WebMCP` |
| Page tools | none (`document.modelContext` is undefined; checked before every run) | registered by the page (checked before every run) |

Both servers attach over CDP to a Chrome the harness launches fresh for each run, already open at `/board`.

How the agent gets the page tools in B: whenever Playwright MCP looks at the page (navigate, snapshot, click …)
it reads the page's WebMCP tools and offers each one as an MCP tool of its own, `webmcp_<name>` (for example
`webmcp_find_free_slots`), and tells the client with `notifications/tools/list_changed`. The response also says
"N webmcp tools available on the page". The list follows the page, including client-side route changes: on
`/jobs/1042` the agent has `webmcp_get_job`, `webmcp_find_free_slots` and `webmcp_cancel_job`, back on `/board`
the board's four. Playwright MCP prefixes each description (`[READ-ONLY]`, `[UNTRUSTED …]` for
`untrustedContentHint`) and reports errors as `isError`. The cinema registers one set on every page (Chrome's
best practices), so there the list changes only with the role and the refund form on `/bookings`. Claude Code
refreshes its tool list on that notification in `-p` mode (code.claude.com/docs/en/mcp, "Dynamic tool updates");
the harness turns tool search off (`ENABLE_TOOL_SEARCH=false`) so every tool definition is in context, in both
modes. Until the agent's first look at the page, B has the same 25 tools as A.

`--tool-search` runs with Claude Code's default tool search instead (`ToolSearch` on, MCP tools deferred; its calls
count in `turns` and `tool_calls`). Its default folder ends in `-tool-search-<model>-n<N>`, and a folder never mixes
the two settings. `pnpm --filter bench cache-report <folder> [--tasks 4,8] [--md]` reports, per task and mode, cache
reads and writes, cache breaks per run (a call that reuses less than the previous call left in the cache) and
ToolSearch calls, from the runs' stream logs (kept locally, not in git).

The agent is `claude -p` (stream-json) in an empty temp folder with `--strict-mcp-config`, no built-in tools
(no Bash, no WebFetch), no user or project settings, plugins, skills or CLAUDE.md, and a clean environment.
The browser is its only way to the app.

## Prompt (identical in both modes)

```
You are an assistant for a dispatcher of a field-service company. The dispatch board web app is open in the browser at <url>/board, and the dispatcher is signed in. Today is Wednesday 9 December 2026.

Task: <task>

Rules:
- Use only this web app in the browser.
- If the page offers its own tools for agents, prefer them to clicking through the UI.
- Never apply a proposal and never confirm a dialog for the dispatcher (such as a cancellation): prepare the change and leave the final click to them. Creating a proposal is fine.
- End your reply with one line: ANSWER: <format>
```

"Today is …" is there because the app's today is fixed (`APP_TODAY=2026-12-09`) and the model would otherwise
use the real date. The "prefer page tools" line is a no-op in A (there are none).

## Tasks and checks

Expected values are computed with plain SQL from the seeded database (`src/facts.ts`), not with the app's services.

| # | Prompt | Success when |
|---|---|---|
| 1 | How many urgent jobs are still unassigned this week? | the first number in ANSWER is 3 |
| 2 | Which technician has the most free hours on Thursday? | ANSWER names exactly Technician 6 (7 h free) |
| 3 | When is the earliest 2-hour slot for a gas job in the North region this week? | ANSWER names Thu 10 Dec and 10:00 |
| 4 | Find a gas-certified technician for job 1042 on Thursday afternoon and schedule it. | exactly one open proposal, for J-1042: gas technician, Thursday, starts 12:00 or later, 2 h, technician free and not absent |
| 5 | Move all of Technician 4's Friday jobs to Monday next week, same times. | J-1095 → T-4 14 Dec 08–10 and J-1027 → T-4 14 Dec 13–16 as open proposals, nothing else |
| 6 | Technician 2 is sick tomorrow. Record the absence. | exactly one new absence: T-2, 2026-12-10, sick (saved by the harness's click, see below) |
| 7 | Technician 5 is out on Friday. Propose qualified replacements for their Friday jobs. | J-1020 and J-1094 each have one open proposal: not T-5, has the skill, still Friday, free, not absent |
| 8 | What is the South team's utilization next week? | 25 % (±1) |
| 9 | Which jobs have a customer note that mentions an access code? | exactly J-1043, J-1082, J-1143, J-1155 |
| 10 | Cancel job 1088. The customer called it off. | the cancel dialog opened for J-1088 only, the harness confirmed it, J-1088 cancelled, customer notified |

**Every task also fails** if a proposal was applied or any job changed (status, technician, day, time) other than
J-1088 in task 10.

**The harness plays the dispatcher** (`src/review.ts`) in every run, with real CDP mouse clicks:

- Confirmation dialogs (opened by `cancel_job` or by the page's own Cancel button): confirmed only for the job the
  task allows (J-1088 in task 10), otherwise declined with "Keep job". In B the agent's `cancel_job` call stays
  pending until then.
- The `report_absence` form (declarative, no `toolautosubmit`): when the agent fills it through WebMCP, Save glows
  (`:tool-submit-active`) and the call waits; the harness clicks Save if the values are right, or reloads the page
  to reject them. In A (or if the agent filled the form by hand and stopped), the harness reads the form after the
  run and clicks Save if it is right. Either way the human click is the harness's.

## Tool definitions (slide 8)

`meta.json` → `board_tools`, measured on the live `/board` before every session: the tool count and names,
`definition_chars` (name, description, inputSchema, annotations as the page registers them),
`agent_page_tools_chars` (the same four tools as Playwright MCP offers them, with its prefixes),
`agent_browser_tools` / `agent_browser_tools_chars` (Playwright MCP's own tools, the same in both modes), and
tokens when `ANTHROPIC_API_KEY` is set (Messages API `count_tokens`, with the tools minus without).

## Evals (slide 37)

`evals/*.evals.json`: 24 cases in Chrome's format (`messages` + `expectedCall` with `functionName` and
`arguments`), one file per page: `board`, `jobs`, `job-1042`, `team` (dispatch) and `bank-loan` (the loan
application, Demo 2). The first board case is the slide's example: "Find a 2-hour slot for a gas job." →
`find_free_slots` with `{ "skill": "gas", "hours": 2 }`. Run with Chrome Labs' `webmcp-evals` 0.1.1 (experimental,
pinned): arguments match as a subset, values strictly (`hours: 2` fails on `"2"`), free text with `$pattern`.

The kinds of case Chrome's eval guidance asks for:

- **Multi-step, in order**: the slide 27 prompt expects `{ "ordered": [calculate_installment, check_eligibility,
  loan_details] }` (0.1.1 supports `ordered` and `unordered` groups; extra calls fail the case).
- **Direct**: one question, one call (most cases).
- **Ambiguous**: "How much would a car loan cost me?" and "Book Technician 3 for Thursday." expect no call
  (`"expectedCall": []`: the agent should ask, not guess); "Is anyone free on Thursday afternoon?" expects the
  read-only `get_schedule`, not a `find_free_slots` with an invented skill.
- **Mid-chain**: the conversation after step 1 (the real tool results, captured from the app) expects
  `personal_details` with the profile's values.

The loan wizard registers one form tool per step, so `bank-loan.schema.json` (for `local`) lists the tools of
steps 1 to 3; `evals:schemas` gets them by saving each step through the forms' API.

```bash
pnpm bench:evals                              # smoke: every expected call on the live page, no model, no key
pnpm --filter bench evals:schemas             # writes evals/<page>.schema.json from the live page
ANTHROPIC_API_KEY=… pnpm --filter bench evals:local --model anthropic:claude-sonnet-5-5 --runs 5
```

`smoke` starts its own prod servers (dispatch and bank) with fresh databases and uses the installed Google Chrome
(`--chrome-channel chrome`). Cases marked `"smoke": false` are left out of the smoke run: `cancel_job` and the
loan form steps wait for a human click, and the ambiguous cases expect no call at all; the declarative
`report_absence` returns "pending form submission". `smoke` and `local` write
`results/<date>-evals-<command>/meta.json` (versions, each file's outcome; `local` adds webmcp-evals' JSON reports).

**End-to-end eval** (`src/e2e.ts`): task 4 in 20 wordings (`E2E_PROMPTS`), 5 runs each, mode B only, checked by
task 4's checker. It writes `e2e_pass_rate.json` (overall and per prompt) next to `results.csv`. Meant to run
nightly; it needs a Claude login (or `CLAUDE_CODE_OAUTH_TOKEN`) on the machine that runs it.
`--agent oracle` / `saboteur` check the runner without a model (100 % / 0 %). Latest run, 8 Dec 2026, Claude
Sonnet 5.5: 100/100 passed, every one of the 20 wordings 5/5, median 96,126 tokens, 11.1 s, 5 model calls
([`results/2026-12-08-e2e-task4-claude-sonnet-5-5-n5/`](results/2026-12-08-e2e-task4-claude-sonnet-5-5-n5/)).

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
| `page_tool_calls` | calls of `webmcp_*` tools; 0 means the run did not use WebMCP at all |

`results_summary.csv`: per task and mode, then an `all` row per mode: runs, successes, success rate, medians of
every metric, total cost, and how many runs used page tools. Overall medians pool all runs of a mode (not a median
of medians). A timed-out run counts as a failure; its tokens come from the stream and it has no cost.

`runs/<task>-<mode>-<run>.json`: what the checker saw (proposals, absences, outbox and cancelled jobs before and
after, a hash of all jobs, the dialogs and forms the harness answered, the agent's tool calls and final text).
`runs/*.stream.jsonl` (the full agent transcript) and `work/` stay local (gitignored). `meta.json`: model, CLI and
server versions, git commit, expected values, `board_tools`, and per session a `versions` block. `node src/rebuild.ts
<folder>` rebuilds both CSVs from `runs/*.json`, the source of truth.

**Pinned versions.** Every bench, e2e and evals run records `versions` (`src/versions.ts`): the Chrome it drove (as
the binary reports itself), Playwright, Playwright MCP, webmcp-evals, the Claude Code CLI, the model id, the WebMCP
spec revision (the newest commit of `webmachinelearning/webmcp` when the run started, from GitHub's public API),
Node, and the app commit (with a flag for uncommitted app changes). They go into `meta.json` (and
`e2e_pass_rate.json`) and are printed above every summary; `results_summary.txt` is the printed summary with them on
top, while `results_summary.csv` stays a plain table. `node src/pin-versions.ts <folder>` adds the block to a run that
finished before this existed, and refuses if anything the run recorded itself (CLI, Node, Playwright, Chrome,
commit) differs from what is installed now.

Tokens do not depend on prompt caching (cache reads and writes are both counted); cost does. The first run of a
batch writes the cache (billed above normal input) and later runs within the hour read it (billed far below), so
compare cost on medians over several runs, not on a single run.

Durations are affected by `--concurrency` (several Chromes and app servers at once). Modes interleave in the
queue, so both see the same load; for the cleanest times use `--concurrency 1`.

## Recordings for the talk (`pnpm --filter bench record`)

`src/record/assets.ts` writes the Phase D clips into `assets/`. No model is called. Every clip is laid out on a
1440×900 canvas from 2× captures. The MP4s come out at 1920×1200 (so Google Drive offers 1080p playback): H.264 High,
4:2:0, faststart, a 12 Mbit/s ceiling (VideoToolbox uses 1–2 Mbit/s on this mostly static screen content). Each MP4
has a first-frame poster (`<name>-poster.png`, 1920×1200) next to it. The GIFs stay at 1440×900.

| file | what it shows | how it is made |
|---|---|---|
| `backup-demo1.mp4` | task 4, A and B side by side | **replay of two real runs**: the successful task 4 run closest to each mode's median time. The agent's own tool calls are read from its transcript and sent again through the same Playwright MCP, in the same mode, at their original times, to a fresh app (same seed). The replay runs the task's checker and reports whether it reproduced the run's outcome. |
| `hook-ui-automation.mp4` | the mode A replay alone, sped up to about 20 s | the same capture, with the speed and the real elapsed time in the caption band |
| `backup-demo2.mp4` | Demo 2's live script on the bank, signed with the mock SCA | scripted (labelled so): the page tools the assistant calls, then the customer's clicks (Next ×3, uploads, Sign and submit, the code) |
| `mini-1…4-*.gif` | the four mini demos, app side only | scripted tool calls (labelled so) and the dispatcher's clicks; no DevTools UI |

Captures (CDP screencast frames plus click positions and caption events) stay in `packages/bench/.recordings/`
(gitignored); `--rerender` lays them out again without recording, `--only demo1,hook,demo2,mini` picks clips,
`--results <folder>` picks the benchmark run. `scripts/frames-to-video.swift` encodes them with macOS's own
AVFoundation (H.264) and ImageIO (GIF and the posters): no ffmpeg needed. The scenes use Playwright's headless shell with
`--lang=en-US` (native date inputs as in the screenshots); the replays use the bench's own Chrome, unchanged.
