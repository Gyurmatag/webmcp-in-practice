'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [
  { href: '/accounts', label: 'Accounts', icon: 'M3 10h18M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z' },
  { href: '/transactions', label: 'Transactions', icon: 'M4 7h16M4 12h16M4 17h10' },
  { href: '/payees', label: 'Payees', icon: 'M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm10 9v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8' },
  { href: '/transfers/new', label: 'New transfer', icon: 'M5 12h14M13 6l6 6-6 6' },
  { href: '/cards', label: 'Cards', icon: 'M3 8h18M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2 10h4' },
  { href: '/statements', label: 'Statements', icon: 'M7 3h7l5 5v13H7V3Zm7 0v5h5M10 13h6M10 17h6' },
  { href: '/loans/apply', label: 'Loans', icon: 'M4 10h16M6 10v7m4-7v7m4-7v7m4-7v7M3 20h18M12 3l9 5H3l9-5Z' },
];

export function Sidebar({ userName }: { userName: string }) {
  const pathname = usePathname();
  const initials = userName
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-sidebar px-4 py-6 text-sidebar-foreground">
      <div className="px-3 pb-8">
        <div className="font-heading text-xl leading-tight font-bold tracking-tight whitespace-nowrap">Online banking</div>
        <div className="mt-1 text-xs text-white/55">Demo · WebMCP reference app</div>
      </div>
      <nav className="flex flex-col gap-1">
        {NAV.map((item) => {
          const active = pathname === item.href || (item.href !== '/transfers/new' && pathname.startsWith(`${item.href}/`));
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring ${
                active ? 'bg-sidebar-accent text-white' : 'text-white/60 hover:bg-white/5 hover:text-white'
              }`}
            >
              {active && <span className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-full bg-red" />}
              <svg viewBox="0 0 24 24" className="size-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={item.icon} />
              </svg>
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex items-center gap-3 rounded-lg border-t border-sidebar-border px-3 pt-5">
        <div className="grid size-9 place-items-center rounded-full bg-white/10 text-xs font-bold ring-1 ring-white/10">{initials}</div>
        <div className="text-sm">
          <div className="font-semibold">{userName}</div>
          <div className="text-xs text-white/45">Signed in</div>
        </div>
      </div>
    </aside>
  );
}
