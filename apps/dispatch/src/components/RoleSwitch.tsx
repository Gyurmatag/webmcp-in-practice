'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { ROLES, type Role } from '@/domain/session';
import { session } from '@/lib/api';
import { useRole } from './RoleContext';

/** Demo role switch. The viewer role gets read-only tools only; the server refuses its writes too. */
export function RoleSwitch() {
  const role = useRole();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const choose = (next: Role) => {
    if (next === role) return;
    startTransition(async () => {
      await session.setRole(next);
      router.refresh();
    });
  };

  return (
    <div className="flex rounded-full bg-white/10 p-0.5 text-xs font-bold ring-1 ring-white/10" role="radiogroup" aria-label="Role" data-testid="role-switch">
      {ROLES.map((r) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={r === role}
          disabled={pending}
          onClick={() => choose(r)}
          className={`rounded-full px-3 py-1 capitalize outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/50 ${r === role ? 'bg-white text-navy shadow-sm' : 'text-white/65 hover:text-white'}`}
        >
          {r}
        </button>
      ))}
    </div>
  );
}
