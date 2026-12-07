import type { JobStatus, Priority, Skill } from '@/domain/calendar';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-6 px-8 pt-6 pb-4">
      <div>
        <h1 className="text-[30px] leading-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-[15px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-3">{actions}</div>}
    </header>
  );
}

export function Panel({ title, children, className = '', aside }: { title?: React.ReactNode; children: React.ReactNode; className?: string; aside?: React.ReactNode }) {
  return (
    <section className={`rounded-2xl bg-panel p-5 ${className}`}>
      {(title || aside) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-[17px]">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export const SKILL_COLOR: Record<Skill, string> = { electrical: 'var(--color-blue)', gas: 'var(--color-navy)', hvac: 'var(--color-green)' };

export function SkillTag({ skill }: { skill: Skill }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
      <span className="h-2 w-2 rounded-full" style={{ background: SKILL_COLOR[skill] }} />
      {skill}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const styles: Record<Priority, string> = {
    urgent: 'bg-red text-white',
    normal: 'bg-white text-black',
    low: 'bg-white text-muted',
  };
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${styles[priority]}`}>{priority}</span>;
}

export function StatusPill({ status }: { status: JobStatus }) {
  const styles: Record<JobStatus, string> = {
    unassigned: 'bg-red/10 text-red-dark',
    scheduled: 'bg-blue/10 text-blue',
    done: 'bg-green/12 text-green',
    cancelled: 'bg-black/8 text-muted',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${styles[status]}`} data-testid="status">
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

export const buttonClass = {
  primary:
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-red px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-red-dark disabled:opacity-50',
  secondary:
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-black/15 bg-white px-4 py-2 text-sm font-bold text-black transition-colors hover:border-black/40 disabled:opacity-50',
  ghost: 'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold text-muted hover:bg-black/5 hover:text-black',
  small:
    'inline-flex items-center justify-center rounded-lg px-2.5 py-1 text-xs font-bold transition-colors disabled:opacity-50',
};

/** Input styling without a width, for inline filters. */
export const inputBase =
  'rounded-xl border border-line bg-white px-3 py-2 text-[15px] outline-none transition-colors focus:border-navy';
export const inputClass = `w-full ${inputBase}`;
