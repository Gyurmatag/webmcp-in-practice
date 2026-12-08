'use client';

import { createContext, useContext } from 'react';
import type { Role } from '@/domain/session';

const RoleContext = createContext<Role>('guest');

/** The signed-in role, from the server. Tool components register write tools only for a signed-in customer. */
export function RoleProvider({ role, children }: { role: Role; children: React.ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}

export function useRole(): Role {
  return useContext(RoleContext);
}
