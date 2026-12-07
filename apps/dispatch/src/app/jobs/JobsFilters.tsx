'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { inputBase } from '@/components/ui';
import { PRIORITIES, REGIONS, SKILLS, STATUSES } from '@/domain/calendar';
import { on } from '@/lib/events';

const KEYS = ['query', 'status', 'priority', 'skill', 'region', 'technician', 'when'] as const;

/** Search box and filters. When the assistant runs search_jobs, the list shows the same search. */
export function JobsFilters({ initial }: { initial: Record<string, string | undefined> }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(KEYS.map((k) => [k, initial[k] ?? ''])));

  const go = (next: Record<string, string>) => {
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v)).toString();
    router.replace(qs ? `/jobs?${qs}` : '/jobs');
  };

  useEffect(
    () =>
      on('jobs-search', (input) => {
        const next = Object.fromEntries(KEYS.map((k) => [k, input[k] === undefined || input[k] === null ? '' : String(input[k])]));
        setValues(next);
        go(next);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const select = (key: (typeof KEYS)[number], options: readonly string[], label: string) => (
    <select
      aria-label={label}
      className={`${inputBase} w-40`}
      value={values[key]}
      onChange={(e) => {
        const next = { ...values, [key]: e.target.value };
        setValues(next);
        go(next);
      }}
    >
      <option value="">{label}: any</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );

  return (
    <form
      className="flex flex-wrap items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        go(values);
      }}
    >
      <input
        className={`${inputBase} w-72`}
        placeholder="Search id, title, customer, note"
        value={values.query}
        onChange={(e) => setValues({ ...values, query: e.target.value })}
        aria-label="Search"
      />
      {select('status', STATUSES, 'Status')}
      {select('priority', PRIORITIES, 'Priority')}
      {select('skill', SKILLS, 'Skill')}
      {select('region', REGIONS, 'Region')}
      <input
        className={`${inputBase} w-44`}
        placeholder="When, e.g. this week"
        value={values.when}
        onChange={(e) => setValues({ ...values, when: e.target.value })}
        aria-label="When"
      />
      <button className="rounded-xl bg-navy px-4 py-2 text-sm font-bold text-white">Search</button>
    </form>
  );
}
