import { ListBookingsInput } from '@/domain/schemas';
import { handler, parseInput, query } from '@/server/http';
import { listBookings } from '@/server/services/bookings';
import { currentUser } from '@/server/session';

export const dynamic = 'force-dynamic';
export const GET = handler(async (request) => listBookings(await currentUser(), parseInput(ListBookingsInput, query(request))));
