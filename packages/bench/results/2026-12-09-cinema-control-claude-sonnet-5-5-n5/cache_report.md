# Prompt-cache report (#27)

From the runs' stream logs (kept locally, not in git): `node src/cache-report.ts results/2026-12-09-cinema-control-claude-sonnet-5-5-n5 --md`.

| run | task | mode | success | tokens (med) | model calls (med) | cost (med) | cost (total) | cache read | cache write | cache breaks/run med (min–max) | ToolSearch calls/run med (min–max) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-09-cinema-control-claude-sonnet-5-5-n5 | 4 | ui_automation | 5/5 | 175,707 | 9 | $0.095 | $0.479 | 786,132 | 88,488 | 0 (0–0) | 0 (0–0) |
| 2026-12-09-cinema-control-claude-sonnet-5-5-n5 | 4 | webmcp | 5/5 | 108,020 | 6 | $0.113 | $0.621 | 411,633 | 135,886 | 2 (2–2) | 0 (0–0) |
| 2026-12-09-cinema-control-claude-sonnet-5-5-n5 | 8 | ui_automation | 5/5 | 104,399 | 7 | $0.058 | $0.284 | 449,454 | 50,579 | 0 (0–0) | 0 (0–0) |
| 2026-12-09-cinema-control-claude-sonnet-5-5-n5 | 8 | webmcp | 5/5 | 111,589 | 7 | $0.137 | $0.760 | 382,253 | 172,565 | 3 (3–3) | 0 (0–0) |
