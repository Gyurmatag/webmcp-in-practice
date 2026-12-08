import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { inputClassName } from '@/components/ui/input';
import { selectClassName } from '@/components/ui/native-select';
import type { JobStatus, Priority, Skill } from '@/domain/calendar';
import { cn } from '@/lib/utils';

/** App-level building blocks on top of the shadcn/ui primitives in components/ui. */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-6 px-8 pt-8 pb-6">
      <div className="min-w-0">
        <h1 className="text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-base text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-3">{actions}</div>}
    </header>
  );
}

/** A titled card. `size="sm"` for the narrow side columns. */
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

export const SKILL_COLOR: Record<Skill, string> = { electrical: 'var(--color-blue)', gas: 'var(--color-navy)', hvac: 'var(--color-green)' };

export function SkillDot({ skill, className }: { skill: Skill; className?: string }) {
  return <span className={cn('inline-block size-2 shrink-0 rounded-full', className)} style={{ background: SKILL_COLOR[skill] }} aria-hidden />;
}

export function SkillTag({ skill }: { skill: Skill }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <SkillDot skill={skill} />
      {skill}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  if (priority === 'urgent') return <Badge>urgent</Badge>;
  return (
    <Badge variant="outline" className={priority === 'low' ? 'text-muted-foreground' : ''}>
      {priority}
    </Badge>
  );
}

const STATUS_STYLE: Record<JobStatus, string> = {
  unassigned: 'bg-red-tint text-red-dark',
  scheduled: 'bg-blue/10 text-blue',
  done: 'bg-green/12 text-green-dark',
  cancelled: 'bg-foreground/6 text-muted-foreground',
};

export function StatusPill({ status }: { status: JobStatus }) {
  return (
    <Badge variant="secondary" className={STATUS_STYLE[status]} data-testid="status">
      {status.charAt(0).toUpperCase() + status.slice(1)}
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

/** The empty state of a list or a table. */
export function Empty({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn('rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground', className)}>{children}</p>;
}
