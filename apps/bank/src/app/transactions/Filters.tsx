'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SearchIcon } from 'lucide-react';
import { inputClass, selectClass } from '@/components/common';
import { Button } from '@/components/ui/button';

const PERIODS = ['this month', 'last month', 'last 3 months', 'this year', 'all'];

export function Filters() {
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get('query') ?? '');
  const [period, setPeriod] = useState(params.get('period') ?? '');

  // Follow the URL when an agent changes the search
  useEffect(() => {
    setQuery(params.get('query') ?? '');
    setPeriod(params.get('period') ?? '');
  }, [params]);

  const apply = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    next.delete('page');
    router.push(`/transactions?${next.toString()}`, { scroll: false });
  };

  return (
    <form
      className="flex flex-wrap items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        apply({ query, period });
      }}
    >
      <div className="relative w-full max-w-xs">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        className={`${inputClass} pl-9`}
        placeholder="Merchant, category or text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search"
        name="query"
      />
      </div>
      <input
        className={`${inputClass} max-w-[200px]`}
        placeholder="Period, e.g. last month"
        value={period}
        onChange={(e) => setPeriod(e.target.value)}
        list="periods"
        aria-label="Period"
        name="period"
      />
      <datalist id="periods">
        {PERIODS.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <select className={`${selectClass} max-w-[170px]`} value={params.get('type') ?? 'any'} onChange={(e) => apply({ type: e.target.value === 'any' ? '' : e.target.value })} aria-label="Type">
        <option value="any">All types</option>
        <option value="card_payment">Card payments</option>
        <option value="transfer">Transfers</option>
        <option value="income">Income</option>
      </select>
      <select className={`${selectClass} max-w-[150px]`} value={params.get('sort') ?? 'newest'} onChange={(e) => apply({ sort: e.target.value === 'newest' ? '' : e.target.value })} aria-label="Sort">
        <option value="newest">Newest first</option>
        <option value="largest">Largest first</option>
      </select>
      <Button variant="secondary" className="h-10 px-5" type="submit">
        Search
      </Button>
    </form>
  );
}
