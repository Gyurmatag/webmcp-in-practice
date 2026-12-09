'use client';

import { useLayoutEffect } from 'react';
import { onScreen, type OnScreen as Props } from '@/lib/on-screen';

/** Tells the app-level tools which show or film this page is about (see lib/on-screen.ts). */
export function OnScreen({ show, film, when, filmId }: Props) {
  useLayoutEffect(() => onScreen.set({ show, film, when, filmId }), [show, film, when, filmId]);
  return null;
}
