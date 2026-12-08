import type { Metadata } from 'next';
import { Page, PageTitle } from '@/components/common';
import { bookings } from '@/server/services/bookings';
import { currentUser } from '@/server/session';
import { BookingsList } from './BookingsList';
import { BookingsTools } from './BookingsTools';
import { RefundForm } from './RefundForm';

export const metadata: Metadata = { title: 'My bookings' };
export const dynamic = 'force-dynamic';

export default async function BookingsPage() {
  const user = await currentUser();
  if (user.role !== 'customer') {
    return (
      <Page className="max-w-[880px]">
        <BookingsTools upcoming={[]} />
        <PageTitle title="My bookings" subtitle="Sign in to see your bookings, cancel one or ask for a refund." />
      </Page>
    );
  }
  const all = await bookings(user);
  const upcoming = all.filter((b) => !b.past && b.status === 'confirmed');
  const earlier = all.filter((b) => b.past || b.status === 'cancelled');
  return (
    <Page className="max-w-[880px]">
      <BookingsTools upcoming={upcoming.map((b) => ({ booking: b.booking, film: b.film, when: `${b.day}, ${b.time}, ${b.screen}`, seats: b.seats }))} />
      <PageTitle title="My bookings" subtitle={`${upcoming.length} upcoming`} />
      <BookingsList upcoming={upcoming} earlier={earlier} />
      <RefundForm bookings={all.filter((b) => b.status === 'confirmed').map((b) => ({ id: b.booking, label: `${b.booking} · ${b.film}, ${b.day} ${b.time}` }))} />
    </Page>
  );
}
