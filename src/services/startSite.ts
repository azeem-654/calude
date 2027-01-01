/**
 * The website a visitor pasted on the public home page (Site/FinderSite.tsx),
 * carried through sign-up so that nobody types it twice.
 *
 * It crosses from protectedcentral.com to the app in the address's fragment,
 * which is never sent to a server, and waits in this browser for a week. What
 * arrives is checked like anything typed: only a web address is kept.
 */
import { appHref } from './hosts';

const KEY = 'pc_start_site', WEEK = 7 * 86_400_000;
/** What they said on the site: their website, or that they have none and will describe the business. */
export type Brought = { website: string } | { describe: true };

/** "example.com", "www.example.com/shop" or a full address, as a full address; '' when it is not one. */
export function websiteOf(typed: string): string {
  const t = typed.trim();
  if (!t || t.length > 300 || /\s/.test(t)) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && !u.username && /^[^.]+(\.[^.]+)+$/.test(u.hostname) ? u.href.replace(/\/$/, '') : '';
  } catch { return ''; }
}

/** Sign-up, with what they said. */
export const startHref = (b: Brought): string => `${appHref('/signup')}#start=${'website' in b ? encodeURIComponent(b.website) : 'describe'}`;

/** As the app loads, before anything routes: kept, and taken out of the address. */
export function captureStart(): void {
  try {
    const m = /[#&]start=([^&]+)/.exec(location.hash);
    if (!m) return;
    const said = decodeURIComponent(m[1]), website = said === 'describe' ? '' : websiteOf(said);
    if (website || said === 'describe') localStorage.setItem(KEY, JSON.stringify({ website, at: Date.now() }));
    history.replaceState(null, '', location.pathname + location.search);
  } catch { /* storage off, or an address nobody made: they paste it again */ }
}

export function brought(): Brought | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { website?: string; at?: number } | null;
    if (!v || Date.now() - Number(v.at) > WEEK) return null;
    const website = websiteOf(String(v.website ?? ''));
    return website ? { website } : v.website === '' ? { describe: true } : null;
  } catch { return null; }
}
export function forgetStart(): void { try { localStorage.removeItem(KEY); } catch { /* nothing was kept */ } }

/** "example.com", for a sentence. */
export const siteName = (website: string): string => { try { return new URL(website).hostname.replace(/^www\./, ''); } catch { return website; } };
