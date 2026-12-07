import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, PriorityBadge, SkillTag, StatusPill } from '@/components/ui';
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
        {error && <p className="rounded-xl bg-red/10 px-4 py-3 text-sm font-semibold text-red-dark">{error}</p>}
        {result && (
          <div className="overflow-hidden rounded-2xl border border-line bg-white">
            <table className="w-full text-sm" data-testid="jobs-table">
              <thead className="bg-panel text-left text-xs font-semibold text-muted">
                <tr>
                  <th className="px-4 py-2.5">Job</th>
                  <th className="px-4 py-2.5">Title</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Priority</th>
                  <th className="px-4 py-2.5">Skill</th>
                  <th className="px-4 py-2.5">Region</th>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5">Slot</th>
                </tr>
              </thead>
              <tbody>
                {result.jobs.map((j) => (
                  <tr key={j.job} className="border-t border-line hover:bg-canvas" data-testid="job-row" data-job={j.job}>
                    <td className="px-4 py-2.5 font-bold tabular">
                      <Link href={`/jobs/${j.job.slice(2)}`} className="hover:text-red">
                        {j.job}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      <Link href={`/jobs/${j.job.slice(2)}`} className="font-semibold hover:text-red">
                        {j.title}
                      </Link>
                      {'customer_note' in j && j.customer_note && <div className="mt-0.5 text-xs text-muted">“{j.customer_note}”</div>}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusPill status={j.status as JobStatus} />
                    </td>
                    <td className="px-4 py-2.5">
                      <PriorityBadge priority={j.priority as Priority} />
                    </td>
                    <td className="px-4 py-2.5">
                      <SkillTag skill={j.skill as Skill} />
                    </td>
                    <td className="px-4 py-2.5">{j.region}</td>
                    <td className="px-4 py-2.5 text-muted">{j.customer}</td>
                    <td className="px-4 py-2.5 text-muted tabular">{j.slot}</td>
                  </tr>
                ))}
                {result.jobs.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-muted">
                      No jobs match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {next && (
          <div className="flex justify-end">
            <Link href={`/jobs?${next}`} className="text-sm font-bold hover:text-red">
              Next page →
            </Link>
          </div>
        )}
      </main>
      <JobsTools />
    </>
  );
}
