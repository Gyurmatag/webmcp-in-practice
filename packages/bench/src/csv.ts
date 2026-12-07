import fs from 'node:fs';

/**
 * The brief's columns, then two more: `model_calls` (distinct model responses: the real round trips; the CLI's
 * `turns` is tool calls + 1) and `page_tool_calls` (calls of the page's WebMCP tools, `webmcp_*`: did the run use WebMCP at all).
 */
export const RESULT_COLUMNS = ['task', 'mode', 'run', 'success', 'input_tokens', 'output_tokens', 'total_tokens', 'duration_ms', 'turns', 'cost_usd', 'error', 'model_calls', 'page_tool_calls'] as const;
export type ResultRow = Record<(typeof RESULT_COLUMNS)[number], string | number | null | undefined>;

const cell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(columns: readonly string[], rows: Record<string, unknown>[]): string {
  return [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}

export function appendRow(file: string, row: ResultRow) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, RESULT_COLUMNS.join(',') + '\n');
  fs.appendFileSync(file, RESULT_COLUMNS.map((c) => cell(row[c])).join(',') + '\n');
}

/** Minimal RFC 4180 reader (quoted cells, doubled quotes, embedded newlines). */
export function readCsv(file: string): Record<string, string>[] {
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8');
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cur += '"'), i++;
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') row.push(cur), (cur = '');
    else if (ch === '\n') row.push(cur), rows.push(row), (row = []), (cur = '');
    else if (ch !== '\r') cur += ch;
  }
  if (cur || row.length) row.push(cur), rows.push(row);
  const [header, ...body] = rows;
  if (!header) return [];
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}
