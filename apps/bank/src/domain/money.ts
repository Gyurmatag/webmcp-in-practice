export const CURRENCIES = ['HUF', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];

/** Demo conversion rate, fixed so totals are deterministic. */
export const EUR_HUF_RATE = 389.4;

/** Amounts are stored in minor units (×100) for every currency. */
export function toMinor(major: number): number {
  return Math.round(major * 100);
}

export function fromMinor(minor: number): number {
  return minor / 100;
}

export function decimals(currency: string): number {
  return currency === 'HUF' ? 0 : 2;
}

export function formatAmount(major: number, currency: string, opts: { sign?: boolean } = {}): string {
  const d = decimals(currency);
  const abs = Math.abs(major).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const sign = major < 0 ? '−' : opts.sign && major > 0 ? '+' : '';
  return `${sign}${abs} ${currency}`;
}

export function formatMinor(minor: number, currency: string, opts: { sign?: boolean } = {}): string {
  return formatAmount(fromMinor(minor), currency, opts);
}

/**
 * Accept raw amounts: 25000, "25,000", "25 000 HUF", "25.000", "1,234.50 EUR", "25k".
 * Returns NaN when the input is not an amount.
 */
export function parseAmount(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return Number.NaN;
  let s = raw.trim().toLowerCase().replace(/huf|eur|ft|€|forint|euro/g, '').replace(/ /g, ' ').trim();
  let factor = 1;
  if (/k$/.test(s)) {
    factor = 1000;
    s = s.slice(0, -1).trim();
  }
  const negative = /^[-−]/.test(s);
  s = s.replace(/^[-−+]/, '').trim();
  if (/^\d{1,3}([ ,.]\d{3})+([.,]\d{1,2})?$/.test(s)) {
    // thousands separators, optional decimals with the other separator
    const decimalsMatch = /([.,])(\d{1,2})$/.exec(s);
    let intPart = s;
    let frac = '';
    if (decimalsMatch && !/[ ,.]\d{3}$/.test(s)) {
      intPart = s.slice(0, -decimalsMatch[0].length);
      frac = decimalsMatch[2]!;
    }
    s = intPart.replace(/[ ,.]/g, '') + (frac ? `.${frac}` : '');
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    s = s.replace(',', '.');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return Number.NaN;
  const n = Number(s) * factor;
  return negative ? -n : n;
}

export function maskIban(iban: string): string {
  const compact = iban.replace(/\s/g, '');
  return `${compact.slice(0, 4)} •••• ${compact.slice(-4)}`;
}
