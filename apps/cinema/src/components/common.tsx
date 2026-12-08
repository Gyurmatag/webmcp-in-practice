import Link from 'next/link';
import { inputClassName } from '@/components/ui/input';
import { selectClassName } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';

/** App-level building blocks on top of the shadcn/ui primitives in components/ui. */

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <main className={cn('mx-auto w-full max-w-[1280px] px-5 pt-8 pb-16 lg:px-8 lg:pt-10', className)}>{children}</main>;
}

export function PageTitle({ title, subtitle, back }: { title: string; subtitle?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-8">
      {back && (
        <Link href={back.href} className="mb-3 inline-block text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground">
          ‹ {back.label}
        </Link>
      )}
      <h1 className="text-4xl leading-[1.1]">{title}</h1>
      {subtitle && <p className="mt-2 text-lg text-muted-foreground">{subtitle}</p>}
    </div>
  );
}

/** A quiet white surface: no border, a hairline of shadow. */
export function Surface({ className, ...rest }: React.ComponentProps<'section'>) {
  return <section className={cn('rounded-2xl bg-card p-6 ring-1 ring-foreground/[0.06]', className)} {...rest} />;
}

export const inputClass = inputClassName;
export const selectClass = selectClassName;
export const textareaClass = cn(inputClassName, 'h-auto min-h-20 py-2 leading-6');

/** One line of feedback: what happened, or what went wrong and what to do. Text, not a box. */
export function Notice({ tone = 'error', className, ...rest }: { tone?: 'error' | 'success' | 'info' } & React.ComponentProps<'p'>) {
  const tones = { error: 'text-red-dark', success: 'text-green-dark', info: 'text-foreground' };
  return <p className={cn('text-base font-semibold', tones[tone], className)} {...rest} />;
}
