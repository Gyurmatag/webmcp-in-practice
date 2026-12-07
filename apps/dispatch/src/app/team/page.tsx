import type { Metadata } from 'next';
import { PageHeader, Panel, SKILL_COLOR } from '@/components/ui';
import { NEXT_MONDAY, THIS_MONDAY, TODAY, formatDay, weekDays } from '@/domain/calendar';
import { teamOverview } from '@/server/services/team';
import { currentUser } from '@/server/session';
import { ReportAbsenceForm } from './ReportAbsenceForm';
import { TeamTools } from './TeamTools';

export const metadata: Metadata = { title: 'Team' };
export const dynamic = 'force-dynamic';

function Bar({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-black/8">
        <div className="h-full rounded-full bg-navy" style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <span className="w-10 text-sm font-semibold tabular">{pct}%</span>
    </div>
  );
}

export default async function TeamPage() {
  const user = await currentUser();
  const { technicians, absences } = await teamOverview();
  const thisWeek = weekDays(THIS_MONDAY);
  const nextWeek = weekDays(NEXT_MONDAY);
  const absentOn = (tech: string, date: string) => absences.find((a) => a.technician_id === tech && a.date === date);
  const upcoming = absences.filter((a) => a.date >= TODAY);

  return (
    <>
      <PageHeader title="Team" subtitle="Technicians, availability and utilization. Teams are the regions." />
      <main className="grid grid-cols-[1fr_380px] gap-5 px-8 pb-10">
        <div className="space-y-5">
          <div className="overflow-hidden rounded-2xl border border-line bg-white">
            <table className="w-full text-sm" data-testid="team-table">
              <thead className="bg-panel text-left text-xs font-semibold text-muted">
                <tr>
                  <th className="px-4 py-2.5">Technician</th>
                  <th className="px-4 py-2.5">Team</th>
                  <th className="px-4 py-2.5">Skills</th>
                  <th className="px-4 py-2.5">This week</th>
                  {thisWeek.map((d) => (
                    <th key={d} className={`px-1 py-2.5 text-center ${d === TODAY ? 'text-red' : ''}`}>
                      {formatDay(d).slice(0, 3)}
                    </th>
                  ))}
                  <th className="px-4 py-2.5">Next week</th>
                </tr>
              </thead>
              <tbody>
                {technicians.map((t) => (
                  <tr key={t.id} className="border-t border-line" data-testid={`team-${t.id}`}>
                    <td className="px-4 py-3 font-bold">{t.label}</td>
                    <td className="px-4 py-3">{t.region}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        {t.skills.map((s) => (
                          <span key={s} className="inline-flex items-center gap-1 text-xs font-semibold text-muted">
                            <span className="h-2 w-2 rounded-full" style={{ background: SKILL_COLOR[s] }} /> {s}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Bar pct={t.this_week.utilization_pct} />
                    </td>
                    {thisWeek.map((d) => {
                      const a = absentOn(t.id, d);
                      return (
                        <td key={d} className="px-1 py-3">
                          <div
                            className={`mx-auto h-6 w-9 rounded-md ${a ? 'absent-hatch' : d < TODAY ? 'bg-black/5' : 'bg-green/20'}`}
                            title={a ? `Absent · ${a.reason}` : d < TODAY ? 'Past' : 'Working'}
                            data-testid="day"
                            data-date={d}
                            data-absent={a ? a.reason : undefined}
                          />
                        </td>
                      );
                    })}
                    <td className="px-4 py-3">
                      <Bar pct={t.next_week.utilization_pct} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Panel title="Absences">
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted">None planned.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-2 text-sm" data-testid="absences">
                {upcoming.map((a) => (
                  <li key={`${a.technician_id}${a.date}`} className="rounded-xl bg-white px-3 py-2">
                    <span className="font-bold">Technician {a.technician_id.slice(2)}</span> · {formatDay(a.date)} · {a.reason}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted">Next week: {formatDay(nextWeek[0]!)} – {formatDay(nextWeek[4]!)}.</p>
          </Panel>
        </div>
        <div>
          <Panel title="Report absence">
            {user.role === 'dispatcher' ? (
              <ReportAbsenceForm technicians={technicians.map((t) => t.label)} />
            ) : (
              <p className="text-sm text-muted">Only dispatchers can record absences. Switch the role to dispatcher.</p>
            )}
          </Panel>
        </div>
      </main>
      <TeamTools />
    </>
  );
}
