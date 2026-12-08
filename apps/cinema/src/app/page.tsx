import Link from 'next/link';
import { Page, PageTitle } from '@/components/common';
import { BOOKABLE_DAYS, TODAY, dayOfMonth, formatDay, weekdayShort } from '@/domain/calendar';
import type { Showtime } from '@/domain/types';
import { films, programme } from '@/server/services/catalog';
import { currentUser } from '@/server/session';
import { HomeTools } from './HomeTools';

export const dynamic = 'force-dynamic';

const FEW = 20;

/** Showtimes: one day at a time, a row per film, a button per show with the seats left. */
export default async function ShowtimesPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  await currentUser();
  const { day: requested } = await searchParams;
  const day = requested && BOOKABLE_DAYS.includes(requested) ? requested : TODAY;
  const [all, list] = await Promise.all([programme(), films()]);
  const shows = all.filter((s) => s.date === day);

  return (
    <Page>
      <HomeTools />
      <PageTitle title="Showtimes" subtitle={`This week, ${formatDay(BOOKABLE_DAYS[0]!)} – ${formatDay(BOOKABLE_DAYS.at(-1)!)}. Pick a time to choose your seats.`} />

      <nav className="mb-10 flex gap-1.5" aria-label="Day" data-testid="day-strip">
        {BOOKABLE_DAYS.map((d) => {
          const active = d === day;
          return (
            <Link
              key={d}
              href={d === TODAY ? '/' : `/?day=${d}`}
              aria-current={active ? 'date' : undefined}
              className={`flex w-16 flex-col items-center rounded-xl py-2 transition-[color,background-color,transform] active:scale-[0.97] ${
                active ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground'
              }`}
            >
              <span className="text-sm font-semibold">{d === TODAY ? 'Today' : weekdayShort(d)}</span>
              <span className="text-xl font-bold tabular">{dayOfMonth(d)}</span>
            </Link>
          );
        })}
      </nav>

      <div className="divide-y divide-foreground/[0.07]">
        {list.map((film) => {
          const times = shows.filter((s) => s.film_id === film.id);
          if (!times.length) return null;
          return (
            <section key={film.id} className="grid gap-4 py-7 first:pt-0 md:grid-cols-[minmax(220px,300px)_1fr] md:gap-8" data-testid="film-row" data-film={film.id}>
              <div>
                <h2 className="text-2xl leading-tight">
                  <Link href={`/films/${film.id}`} className="transition-colors hover:text-red-dark">
                    {film.title}
                  </Link>
                </h2>
                <p className="mt-1 text-base text-muted-foreground">
                  {film.genre} · {film.runtime} min · {film.rating === 'All ages' ? 'All ages' : `Age ${film.rating}`}
                </p>
              </div>
              <ul className="flex flex-wrap gap-3">
                {times.map((s) => (
                  <li key={s.show}>
                    <ShowButton show={s} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Page>
  );
}

function ShowButton({ show: s }: { show: Showtime }) {
  const soldOut = s.free <= 0;
  const label = `${s.film}, ${formatDay(s.date)} ${s.time}, ${s.screen}, ${soldOut ? 'sold out' : `${s.free} seats left`}`;
  const body = (
    <>
      <span className="block text-2xl font-semibold tabular">{s.time}</span>
      <span className="mt-0.5 block text-sm text-muted-foreground">{s.screen}</span>
      <span className={`block text-sm font-semibold tabular ${soldOut ? 'text-muted-foreground' : s.free <= FEW ? 'text-red-dark' : 'text-muted-foreground'}`}>
        {soldOut ? 'Sold out' : `${s.free} left`}
      </span>
    </>
  );
  if (soldOut) return <span className="block w-28 rounded-xl px-4 py-3 opacity-50" aria-label={label}>{body}</span>;
  return (
    <Link
      href={`/shows/${s.show}`}
      aria-label={label}
      data-testid="showtime"
      data-show={s.show}
      className="block w-28 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/[0.08] transition-[box-shadow,transform] hover:ring-foreground/25 active:scale-[0.98]"
    >
      {body}
    </Link>
  );
}
