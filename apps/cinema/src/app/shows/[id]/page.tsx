import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Page, PageTitle } from '@/components/common';
import { OnScreen } from '@/components/OnScreen';
import { formatDayLong, formatHuf } from '@/domain/calendar';
import { ServiceError } from '@/server/errors';
import { showDetail } from '@/server/services/catalog';
import { openHold } from '@/server/services/holds';
import { currentUser } from '@/server/session';
import { SeatMap } from './SeatMap';

export const dynamic = 'force-dynamic';

async function load(id: string) {
  const user = await currentUser();
  const hold = await openHold(user);
  try {
    return { show: await showDetail(id, user, hold), hold };
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { show } = await load((await params).id);
  return { title: `${show.film}, ${show.day} ${show.time}` };
}

/** One show: the seat map, and what the customer holds. */
export default async function ShowPage({ params }: { params: Promise<{ id: string }> }) {
  const { show, hold } = await load((await params).id);
  const otherHold = hold && hold.show !== show.show ? hold : null;
  return (
    <Page>
      <OnScreen show={show.show} film={show.film} filmId={show.film_id} when={`${show.day} ${show.time}`} />
      <PageTitle
        title={show.film}
        back={{ href: show.date ? `/?day=${show.date}` : '/', label: 'Showtimes' }}
        subtitle={
          <>
            {formatDayLong(show.date)} · {show.time} · {show.screen} · {show.runtime} min ·{' '}
            <span className="tabular">{formatHuf(show.price)}</span> a seat ·{' '}
            <Link href={`/films/${show.film_id}`} className="font-semibold text-foreground underline-offset-4 hover:underline">
              About the film
            </Link>
          </>
        }
      />
      <SeatMap show={show} otherHold={otherHold} />
    </Page>
  );
}
