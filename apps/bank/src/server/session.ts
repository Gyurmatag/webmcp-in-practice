import 'server-only';
import { cookies } from 'next/headers';
import { SESSION_COOKIE } from '@/domain/session';
import { getDb } from './db';
import { unauthorized } from './errors';

export interface User {
  id: string;
  display_name: string;
}

/** Every service call starts here: no session, no data. */
export async function currentUser(): Promise<User> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) throw unauthorized();
  const user = await getDb().first<User>(
    'SELECT u.id, u.display_name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?',
    token,
  );
  if (!user) throw unauthorized();
  return user;
}
