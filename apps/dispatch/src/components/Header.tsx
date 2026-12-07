'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { TODAY, formatDayLong } from '@/domain/calendar';
import { AgentActivity } from './AgentActivity';
import { RoleSwitch } from './RoleSwitch';
import { ToolBadge } from './ToolBadge';

const NAV = [
  { href: '/board', label: 'Board' },
  { href: '/jobs', label: 'Jobs' },
  { href: '/team', label: 'Team' },
  { href: '/audit', label: 'Audit log' },
];

export function Header() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-8 bg-navy px-6 text-white">
      <Link href="/board" className="font-heading text-[17px] font-bold whitespace-nowrap">
        Dispatch board <span className="font-body text-sm font-semibold text-white/55">(demo)</span>
      </Link>
      <nav className="flex h-full items-stretch gap-1">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center border-b-[3px] px-3 text-sm font-semibold transition-colors ${
                active ? 'border-red text-white' : 'border-transparent text-white/65 hover:text-white'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-4">
        <AgentActivity />
        <span className="text-sm text-white/65 tabular" data-testid="today">
          {formatDayLong(TODAY)}
        </span>
        <RoleSwitch />
        <ToolBadge />
      </div>
    </header>
  );
}
