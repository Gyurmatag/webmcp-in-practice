# Prompt-cache report (#27)

From the runs' stream logs (kept locally, not in git): `node src/cache-report.ts results/2026-12-09-cinema-tool-search-claude-sonnet-5-5-n5 --md`.

| run | task | mode | success | tokens (med) | model calls (med) | cost (med) | cost (total) | cache read | cache write | cache breaks/run med (min–max) | ToolSearch calls/run med (min–max) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-09-cinema-tool-search-claude-sonnet-5-5-n5 (tool search on) | 4 | ui_automation | 5/5 | 143,581 | 10 | $0.102 | $0.522 | 620,165 | 99,273 | 0 (0–0) | 1 (1–1) |
| 2026-12-09-cinema-tool-search-claude-sonnet-5-5-n5 (tool search on) | 4 | webmcp | 5/5 | 88,807 | 9 | $0.063 | $0.393 | 423,315 | 76,110 | 0 (0–0) | 3 (3–3) |
| 2026-12-09-cinema-tool-search-claude-sonnet-5-5-n5 (tool search on) | 8 | ui_automation | 5/5 | 63,101 | 7 | $0.059 | $0.307 | 257,405 | 60,827 | 0 (0–0) | 1 (1–2) |
| 2026-12-09-cinema-tool-search-claude-sonnet-5-5-n5 (tool search on) | 8 | webmcp | 5/5 | 89,498 | 8 | $0.080 | $0.387 | 371,270 | 76,192 | 0 (0–0) | 2 (2–3) |
