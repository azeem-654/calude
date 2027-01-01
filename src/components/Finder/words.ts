/** How the client finder says numbers and states, the same on every screen. */
import type { CampaignView } from '../../services/clientCampaign';

export const many = (n: number, one: string, more: string) => `${n.toLocaleString()} ${n === 1 ? one : more}`;
export const businesses = (n: number) => many(n, 'business', 'businesses');
/** Counted from an index, so said the way it is known: exactly when small, "about" when not, "more than" when the counting stopped. */
export const about = (n: number, more: boolean) => {
  if (n < 100) return more ? `more than ${n}` : String(n);
  const unit = 10 ** (String(n).length - 2);
  return `${more ? 'more than' : 'about'} ${((more ? Math.floor : Math.round)(n / unit) * unit).toLocaleString()}`;
};
/** In a sentence, unless its capitals are its own: "Pre-Engineered", "HVAC". */
export const inLine = (s: string) => (/^\p{Lu}\p{Ll}+(\s|$)/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const siteName = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
export const ago = (iso: string | null) => {
  const m = iso ? Math.floor((Date.now() - Date.parse(iso)) / 60_000) : NaN;
  if (!Number.isFinite(m)) return '';
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 2880 ? 'yesterday' : `${Math.floor(m / 1440)} days ago`;
};

/** What a campaign is doing now, for its badge. */
export function stateWord(c: CampaignView): [string, 'good' | 'warn' | 'idle'] {
  switch (c.state) {
    case 'working': return [c.job === 'mail' ? 'Checking addresses' : c.job === 'draft' ? 'Being prepared' : c.job === 'recheck' ? 'Checking again' : 'Finding people', 'good'];
    case 'failed': return ['Needs a look', 'warn'];
    case 'stopped': return ['Stopped', 'idle'];
    case 'review': return [`${c.counts.waiting.toLocaleString()} waiting for your yes`, 'warn'];
    case 'approved': return ['Approved', 'good'];
    case 'needs': return [c.needs === 'places' ? 'Say where to look' : 'Say who to look for', 'warn'];
    default: return ['Nobody found', 'idle'];
  }
}
/** Said wherever somebody approves. Sending is step 4 of the plan; until then an approved person waits. */
export const NOT_SENT = 'Nothing is sent when you approve. Sending is not open yet, and you will be the one to start it.';
