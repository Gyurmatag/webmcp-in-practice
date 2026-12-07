'use client';

import { useEffect, useRef, useState } from 'react';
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
        className="flex w-full items-center justify-between rounded-xl border border-line bg-white px-3 py-2 text-left text-[15px] hover:border-navy"
        data-testid="date-picker"
      >
        <span>{formatDayLong(value)}</span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="1.5" y="2.5" width="13" height="12" rx="2" stroke="currentColor" />
          <path d="M1.5 6h13M5 1v3M11 1v3" stroke="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="absolute top-12 left-0 z-50 w-72 rounded-xl border border-line bg-white p-3" role="dialog" aria-label="Choose a date">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className="rounded-lg px-2 py-1 font-bold hover:bg-black/5" onClick={() => shift(-1)} aria-label="Previous month">
              ‹
            </button>
            <span className="text-sm font-bold">
              {monthName(m - 1)} {y}
            </span>
            <button type="button" className="rounded-lg px-2 py-1 font-bold hover:bg-black/5" onClick={() => shift(1)} aria-label="Next month">
              ›
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted">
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
                  className={`h-8 rounded-lg text-sm tabular transition-colors ${
                    selected ? 'bg-red font-bold text-white' : disabled ? 'text-black/25' : 'hover:bg-panel'
                  } ${date === TODAY && !selected ? 'ring-1 ring-navy' : ''}`}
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
