/** Demo sign-in: two seeded sessions, one per role. The role switch in the header swaps them. */
export const SESSION_COOKIE = 'dispatch_session';
export const ROLES = ['dispatcher', 'viewer'] as const;
export type Role = (typeof ROLES)[number];
export const SESSION_FOR_ROLE: Record<Role, string> = { dispatcher: 'demo-dispatcher', viewer: 'demo-viewer' };
export const DEFAULT_SESSION = SESSION_FOR_ROLE.dispatcher;
