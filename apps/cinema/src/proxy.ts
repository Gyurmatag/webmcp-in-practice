import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_SESSION, SESSION_COOKIE } from '@/domain/session';

/** Demo sign-in: a visitor without a session is signed in as "Demo customer". */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const headers = new Headers(request.headers);
  const cookie = headers.get('cookie');
  headers.set('cookie', `${cookie ? `${cookie}; ` : ''}${SESSION_COOKIE}=${DEFAULT_SESSION}`);
  const response = NextResponse.next({ request: { headers } });
  response.cookies.set(SESSION_COOKIE, DEFAULT_SESSION, { httpOnly: true, sameSite: 'lax', path: '/' });
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/).*)'],
};
