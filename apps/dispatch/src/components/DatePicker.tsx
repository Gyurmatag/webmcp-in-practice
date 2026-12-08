'use client';

import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { TODAY, addDays, formatDayLong, isWorkday, monthName, type ISODate } from '@/domain/calendar';

/**
 * A custom date picker (not <input type="date">), like many real scheduling apps: a button that
 * opens a month grid. Weekends and days outside [min, max] are disabled.
 */
export function DatePicker({ value, onChange, min, max, id }: { value: ISODate; onChange(date: ISODate): void; min: ISODate; max: ISODate; id?: string }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(value.slice(0, 7)); // "2026-12"
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday first
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (ISODate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => addDays(first, i))];
  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(d.toISOString().slice(0, 7));
  };

  return (
    <div className="relative" ref={ref}>
      <button
        id={id}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-left text-base shadow-xs outline-none transition-[border-color,box-shadow] hover:border-foreground/30 focus-visible:border-foreground/60 focus-visible:ring-3 focus-visible:ring-ring/15 aria-expanded:border-foreground/60"
        data-testid="date-picker"
      >
        <span className="truncate tabular">{formatDayLong(value)}</span>
        <CalendarIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open && (
        <div className="absolute top-12 left-0 z-50 w-72 origin-top-left rounded-xl bg-popover p-3 shadow-lg ring-1 ring-foreground/8 animate-in fade-in-0 zoom-in-95 duration-150" role="dialog" aria-label="Choose a date">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground" onClick={() => shift(-1)} aria-label="Previous month">
              <ChevronLeftIcon className="size-4" aria-hidden />
            </button>
            <span className="font-heading text-sm font-bold">
              {monthName(m - 1)} {y}
            </span>
            <button type="button" className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground" onClick={() => shift(1)} aria-label="Next month">
              <ChevronRightIcon className="size-4" aria-hidden />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-2xs font-semibold text-muted-foreground">
            {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((date, i) => {
              if (!date) return <span key={`e${i}`} />;
              const disabled = !isWorkday(date) || date < min || date > max;
              const selected = date === value;
              return (
                <button
                  key={date}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onChange(date);
                    setOpen(false);
                  }}
                  aria-label={formatDayLong(date)}
                  aria-pressed={selected}
                  className={cn(
                    'h-9 rounded-md text-sm tabular transition-colors',
                    selected ? 'bg-primary font-bold text-primary-foreground shadow-xs' : disabled ? 'text-foreground/25' : 'hover:bg-accent',
                    date === TODAY && !selected && 'bg-accent font-bold',
                  )}
                >
                  {Number(date.slice(8))}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
