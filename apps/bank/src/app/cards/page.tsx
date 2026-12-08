import { Main, PageHeader, Panel, StatusPill } from '@/components/common';
import { cardLabel, listCards } from '@/server/services/cards';
import { listAccounts } from '@/server/services/accounts';
import { currentUser } from '@/server/session';
import { CardActions } from './CardActions';
import { CardsTools } from './CardsTools';
import { ReportLostCardForm } from './ReportLostCardForm';

export const metadata = { title: 'Cards' };

export default async function CardsPage() {
  const user = await currentUser();
  const [cards, accounts] = await Promise.all([listCards(user.id), listAccounts(user.id)]);
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? id;

  return (
    <>
      <CardsTools />
      <PageHeader title="Cards" subtitle="Freeze a card for a while, or block it for good if it is lost or stolen." />
      <Main>
        <div className="grid grid-cols-2 gap-6">
          {cards.map((c) => (
            <Panel key={c.id}>
              <div className="flex items-center gap-6">
              <div
                className={`relative h-[132px] w-[210px] shrink-0 overflow-hidden rounded-xl p-4 text-white ${
                  c.status === 'blocked' ? 'bg-muted-foreground' : c.kind === 'credit' ? 'bg-navy-soft' : 'bg-navy'
                } ${c.status === 'frozen' ? 'opacity-60' : ''}`}
                data-testid={`card-${c.last4}`}
              >
                <div className="text-sm font-semibold text-white/70">{c.kind === 'credit' ? 'Credit' : 'Debit'}</div>
                <div className="absolute bottom-4 left-4 font-mono text-lg tracking-widest">•••• {c.last4}</div>
                <div className="absolute right-4 bottom-4 text-xs text-white/60">{c.expires}</div>
                {c.status === 'frozen' && <div className="absolute top-4 right-4 text-sm font-semibold">Frozen</div>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-3">
                  <h2 className="text-lg">{cardLabel(c)}</h2>
                  <StatusPill status={c.status} />
                </div>
                <div className="mt-1 text-sm text-muted-foreground">
                  Linked to {accountName(c.account_id)}
                  {c.block_reason ? ` · reported ${c.block_reason}` : ''}
                </div>
                <div className="mt-4">
                  <CardActions id={c.id} status={c.status} />
                </div>
              </div>
              </div>
            </Panel>
          ))}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-6">
          <Panel title="Report a lost or stolen card">
            <ReportLostCardForm options={cards.filter((c) => c.status !== 'blocked').map((c) => ({ id: c.id, label: cardLabel(c) }))} />
          </Panel>
        </div>
      </Main>
    </>
  );
}
