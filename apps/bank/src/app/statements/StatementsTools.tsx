'use client';

import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useMemo } from 'react';
import { useToast } from '@/components/Toasts';
import { statementTools } from '@/tools/statements';

/** get_statement: resolves the month, then downloads the PDF in the page like a click would. */
export function StatementsTools() {
  const toast = useToast();
  const tools = useMemo(
    () =>
      statementTools({
        download(ref) {
          const a = document.createElement('a');
          a.href = ref.url;
          a.download = ref.file;
          document.body.append(a);
          a.click();
          a.remove();
          document.querySelector(`[data-statement="${ref.account_id}:${ref.month}"]`)?.scrollIntoView({ block: 'center' });
          toast({ tone: 'agent', title: 'Your assistant downloaded a statement', body: `${ref.account}, ${ref.label} (${ref.file})` });
        },
      }),
    [toast],
  );
  useWebMCPTools(tools);
  return null;
}
