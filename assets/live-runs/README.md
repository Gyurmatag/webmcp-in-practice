# Live runs behind the videos (#32)

Every take recorded on 9 Dec 2026 with `node packages/bench/src/record/live.ts demo1|demo2`, which runs the stage
command (`pnpm demo:live1 --go`, or `pnpm demo:live2 --go --auto-click`) on the demo servers (main `a8243e1`, the #28
build; the 13:13 take on main `5924ee4`, the same apps plus the public-demo merge, with the #35 prompt) with Claude Sonnet 5.5 (`claude-sonnet-5-5`). Nothing is replayed or scripted: the model drives the browser
live. Each folder keeps the run's streams as the agent CLI wrote them (`*.raw.jsonl`, `*.jsonl` with times), the
terminal as it printed (`terminal.log`, seconds from "the agents start now") and, for the takes that became videos,
`take.json` (what `live.ts --render` needs to lay the take out again).

How the videos are made: the browser pages are Chrome's own screencast frames (CDP), at the time Chrome painted them;
the tool-call line under each page and the end card come from the terminal lines, at the time they were printed. The
layout (titles, timer, end card) is drawn by `scripts/frames-to-video.swift`. Real time, nothing sped up, no cuts. It
is not a macOS screen recording (this session has no Screen Recording permission).

| Folder | Time (Budapest) | Video | Result |
| --- | --- | --- | --- |
| `2026-12-09-122617-live1` | 12:26 | none | Both agents held F9–F10 for Space drama, Fri 11 Dec 20:00 (UI 20.5 s, 12 model calls, 226,607 tokens; WebMCP 11.4 s, 5 model calls, 63,479 tokens). Not used: the first recorder version captured one tab per window, and the WebMCP agent switched to another tab (`tabs select`), so its pane never showed its work; the windows were also half of a 5120 px screen, too small to read. The recorder now captures every app tab, and the run tiles the windows at 1440×900. |
| `2026-12-09-122848-live1` | 12:28 | `demo1-live.mp4`, `hook-ui-automation-live.mp4` (its UI side) | Both held F9–F10. UI automation 18.1 s, 10 model calls, 189,547 tokens, 11 browser tool calls. WebMCP 11.4 s, 5 model calls, 63,903 tokens, 4 tool calls (`tabs` ×2, `find_seats`, `hold_seats`). Windows 1440×900. |
| `2026-12-09-123156-live2` | 12:31 | `demo2-live.mp4` | 14.9 s, 7 model calls, 101,935 tokens, 6 tool calls. The 3rd call failed: the model called the page's tool by its own name, `calculate_installment`; Playwright MCP exposes it as `webmcp_calculate_installment`, so the client answered "No such tool available". The next call used the right name. Result: 75,944 HUF a month (under 80,000), application LA-1001 started, step 1 filled by `loan_details`, Next clicked by the harness as the customer (2.7 s after the page asked), draft on step 2 of 5, nothing signed. |
| `2026-12-09-131306-live2` | 13:13 | `demo2-live-full.mp4` | The #35 prompt ("…If it's under 80,000, start the application and fill in what you can from my profile. I'll check each step and click Next."), one take. The agent: 25.5 s, 10 model calls, 164,625 tokens, 10 tool calls: `tabs`, `snapshot`, `calculate_installment` (failed: the bare name again, "No such tool available"), `calculate_installment` (75,944 HUF), `loan_details`, `snapshot`, `personal_details`, `snapshot`, `income_details`, `list_missing_documents` (called while step 3 still waited for the click). The harness clicked Next 3 times, each 2.7 s after the page asked. The agent's answer ends at step 4: it lists the two missing documents, says it cannot upload them and will not sign. After the agent: the harness, as the customer, uploads `payslips.pdf` and `dealer-quote.pdf` (made-up files from `.demo/documents/`) at 28.9 s and 30.6 s, clicks Continue to review at 33.3 s; Review and sign at 33.4 s. LA-1001 is a draft on step 5 of 5, nothing signed. The video's timer stops at the agent's end (25.5 s); the customer's lines show under the done card. |
