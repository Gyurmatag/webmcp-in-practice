import type { Metadata } from 'next';
import { Page, PageTitle } from '@/components/common';
import { listAudit } from '@/server/services/audit';
import { currentUser } from '@/server/session';

export const metadata: Metadata = { title: 'Audit log' };
export const dynamic = 'force-dynamic';

/** Every tool call the page saw (refused ones too) and every change the app made, newest first. */
type Entry = Awaited<ReturnType<typeof listAudit>>[number];

/**
 * The same person or assistant is always written the same way. A cancellation the assistant asked for is the
 * customer's own click in the dialog, so it is the customer's.
 */
function who(e: Entry): string {
  if (e.source === 'tool' || e.actor === 'assistant') return 'Assistant';
  const name = e.actor.replace(/\s*\(.*\)$/, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function kind(e: Entry): string {
  if (e.source === 'tool') return 'tool call';
  return /confirmed for the assistant/.test(e.actor) ? 'asked by the assistant' : 'change';
}

/** A call the customer said no to (kept the booking, discarded the form) was declined, not refused. */
function outcome(e: Entry): 'done' | 'declined' | 'refused' {
  if (e.ok) return 'done';
  return /chose to keep/i.test(e.detail ?? '') || e.action.endsWith(' · cancel') ? 'declined' : 'refused';
}

/** A tool call's detail is "input {json} → message": the JSON in the code font, the message in the body font. */
function Detail({ text }: { text: string | null }) {
  const m = text ? /^input (\{.*?\})(?: → ([\s\S]*))?$/.exec(text) : null;
  if (!m) return <>{text}</>;
  return (
    <>
      <code className="font-mono text-[13px]">{m[1]}</code>
      {m[2] && <> → {m[2]}</>}
    </>
  );
}

export default async function AuditPage() {
  await currentUser();
  const entries = await listAudit({ limit: 200 });
  return (
    <Page>
      <PageTitle title="Audit log" subtitle="Your assistant’s tool calls and every change, newest first." />
      {entries.length === 0 ? (
        <p className="text-lg text-muted-foreground">Nothing yet. Tool calls and changes appear here as they happen.</p>
      ) : (
        <table className="w-full text-left text-base" data-testid="audit-table">
          <thead className="text-sm text-muted-foreground">
            <tr>
              <th className="pb-3 pr-6 font-semibold whitespace-nowrap">Time (UTC)</th>
              <th className="pb-3 pr-6 font-semibold">Who</th>
              <th className="pb-3 pr-6 font-semibold">What</th>
              <th className="pb-3 pr-6 font-semibold">Outcome</th>
              <th className="pb-3 font-semibold">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-foreground/[0.07]">
            {entries.map((e) => (
              <tr key={e.id} className="align-top" data-testid="audit-row" data-action={e.action} data-ok={e.ok}>
                <td className="py-3 pr-6 text-muted-foreground tabular">{e.at.slice(11, 19)}</td>
                <td className="py-3 pr-6 whitespace-nowrap">
                  <span className={who(e) === 'Assistant' ? 'font-semibold text-blue' : 'font-semibold'}>{who(e)}</span>
                  <span className="block text-sm text-muted-foreground">{kind(e)}</span>
                </td>
                <td className="py-3 pr-6 font-mono text-sm whitespace-nowrap">
                  {e.action}
                  {e.ref && <span className="block text-muted-foreground">{e.ref}</span>}
                </td>
                <td className={`py-3 pr-6 text-sm font-semibold ${e.ok ? 'text-green-dark' : outcome(e) === 'declined' ? 'text-foreground' : 'text-red-dark'}`}>{outcome(e)}</td>
                <td className="max-w-[560px] py-3 text-sm [overflow-wrap:anywhere]">
                  <Detail text={e.action.endsWith(' · cancel') && e.detail === 'cancelled' ? 'Form discarded. Nothing was sent.' : e.detail} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
}
