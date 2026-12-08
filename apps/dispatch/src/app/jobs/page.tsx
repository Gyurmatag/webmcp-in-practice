import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRightIcon } from 'lucide-react';
import { Notice, PageHeader, PriorityBadge, SkillTag, StatusPill } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { JobStatus, Priority, Skill } from '@/domain/calendar';
import { SearchJobsInput } from '@/domain/schemas';
import { searchJobs } from '@/server/services/jobs';
import { currentUser } from '@/server/session';
import { JobsFilters } from './JobsFilters';
import { JobsTools } from './JobsTools';

export const metadata: Metadata = { title: 'Jobs' };
export const dynamic = 'force-dynamic';

const FILTER_KEYS = ['query', 'status', 'priority', 'skill', 'region', 'technician', 'when', 'page_token'] as const;

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await currentUser();
  const params = await searchParams;
  const raw = Object.fromEntries(FILTER_KEYS.filter((k) => params[k]).map((k) => [k, params[k]]));
  const parsed = SearchJobsInput.safeParse({ ...raw, limit: 20 });
  let result: Awaited<ReturnType<typeof searchJobs>> | null = null;
  let error: string | null = null;
  if (parsed.success) {
    try {
      result = await searchJobs(user, parsed.data);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  } else error = parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('. ');

  const next = result?.next_page_token ? new URLSearchParams({ ...raw, page_token: result.next_page_token } as Record<string, string>).toString() : null;
  return (
    <>
      <PageHeader title="Jobs" subtitle={result ? `${result.total} jobs match` : 'Search jobs'} />
      <main className="space-y-4 px-8 pb-10">
        <JobsFilters initial={raw} />
        {error && <Notice>{error}</Notice>}
        {result && (
          <Card className="gap-0 overflow-hidden py-0">
            <Table data-testid="jobs-table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Job</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Skill</TableHead>
                  <TableHead>Region</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Slot</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.jobs.map((j) => (
                  <TableRow key={j.job} data-testid="job-row" data-job={j.job}>
                    <TableCell className="font-bold tabular">
                      <Link href={`/jobs/${j.job.slice(2)}`} className="hover:text-red-dark">
                        {j.job}
                      </Link>
                    </TableCell>
                    <TableCell className="max-w-[360px] whitespace-normal">
                      <Link href={`/jobs/${j.job.slice(2)}`} className="font-semibold hover:text-red-dark">
                        {j.title}
                      </Link>
                      {'customer_note' in j && j.customer_note && <div className="mt-0.5 truncate text-xs text-muted-foreground">“{j.customer_note}”</div>}
                    </TableCell>
                    <TableCell>
                      <StatusPill status={j.status as JobStatus} />
                    </TableCell>
                    <TableCell>
                      <PriorityBadge priority={j.priority as Priority} />
                    </TableCell>
                    <TableCell>
                      <SkillTag skill={j.skill as Skill} />
                    </TableCell>
                    <TableCell>{j.region}</TableCell>
                    <TableCell className="text-muted-foreground">{j.customer}</TableCell>
                    <TableCell className="text-muted-foreground tabular">{j.slot}</TableCell>
                  </TableRow>
                ))}
                {result.jobs.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={8} className="py-12 text-center text-muted-foreground">
                      No jobs match. Clear a filter or search for something else.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        )}
        {next && (
          <div className="flex justify-end">
            <Button variant="outline" asChild>
              <Link href={`/jobs?${next}`}>
                Next page <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          </div>
        )}
      </main>
      <JobsTools />
    </>
  );
}
