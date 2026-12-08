/** Demo sign-in: two seeded sessions. The header switches between them. */
export const SESSION_COOKIE = 'cinema_session';
export const ROLES = ['customer', 'guest'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { customer: 'Signed in', guest: 'Guest' };
export const SESSION_FOR_ROLE: Record<Role, string> = { customer: 'demo-customer', guest: 'demo-guest' };
export const DEFAULT_SESSION = SESSION_FOR_ROLE.customer;
