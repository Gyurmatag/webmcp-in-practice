'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { session } from '@/lib/api';
import { useRole } from './RoleContext';

/**
 * Demo sign-in. Signed in as Demo customer, or browsing as a guest. A guest gets read-only tools only, and the
 * server refuses a guest's holds, cancellations and refund requests too.
 */
export function RoleSwitch() {
  const role = useRole();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const signedIn = role === 'customer';

  const toggle = () =>
    startTransition(async () => {
      await session.setRole(signedIn ? 'guest' : 'customer');
      router.refresh();
    });

  return (
    <div className="flex items-center gap-3 text-sm whitespace-nowrap" data-testid="role-switch" data-role={role}>
      <span className="hidden text-muted-foreground lg:inline">{signedIn ? 'Demo customer' : 'Browsing as a guest'}</span>
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        className="rounded-md px-2 py-1 font-semibold text-foreground transition-[color,transform] outline-none hover:text-red-dark focus-visible:ring-2 focus-visible:ring-ring/40 active:scale-[0.97] disabled:opacity-50"
      >
        {signedIn ? 'Sign out' : 'Sign in'}
      </button>
    </div>
  );
}
