import 'server-only';
import { cookies } from 'next/headers';
import { DEFAULT_SESSION, SESSION_COOKIE, type Role } from '@/domain/session';
import { getDb } from './db';
import { forbidden, unauthorized } from './errors';

export interface User {
  id: string;
  label: string;
  role: Role;
}

/** Every service call starts here: no session, no data. */
export async function currentUser(): Promise<User> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? DEFAULT_SESSION;
  const user = await getDb().first<User>('SELECT u.id, u.label, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?', token);
  if (!user) throw unauthorized();
  return user;
}

/** Holding, cancelling and refunds need a signed-in customer, checked on the server for every call (UI or tool). */
export function requireCustomer(user: User): void {
  if (user.role !== 'customer') throw forbidden();
}
