'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * Live demo 2 uses the loan application only, so the navigation has two items. The other routes (transactions,
 * payees, transfers, cards, statements) and their tools stay: the contract tests and the benchmark use them.
 */
const NAV = [
  { href: '/accounts', label: 'Overview' },
  { href: '/loans/apply', label: 'Loans' },
];

export function Sidebar({ userName }: { userName: string }) {
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 flex h-screen w-44 shrink-0 flex-col bg-sidebar px-3 pt-8 pb-6 text-sidebar-foreground xl:w-60 xl:px-4">
      <div className="px-3 pb-8 font-heading text-base leading-tight font-bold tracking-tight xl:text-xl">
        Online banking
        <span className="block font-sans text-sm font-semibold tracking-normal text-white/60">(demo)</span>
      </div>
      <nav className="flex flex-col gap-0.5">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`rounded-lg px-3 py-2.5 text-[0.9375rem] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring ${
                active ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/5 hover:text-white'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto px-3 text-sm font-semibold text-white/70" title={`Signed in as ${userName}`}>
        {userName}
      </div>
    </aside>
  );
}
