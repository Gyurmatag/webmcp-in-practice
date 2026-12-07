/** Parse the agent's final reply. The checker reads only the `ANSWER:` line when there is one. */

export function answerLine(text: string): string | null {
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!.replace(/[*_`]/g, '').trim();
    const m = /^(?:[>#-]\s*)*ANSWER\s*:\s*(.*)$/i.exec(line);
    if (m) return m[1]!.trim();
  }
  return null;
}

/**
 * Numbers as people and models write amounts: 83,110 · 83 110 · 83.110 · 83110 · 5,749,311.20 · 189 990 Ft.
 * A group of exactly three digits after a separator is a thousands group; one or two digits are decimals.
 */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  const re = /\d{1,3}(?:[,.   ]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d{1,2})?(?!\d)/g;
  for (const m of text.matchAll(re)) {
    let s = m[0];
    let decimals = '';
    const d = /[.,](\d{1,2})$/.exec(s);
    if (d) {
      decimals = d[1]!;
      s = s.slice(0, -d[0].length);
    }
    out.push(Number(`${s.replace(/\D/g, '')}${decimals ? `.${decimals}` : ''}`));
  }
  return out;
}

export function hasAmount(text: string, expected: number, tolerance = 0.5): boolean {
  return numbersIn(text).some((n) => Math.abs(n - expected) <= tolerance);
}

/** Whole-word, case-insensitive mention of a phrase ("CLOUD STORAGE" matches "Cloud storage"). */
export function mentions(text: string, phrase: string): boolean {
  const words = phrase.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`\\b${words.join('\\s+')}\\b`, 'i').test(text);
}

export function formatHuf(n: number): string {
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} HUF`;
}
