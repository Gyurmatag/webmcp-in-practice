import { cookies } from 'next/headers';
import { RoleInput } from '@/domain/schemas';
import { SESSION_COOKIE, SESSION_FOR_ROLE } from '@/domain/session';
import { handler, parseInput, readJson } from '@/server/http';

/** Demo sign-in switch: Demo customer (signed in) or a guest. */
export const POST = handler(async (request) => {
  const { role } = parseInput(RoleInput, await readJson(request));
  (await cookies()).set(SESSION_COOKIE, SESSION_FOR_ROLE[role], { httpOnly: true, sameSite: 'lax', path: '/' });
  return { role };
});
