'use client';

import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useRef } from 'react';
import { transactionsTools } from '@/tools/transactions';

type Params = Record<string, string | number | undefined>;

/** Registers search_transactions and get_spending_summary while /transactions is mounted. */
export function TransactionsTools() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = useRef(searchParams);
  current.current = searchParams;

  const tools = useMemo(() => {
    const show = (params: Params, keys: string[]) => {
      const next = new URLSearchParams(current.current);
      for (const key of keys) next.delete(key);
      for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') next.set(key, String(value));
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    };
    return transactionsTools({
      showSearch: (params) => show(params, ['query', 'period', 'type', 'sort', 'page']),
      showInsights: (params) => show(params, ['ins', 'ins_cat']),
    });
  }, [router, pathname]);

  useWebMCPTools(tools);
  return null;
}
