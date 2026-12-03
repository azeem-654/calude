/**
 * Is this a phone-width screen? The one test the phone layout uses
 * (components/Mobile), so the app, a phone's browser and the Android app all
 * get the same answer — the apps load this same site (mobile/README.md).
 *
 * 760px is where index.css already drops the icon rail; a tablet held upright
 * above that keeps the desktop layout, which fits it.
 */
import { useSyncExternalStore } from 'react';

export const PHONE_QUERY = '(max-width: 760px)';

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
