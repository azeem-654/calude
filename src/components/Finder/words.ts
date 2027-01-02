/** How the client finder says numbers and states, the same on every screen. */
import type { CampaignView } from '../../services/clientCampaign';
import type { Who } from '../../../worker/src/lib/peoplePlan';
import type { Sort } from '../../services/clientReplies';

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

/** A moment, as short as it can be said: "14:05", "Mon 09:00", "12 Jan". `day`: without the hour. */
export function when(iso: string, day = false): string {
  const t = new Date(iso), now = new Date();
  if (Number.isNaN(t.getTime())) return '';
  const days = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  const clock = t.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const date = t.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(t.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  const name = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : date;
  return day ? name : `${name} ${clock}`;
}

/** How loudly a kind of answer is shown: somebody interested stands out, and nobody else does. */
export const sortTone = (s: Sort): 'good' | 'warn' | 'idle' => (s === 'hot' ? 'good' : s === 'question' ? 'warn' : 'idle');

/** What a campaign is doing now, for its badge. */
export function stateWord(c: CampaignView): [string, 'good' | 'warn' | 'idle'] {
  /* Ours to say before anything else: it stays like this until they do something. */
  if (c.pausedWhy && c.state !== 'stopped') return ['We paused it', 'warn'];
  switch (c.state) {
    case 'working': return [c.job === 'mail' ? 'Checking addresses' : c.job === 'draft' ? 'Being prepared' : c.job === 'recheck' ? 'Checking again' : c.job === 'write' ? 'Writing an example' : c.job === 'who' ? 'Finding who to write to' : 'Finding people', 'good'];
    case 'failed': return ['Needs a look', 'warn'];
    case 'stopped': return ['Stopped', 'idle'];
    case 'review': return [`${c.counts.waiting.toLocaleString()} waiting for your yes`, 'warn'];
    case 'approved': return c.sendOn ? c.mails.read ? [`${many(c.mails.read, 'email', 'emails')} to read`, 'warn'] : ['Sending', 'good'] : [c.mails.sent || c.held ? 'Sending is paused' : 'Ready to send', 'good'];
    case 'needs': return [c.needs === 'places' ? 'Say where to look' : 'Say who to look for', 'warn'];
    default: return ['Nobody found', 'idle'];
  }
}
/** Said wherever somebody approves. `on`: this campaign is sending already. */
export const notSent = (on = false) => (on ? 'This campaign is sending, so an email is written for each one you approve.' : 'Approving sends nothing. You start that yourself, on the campaign’s Sending tab.');

/** Whose address it is and where it came from. Said as it is: a shared address is never called somebody's own. */
const HOW = { site: 'on their website', supplier: 'from Icypeas', web: 'published on the web', pattern: 'built the way their company writes addresses, and the mailbox exists', guess: 'built the way their company writes addresses — our best guess, confirmed by the first send', '': '' } as const;
/* Nobody can tell whose inbox a webmail address is, so it is not called the company's. */
const WEBMAIL = /@(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|aol|icloud|gmx|proton(mail)?|yandex)\./i;
export function whoseAddress(name: string, w: Who | null, email: string): string {
  if (!w) return '';
  if (w.own) return `Their own address${HOW[w.how] ? `, ${HOW[w.how]}` : ''}`;
  if (WEBMAIL.test(email)) return name ? 'The address the business directory lists. We did not find their own.' : 'The address the business directory lists. We found nobody by name.';
  return name ? 'The company’s shared address. We did not find their own.' : 'The company’s shared address. We found nobody by name.';
}
/** How many of them the directory has that we can use. */
export const inDirectory = (c: CampaignView) => (c.found ? c.found.emails + (c.sites ? c.found.websites : 0) : 0);
