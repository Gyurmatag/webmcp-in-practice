import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Page, PageTitle } from '@/components/common';
import { ServiceError } from '@/server/errors';
import { film as loadFilm, programme } from '@/server/services/catalog';
import { currentUser } from '@/server/session';
import { OnScreen } from '@/components/OnScreen';

export const dynamic = 'force-dynamic';

async function load(id: string) {
  await currentUser();
  try {
    return await loadFilm(decodeURIComponent(id));
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: (await load((await params).id)).title };
}

/** A film: what it is about, when it's on, and what other viewers wrote (text from other people). */
export default async function FilmPage({ params }: { params: Promise<{ id: string }> }) {
  const film = await load((await params).id);
  const shows = (await programme()).filter((s) => s.film_id === film.id && !s.past);
  const days = [...new Set(shows.map((s) => s.date))];
  return (
    // Room below the reviews, so "This week" can sit just under the header with the reviews in view.
    <Page className="pb-36">
      <div className="max-w-[880px]">
      <OnScreen filmId={film.id} film={film.title} />
      <PageTitle title={film.title} back={{ href: '/', label: 'Showtimes' }} subtitle={`${film.genre} · ${film.runtime} min · ${film.rating === 'All ages' ? 'All ages' : `Age ${film.rating}`}`} />
      <p className="max-w-[640px] text-xl leading-8">{film.description}</p>

      <section className="mt-12">
        <h2 className="text-2xl">This week</h2>
        <dl className="mt-4 space-y-2">
          {days.map((d) => (
            <div key={d} className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <dt className="w-28 text-base text-muted-foreground">{shows.find((s) => s.date === d)!.day}</dt>
              <dd className="flex flex-wrap gap-x-4">
                {shows
                  .filter((s) => s.date === d)
                  .map((s) => (
                    <Link key={s.show} href={`/shows/${s.show}`} className="text-base font-semibold tabular underline-offset-4 hover:underline">
                      {s.time}
                    </Link>
                  ))}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-12" data-testid="reviews">
        <h2 className="text-2xl">Audience reviews</h2>
        <p className="mt-1 text-sm text-muted-foreground">Written by viewers. The cinema doesn’t edit them.</p>
        <ul className="mt-6 space-y-6">
          {film.reviews.map((r) => (
            <li key={r.author} data-testid="review">
              <p className="text-base">
                <span className="font-semibold">{r.author}</span>
                <span className="ml-3 text-muted-foreground" aria-label={`${r.stars} out of 5`}>
                  {'★'.repeat(r.stars)}
                  <span className="text-foreground/15">{'★'.repeat(5 - r.stars)}</span>
                </span>
              </p>
              <p className="mt-1 max-w-[640px] text-base leading-7 text-foreground/85">{r.text}</p>
            </li>
          ))}
        </ul>
      </section>
      </div>
    </Page>
  );
}
