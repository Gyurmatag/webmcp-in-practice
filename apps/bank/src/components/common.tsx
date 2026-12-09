import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { inputClassName } from '@/components/ui/input';
import { selectClassName } from '@/components/ui/native-select';
import { categoryLabel } from '@/domain/categories';
import { formatAmount } from '@/domain/money';
import { cn } from '@/lib/utils';

/** App-level building blocks on top of the shadcn/ui primitives in components/ui. */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-6 px-8 pt-8 pb-6 xl:px-12 xl:pt-11 xl:pb-8">
      <div className="min-w-0">
        <h1 className="text-3xl xl:text-4xl">{title}</h1>
        {subtitle && <p className="mt-2 max-w-5xl text-base text-muted-foreground xl:text-lg">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-3">{actions}</div>}
    </header>
  );
}

export function Main({ children }: { children: React.ReactNode }) {
  return <main className="px-8 pb-12 xl:px-12">{children}</main>;
}

/** A titled card. */
export function Panel({
  title,
  children,
  className,
  aside,
  size,
  ...rest
}: { title?: React.ReactNode; children: React.ReactNode; className?: string; aside?: React.ReactNode; size?: 'default' | 'sm' } & Omit<React.ComponentProps<'div'>, 'title'>) {
  return (
    <Card size={size} className={className} {...rest}>
      {(title || aside) && (
        <CardHeader>
          {title && <CardTitle>{title}</CardTitle>}
          {aside && <CardAction>{aside}</CardAction>}
        </CardHeader>
      )}
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** shadcn/ui field styles for native <input> and <select> elements (WebMCP declarative forms keep native controls). */
export const inputClass = inputClassName;
export const selectClass = selectClassName;

/** The one-time code field of the SCA dialogs: a single native input (people and tests type into it) styled as a code. */
export const codeInputClass = cn(
  inputClassName,
  'h-14 pl-[0.6em] text-center text-2xl font-bold tracking-[0.6em] tabular placeholder:font-normal placeholder:text-foreground/25 focus-visible:border-navy focus-visible:ring-navy/15',
);
export const CODE_PLACEHOLDER = '••••••';

export function Amount({ value, currency, sign = false, className = '' }: { value: number; currency: string; sign?: boolean; className?: string }) {
  return <span className={cn('tabular whitespace-nowrap', value > 0 && sign && 'text-green-dark', className)}>{formatAmount(value, currency, { sign })}</span>;
}

/** The category of a transaction, as quiet text. */
export function CategoryTag({ category }: { category: string }) {
  return <span className="shrink-0 text-sm text-muted-foreground">{categoryLabel(category)}</span>;
}

/** Status as a word, coloured only when it asks for something or is done. No pill. */
const STATUS_STYLE: Record<string, string> = {
  active: 'text-muted-foreground',
  completed: 'text-green-dark',
  submitted: 'text-green-dark',
  frozen: 'text-blue',
  awaiting_confirmation: 'text-red-dark',
  blocked: 'text-foreground',
  cancelled: 'text-muted-foreground',
};
const STATUS_LABEL: Record<string, string> = { awaiting_confirmation: 'Awaiting your confirmation' };

export function StatusPill({ status }: { status: string }) {
  return (
    <span className={cn('shrink-0 text-sm font-semibold', STATUS_STYLE[status])} data-testid="status">
      {STATUS_LABEL[status] ?? status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

/** An inline notice: what went wrong (or right) and what to do next. */
export function Notice({ tone = 'error', className, ...rest }: { tone?: 'error' | 'success' | 'info' } & React.ComponentProps<'p'>) {
  const tones = {
    error: 'bg-red-tint/70 text-red-dark',
    success: 'bg-green/8 text-green-dark',
    info: 'bg-accent text-foreground',
  };
  return <p className={cn('rounded-lg px-4 py-3 text-sm font-semibold', tones[tone], className)} {...rest} />;
}

/** Large figure with a quieter currency suffix: "1,288,890 HUF". */
export function BigAmount({ value, currency, className = '' }: { value: number; currency: string; className?: string }) {
  const formatted = formatAmount(value, currency);
  const cut = formatted.lastIndexOf(' ');
  return (
    <div className={cn('tabular font-heading leading-none font-bold whitespace-nowrap', className)}>
      {formatted.slice(0, cut)}
      <span className="ml-1.5 text-[0.5em] font-semibold opacity-60">{formatted.slice(cut + 1)}</span>
    </div>
  );
}
