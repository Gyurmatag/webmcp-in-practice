import type { Metadata } from 'next';
import { PageHeader, Panel, SkillDot } from '@/components/common';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-foreground/8">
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
      <main className="grid grid-cols-[1fr_380px] items-start gap-6 px-8 pb-10">
        <div className="space-y-6">
          <Card className="gap-0 overflow-hidden py-0">
            <Table data-testid="team-table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Technician</TableHead>
                  <TableHead>Team</TableHead>
                  <TableHead>Skills</TableHead>
                  <TableHead>This week</TableHead>
                  {thisWeek.map((d) => (
                    <TableHead key={d} className={`px-1 text-center ${d === TODAY ? 'text-red-dark' : ''}`}>
                      {formatDay(d).slice(0, 3)}
                    </TableHead>
                  ))}
                  <TableHead>Next week</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {technicians.map((t) => (
                  <TableRow key={t.id} data-testid={`team-${t.id}`}>
                    <TableCell className="font-bold">{t.label}</TableCell>
                    <TableCell>{t.region}</TableCell>
                    <TableCell>
                      <div className="flex gap-3">
                        {t.skills.map((s) => (
                          <span key={s} className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                            <SkillDot skill={s} /> {s}
                          </span>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Bar pct={t.this_week.utilization_pct} />
                    </TableCell>
                    {thisWeek.map((d) => {
                      const a = absentOn(t.id, d);
                      return (
                        <TableCell key={d} className="px-1">
                          <div
                            className={`mx-auto h-6 w-9 rounded-md ${a ? 'absent-hatch ring-1 ring-foreground/10' : d < TODAY ? 'bg-foreground/5' : 'bg-green/15'}`}
                            title={a ? `Absent · ${a.reason}` : d < TODAY ? 'Past' : 'Working'}
                            data-testid="day"
                            data-date={d}
                            data-absent={a ? a.reason : undefined}
                          />
                        </TableCell>
                      );
                    })}
                    <TableCell>
                      <Bar pct={t.next_week.utilization_pct} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Panel title="Absences">
            {upcoming.length === 0 ? (
              <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">None planned.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-2 text-sm" data-testid="absences">
                {upcoming.map((a) => (
                  <li key={`${a.technician_id}${a.date}`} className="flex items-center justify-between gap-3 rounded-lg bg-accent px-3 py-2.5">
                    <span className="font-bold">Technician {a.technician_id.slice(2)}</span>
                    <span className="text-muted-foreground">
                      {formatDay(a.date)} · {a.reason}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-xs text-muted-foreground">
              Next week: {formatDay(nextWeek[0]!)} – {formatDay(nextWeek[4]!)}.
            </p>
          </Panel>
        </div>
        <Panel title="Report absence">
          {user.role === 'dispatcher' ? (
            <ReportAbsenceForm technicians={technicians.map((t) => t.label)} />
          ) : (
            <p className="text-sm text-muted-foreground">Only dispatchers can record absences. Switch the role to dispatcher.</p>
          )}
        </Panel>
      </main>
      <TeamTools />
    </>
  );
}
