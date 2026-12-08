'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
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
  // Below 1280 px (next to docked DevTools) and below 768 px (live demo 1, two windows side by side) the header
  // tightens up and, at the narrowest, drops the role switch, so it never scrolls sideways.
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-4 bg-navy px-4 text-white xl:gap-8 xl:px-6 shadow-[0_1px_0_rgb(255_255_255/0.06)]">
      <Link href="/board" className="rounded-md font-heading text-base font-bold whitespace-nowrap xl:text-lg outline-none focus-visible:ring-2 focus-visible:ring-white/50">
        Dispatch board <span className="font-sans text-sm font-semibold text-white/50">(demo)</span>
      </Link>
      <nav className="flex h-full items-stretch gap-1">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex items-center px-2 text-sm font-semibold whitespace-nowrap outline-none transition-colors after:absolute after:inset-x-2 after:bottom-0 xl:px-3 xl:after:inset-x-3 after:h-[3px] after:rounded-t-full after:transition-colors focus-visible:text-white focus-visible:after:bg-white/40 ${
                active ? 'text-white after:bg-red' : 'text-white/60 hover:text-white after:bg-transparent'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-2 xl:gap-4">
        <AgentActivity />
        <div className="hidden md:block">
          <RoleSwitch />
        </div>
        <ToolBadge />
      </div>
    </header>
  );
}
