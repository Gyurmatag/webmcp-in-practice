'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SearchIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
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
    <NativeSelect
      aria-label={label}
      className="w-36"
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
    </NativeSelect>
  );

  return (
    <form
      className="flex flex-wrap items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        go(values);
      }}
    >
      <div className="relative w-72">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          className="pl-9"
          placeholder="Search id, title, customer, note"
          value={values.query}
          onChange={(e) => setValues({ ...values, query: e.target.value })}
          aria-label="Search"
        />
      </div>
      {select('status', STATUSES, 'Status')}
      {select('priority', PRIORITIES, 'Priority')}
      {select('skill', SKILLS, 'Skill')}
      {select('region', REGIONS, 'Region')}
      <Input
        className="w-44"
        placeholder="When, e.g. this week"
        value={values.when}
        onChange={(e) => setValues({ ...values, when: e.target.value })}
        aria-label="When"
      />
      <Button variant="secondary" className="h-10 px-5">
        Search
      </Button>
    </form>
  );
}
