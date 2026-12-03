/**
 * Is this a phone-width screen? The one test the phone layout uses
 * (components/Mobile), so the app, a phone's browser and the Android app all
 * get the same answer — the apps load this same site (mobile/README.md).
 *
 * Phones and small tablets (owner, 2026-12-03): 820px takes in a 7–8" Android
 * tablet and an iPad mini or a standard iPad held upright (744–820px); an iPad
 * on its side, a laptop and anything wider keep the desktop layout. index.css
 * drops the icon rail at 760px; mobile.css drops it up to here.
 */
import { useSyncExternalStore } from 'react';

export const PHONE_QUERY = '(max-width: 820px)';

function mq(): MediaQueryList | null {
  try { return window.matchMedia(PHONE_QUERY); } catch { return null; }
}

export function isPhone(): boolean {
  return !!mq()?.matches;
}

function subscribe(fn: () => void): () => void {
  const m = mq();
  if (!m) return () => undefined;
  m.addEventListener('change', fn);
  return () => m.removeEventListener('change', fn);
}

export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, isPhone, () => false);
}
