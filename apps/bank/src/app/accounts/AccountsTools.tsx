'use client';

import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { accountsTools } from '@/tools/accounts';

export function AccountsTools() {
  const router = useRouter();
  const tools = useMemo(() => accountsTools({ openReview: (url) => router.push(url) }), [router]);
  useWebMCPTools(tools);
  return null;
}
