import { categoryLabel } from '@/domain/categories';
import { formatAmount } from '@/domain/money';
import { ToolBadge } from './ToolBadge';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-6 px-10 pt-9 pb-6">
      <div>
        <h1 className="text-[34px] leading-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
      </div>
      <div className="flex items-center gap-3">
        {actions}
        <ToolBadge />
      </div>
    </header>
  );
}

export function Main({ children }: { children: React.ReactNode }) {
  return <main className="px-10 pb-12">{children}</main>;
}

export function Panel({ title, children, className = '', aside }: { title?: string; children: React.ReactNode; className?: string; aside?: React.ReactNode }) {
  return (
    <section className={`rounded-2xl bg-panel p-6 ${className}`}>
      {(title || aside) && (
        <div className="mb-4 flex items-center justify-between">
          {title && <h2 className="text-lg">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Amount({ value, currency, sign = false, className = '' }: { value: number; currency: string; sign?: boolean; className?: string }) {
  return <span className={`tabular whitespace-nowrap ${value > 0 && sign ? 'text-green' : ''} ${className}`}>{formatAmount(value, currency, { sign })}</span>;
}

export function CategoryTag({ category }: { category: string }) {
  return <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-muted">{categoryLabel(category)}</span>;
}

export function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    active: 'bg-green/12 text-green',
    completed: 'bg-green/12 text-green',
    frozen: 'bg-blue/10 text-blue',
    awaiting_confirmation: 'bg-red/10 text-red-dark',
    blocked: 'bg-black/8 text-black',
    cancelled: 'bg-black/8 text-muted',
  };
  const labels: Record<string, string> = { awaiting_confirmation: 'Awaiting your confirmation' };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${styles[status] ?? 'bg-white text-muted'}`} data-testid="status">
      {labels[status] ?? status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

export const buttonClass = {
  primary: 'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-red px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-red-dark disabled:opacity-50',
  secondary: 'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-black/15 bg-white px-5 py-2.5 text-sm font-bold text-black transition-colors hover:border-black/40 disabled:opacity-50',
  ghost: 'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold text-muted hover:bg-black/5 hover:text-black',
};

export const inputClass =
  'w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[15px] outline-none transition-colors focus:border-navy';

/** Large figure with a quieter currency suffix: "1,288,890 HUF". */
export function BigAmount({ value, currency, className = '' }: { value: number; currency: string; className?: string }) {
  const formatted = formatAmount(value, currency);
  const cut = formatted.lastIndexOf(' ');
  return (
    <div className={`tabular font-heading leading-none font-bold whitespace-nowrap ${className}`}>
      {formatted.slice(0, cut)}
      <span className="ml-1.5 text-[0.5em] font-semibold opacity-60">{formatted.slice(cut + 1)}</span>
    </div>
  );
}
