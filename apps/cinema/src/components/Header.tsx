'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AgentActivity } from './AgentActivity';
import { RoleSwitch } from './RoleSwitch';

const NAV = [
  { href: '/', label: 'Showtimes', match: (p: string) => p === '/' || p.startsWith('/shows') || p.startsWith('/films') },
  { href: '/bookings', label: 'My bookings', match: (p: string) => p.startsWith('/bookings') },
  { href: '/audit', label: 'Audit log', match: (p: string) => p.startsWith('/audit') },
];

/**
 * The audit log is served with `Permissions-Policy: tools=()` (next.config.ts), and a header applies only to the
 * document it arrives with. So /audit is always a full page load (a plain <a>), and so is every link away from it:
 * a client-side navigation would keep the old document, and its policy, on the next page.
 */
function NavLink({ href, fullLoad, ...props }: React.ComponentProps<'a'> & { href: string; fullLoad: boolean }) {
  return fullLoad ? <a href={href} {...props} /> : <Link href={href} {...props} />;
}

/** A translucent bar over the canvas: content scrolls under it, no hard divider. */
export function Header() {
  const pathname = usePathname();
  const onAudit = pathname.startsWith('/audit');
  return (
    <header className="sticky top-0 z-30 bg-canvas/80 backdrop-blur-xl backdrop-saturate-150 supports-[not(backdrop-filter:blur(1px))]:bg-canvas">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-5 px-5 lg:gap-8 lg:px-8">
        <NavLink href="/" fullLoad={onAudit} className="rounded-md font-heading text-lg font-bold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
          Cinema (demo)
        </NavLink>
        <nav className="flex items-center gap-1 lg:gap-2" aria-label="Main">
          {NAV.map((item) => {
            const active = item.match(pathname);
            return (
              <NavLink
                key={item.href}
                href={item.href}
                fullLoad={onAudit || item.href === '/audit'}
                aria-current={active ? 'page' : undefined}
                className={`rounded-md px-2 py-1 text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 ${
                  active ? 'font-bold text-foreground' : 'font-medium text-muted-foreground hover:text-foreground'
                }`}
              >
                {item.label}
              </NavLink>
            );
          })}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-4">
          <AgentActivity />
          <RoleSwitch />
        </div>
      </div>
    </header>
  );
}
