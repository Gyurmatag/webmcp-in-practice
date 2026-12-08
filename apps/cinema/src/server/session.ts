import 'server-only';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, SESSION_FOR_ROLE, type Role } from '@/domain/session';
import { getDb } from './db';
import { forbidden, unauthorized } from './errors';

export interface User {
  id: string;
  label: string;
  role: Role;
}

/**
 * Every service call starts here. No session cookie means a guest (read-only): the demo sign-in sets the cookie on
 * page loads (proxy.ts), so a request without it (another site's form, a script) never acts for the customer.
 */
export async function currentUser(): Promise<User> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? SESSION_FOR_ROLE.guest;
  const user = await getDb().first<User>('SELECT u.id, u.label, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?', token);
  if (!user) throw unauthorized();
  return user;
}

/** Holding, cancelling and refunds need a signed-in customer, checked on the server for every call (UI or tool). */
export function requireCustomer(user: User): void {
  if (user.role !== 'customer') throw forbidden();
}
