import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, SKILL_COLOR } from '@/components/common';
import { NEXT_MONDAY, THIS_MONDAY, formatDay, weekDays } from '@/domain/calendar';
import { boardWeek } from '@/server/services/schedule';
import { currentUser } from '@/server/session';
import { Board } from './Board';
import { BoardTools } from './BoardTools';

export const metadata: Metadata = { title: 'Board' };
export const dynamic = 'force-dynamic';

export default async function BoardPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  await currentUser();
  const week = (await searchParams).week === 'next' ? 'next' : 'this';
  const days = weekDays(week === 'next' ? NEXT_MONDAY : THIS_MONDAY);
  const data = await boardWeek(days);
  const tab = (w: 'this' | 'next', label: string) => (
    <Link
      href={`/board?week=${w}`}
      className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${week === w ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
      aria-current={week === w ? 'page' : undefined}
    >
      {label}
    </Link>
  );
  return (
    <>
      <PageHeader
        title="Board"
        subtitle={`${formatDay(days[0]!)} – ${formatDay(days[4]!)} 2026 · working hours 08:00–18:00`}
        actions={
          <>
            <div className="mr-2 flex items-center gap-4 text-xs font-semibold text-muted-foreground">
              {(['electrical', 'gas', 'hvac'] as const).map((s) => (
                <span key={s} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SKILL_COLOR[s] }} /> {s}
                </span>
              ))}
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-5 rounded-sm border-2 border-dashed border-red bg-red-tint" /> proposal
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-5 rounded-sm border-2 border-green bg-green/12" /> free slot
              </span>
            </div>
            <nav className="flex rounded-lg bg-muted p-[3px]" aria-label="Week">
              {tab('this', 'This week')}
              {tab('next', 'Next week')}
            </nav>
          </>
        }
      />
      <Board data={{ week, days, ...data }} />
      <BoardTools />
    </>
  );
}
