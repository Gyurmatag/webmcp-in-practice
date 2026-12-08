import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { inputClassName } from '@/components/ui/input';
import { selectClassName } from '@/components/ui/native-select';
import { categoryLabel } from '@/domain/categories';
import { formatAmount } from '@/domain/money';
import { cn } from '@/lib/utils';
import { ToolBadge } from './ToolBadge';

/** App-level building blocks on top of the shadcn/ui primitives in components/ui. */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-6 px-10 pt-10 pb-8">
      <div className="min-w-0">
        <h1 className="text-3xl">{title}</h1>
        {subtitle && <p className="mt-1.5 text-base text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {actions}
        <ToolBadge />
      </div>
    </header>
  );
}

export function Main({ children }: { children: React.ReactNode }) {
  return <main className="px-10 pb-12">{children}</main>;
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
  'h-14 pl-[0.6em] text-center text-2xl font-bold tracking-[0.6em] tabular placeholder:font-normal placeholder:text-foreground/25 focus-visible:border-red focus-visible:ring-red/20',
);
export const CODE_PLACEHOLDER = '••••••';

export function Amount({ value, currency, sign = false, className = '' }: { value: number; currency: string; sign?: boolean; className?: string }) {
  return <span className={cn('tabular whitespace-nowrap', value > 0 && sign && 'text-green-dark', className)}>{formatAmount(value, currency, { sign })}</span>;
}

export function CategoryTag({ category }: { category: string }) {
  return (
    <Badge variant="secondary" className="font-medium text-secondary-foreground/80">
      {categoryLabel(category)}
    </Badge>
  );
}

const STATUS_STYLE: Record<string, string> = {
  active: 'bg-green/12 text-green-dark',
  completed: 'bg-green/12 text-green-dark',
  submitted: 'bg-green/12 text-green-dark',
  frozen: 'bg-blue/10 text-blue',
  awaiting_confirmation: 'bg-red-tint text-red-dark',
  blocked: 'bg-foreground/8 text-foreground',
  cancelled: 'bg-foreground/6 text-muted-foreground',
};
const STATUS_LABEL: Record<string, string> = { awaiting_confirmation: 'Awaiting your confirmation' };

export function StatusPill({ status }: { status: string }) {
  return (
    <Badge variant="secondary" className={STATUS_STYLE[status]} data-testid="status">
      {STATUS_LABEL[status] ?? status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

/** An inline notice: what went wrong (or right) and what to do next. */
export function Notice({ tone = 'error', className, ...rest }: { tone?: 'error' | 'success' | 'info' } & React.ComponentProps<'p'>) {
  const tones = {
    error: 'border-destructive/20 bg-red-tint/70 text-red-dark',
    success: 'border-green/25 bg-green/8 text-green-dark',
    info: 'border-border bg-accent text-foreground',
  };
  return <p className={cn('rounded-lg border px-4 py-3 text-sm font-semibold', tones[tone], className)} {...rest} />;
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
