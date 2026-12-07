import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, SKILL_COLOR } from '@/components/ui';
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
      className={`rounded-full px-3 py-1.5 text-sm font-bold ${week === w ? 'bg-navy text-white' : 'text-muted hover:text-black'}`}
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
            <div className="mr-3 flex items-center gap-4 text-xs font-semibold text-muted">
              {(['electrical', 'gas', 'hvac'] as const).map((s) => (
                <span key={s} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SKILL_COLOR[s] }} /> {s}
                </span>
              ))}
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded-sm border-2 border-dashed border-red bg-red/10" /> proposal
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded-sm border-2 border-green bg-green/15" /> free slot
              </span>
            </div>
            <div className="flex rounded-full bg-panel p-1">
              {tab('this', 'This week')}
              {tab('next', 'Next week')}
            </div>
          </>
        }
      />
      <Board data={{ week, days, ...data }} />
      <BoardTools />
    </>
  );
}
