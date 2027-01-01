/**
 * Sending for the client finder, the parts that need no database and no network
 * (docs/CLIENT-FINDER-PLAN.md §7 step 4): where a mailbox of ours stands and
 * how much it may send today, when a person may be written to, what counts as
 * "leave me alone", and what an email looks like. `npm run test:sendplan`.
 */

/* ── A mailbox of the network ── */

const DAY = 86_400_000;
/** Two weeks with only our own emails, then three in which it may write to a few more people every day. */
export const WARM_DAYS = 14, RISE_DAYS = 21, REST_DAYS = 7;
/** People a day, at the start of the rise and for good. Past about 25 a mailbox stops looking like a person's. */
export const FIRST = 5, FULL = 25;
export const PER_DOMAIN = 5;
/** Our own emails that must have arrived, before it writes to anybody. */
export const PROOFS = 3;

/** setting up: its domain is not ready | warming | rising | sending | resting: its emails bounced | off */
export type BoxState = 'setup' | 'warming' | 'rising' | 'sending' | 'resting' | 'off';
export interface BoxFacts { off: boolean; domainReady: boolean; restUntil: string; warmFrom: string; /** Of its own warm-up emails: how many arrived, and how many failed the sender check. */ arrived: number; failed: number }

/** Whole days since warm-up began; 0 before it has. */
export const warmDay = (warmFrom: string, now: number) => (warmFrom ? Math.max(0, Math.floor((now - Date.parse(warmFrom)) / DAY)) : 0);

export function boxState(b: BoxFacts, now = Date.now()): { state: BoxState; /** People it may write to today. */ cap: number; /** Our own emails it sends today. */ warm: number; why: string } {
  const is = (state: BoxState, cap = 0, warm = 0, why = '') => ({ state, cap, warm, why });
  if (b.off) return is('off');
  if (!b.domainReady) return is('setup', 0, 0, 'Its domain is not ready yet.');
  if (b.restUntil && Date.parse(b.restUntil) > now) return is('resting');
  const d = warmDay(b.warmFrom, now);
  if (!b.warmFrom || d < WARM_DAYS) return is('warming', 0, Math.min(8, 2 + Math.floor(d / 2)));
  /* The days passed, but nothing shows that its emails arrive as its own. */
  if (b.failed > 0) return is('warming', 0, 4, 'Its emails arrived, but failed the sender check. Look at the domain’s records.');
  if (b.arrived < PROOFS) return is('warming', 0, 4, 'Too few of its warm-up emails have arrived to trust it.');
  const r = d - WARM_DAYS;
  return r < RISE_DAYS ? is('rising', FIRST + Math.floor((r * (FULL - FIRST)) / RISE_DAYS), 2) : is('sending', FULL, 2);
}
/** When the first email to a person can go from it, if all goes well. '' when it can now, or nobody knows. */
export function opensAt(b: BoxFacts, now = Date.now()): string {
  const s = boxState(b, now);
  if (s.cap > 0 || s.state === 'off' || s.state === 'setup') return '';
  if (s.state === 'resting') return b.restUntil;
  const at = (b.warmFrom ? Date.parse(b.warmFrom) : now) + WARM_DAYS * DAY;
  return at > now ? new Date(at).toISOString() : '';
}
/** More than one in twenty coming back is what gets a sender blocked. Three at least: one typo is not a pattern. */
export const shouldRest = (sent: number, bad: number) => bad >= 3 && bad / Math.max(1, sent) > 0.05;
/** After a rest it rises again from the start, without the two weeks. */
export const warmFromAfterRest = (restUntil: string) => new Date(Date.parse(restUntil) - WARM_DAYS * DAY).toISOString();

/** Minutes until this mailbox may write to the next person: its day spread over eight hours, unevenly. */
export const gapMinutes = (cap: number, dice = Math.random()) => Math.max(3, Math.round((480 / Math.max(1, cap)) * (0.6 + dice * 0.7)));

/** Is it time for its next warm-up email? Spread from seven in the morning to eight in the evening (UTC), each mailbox on its own minute. */
export function warmDue(id: string, want: number, sent: number, now: number): boolean {
  const d = new Date(now), mins = d.getUTCHours() * 60 + d.getUTCMinutes() - 420 - (seed(id) % 45);
  return mins >= 0 && mins < 780 && sent < want && sent < Math.ceil((mins / 735) * want + 0.01);
}
const seed = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0; return (h ^ (h >>> 13)) >>> 0; };
const SUBJECTS = ['Checking this address', 'Does this one arrive?', 'Mail check for today', 'Testing the new mailbox', 'Quick delivery check', 'Is this getting through?', 'Checking the line', 'Mailbox check'];
const SAY = [
  ['I am checking that email from this address arrives.', 'This is a check of our new mailbox.', 'We set this address up a short while ago and I want to see that it works.', 'Nothing urgent, only a check that our mail gets through.', 'I am going through our addresses to see that each one sends.'],
  ['If it landed in your inbox, all is well.', 'If you find it in the spam folder, please move it out and tell me.', 'Have a look at which folder it ended up in.', 'It should have come in within a minute or two.', 'Let me know if anything about it looks odd.'],
  ['There is nothing else to do.', 'I will send another one in a day or so.', 'Thanks for looking.', 'No need to do more than that.', 'More of these will follow while we get set up.'],
];
const ANSWER = [['Got it.', 'It came through.', 'Yes, it arrived.', 'This one reached me.'], ['It was in the inbox.', 'No problem on this side.', 'It looks fine here.', 'All good.'], ['Thanks.', 'Send the next one when you like.', 'I will watch for the next one.', 'That is one more that works.']];
/** What our own mailboxes write to each other. It says what it is: a delivery check, not a made-up conversation. */
export function warmLetter(key: string, answer = false): { subject: string; text: string } {
  let n = seed(key);
  const pick = <T>(l: T[]) => { const x = l[n % l.length]; n = Math.floor(n / l.length) + 13; return x; };
  return { subject: pick(SUBJECTS), text: (answer ? ANSWER : SAY).map(pick).join(' ') };
}

/* ── When a person may be written to ── */

/** One time zone each, by the country's business centre. Countries with several are finer below. */
const ZONE: Record<string, string> = {
  GB: 'Europe/London', IE: 'Europe/Dublin', FR: 'Europe/Paris', DE: 'Europe/Berlin', ES: 'Europe/Madrid', PT: 'Europe/Lisbon', IT: 'Europe/Rome', NL: 'Europe/Amsterdam', BE: 'Europe/Brussels', CH: 'Europe/Zurich', AT: 'Europe/Vienna',
  SE: 'Europe/Stockholm', NO: 'Europe/Oslo', DK: 'Europe/Copenhagen', FI: 'Europe/Helsinki', PL: 'Europe/Warsaw', CZ: 'Europe/Prague', HU: 'Europe/Budapest', RO: 'Europe/Bucharest', GR: 'Europe/Athens', TR: 'Europe/Istanbul', UA: 'Europe/Kyiv',
  AE: 'Asia/Dubai', SA: 'Asia/Riyadh', QA: 'Asia/Qatar', KW: 'Asia/Kuwait', BH: 'Asia/Bahrain', OM: 'Asia/Muscat', IL: 'Asia/Jerusalem', JO: 'Asia/Amman', EG: 'Africa/Cairo', PK: 'Asia/Karachi', IN: 'Asia/Kolkata', BD: 'Asia/Dhaka', LK: 'Asia/Colombo', NP: 'Asia/Kathmandu',
  SG: 'Asia/Singapore', MY: 'Asia/Kuala_Lumpur', TH: 'Asia/Bangkok', VN: 'Asia/Ho_Chi_Minh', PH: 'Asia/Manila', HK: 'Asia/Hong_Kong', TW: 'Asia/Taipei', JP: 'Asia/Tokyo', KR: 'Asia/Seoul', CN: 'Asia/Shanghai', ID: 'Asia/Jakarta',
  ZA: 'Africa/Johannesburg', NG: 'Africa/Lagos', KE: 'Africa/Nairobi', GH: 'Africa/Accra', MA: 'Africa/Casablanca', NZ: 'Pacific/Auckland', AU: 'Australia/Sydney', US: 'America/Chicago', CA: 'America/Toronto', MX: 'America/Mexico_City', BR: 'America/Sao_Paulo', AR: 'America/Argentina/Buenos_Aires', CL: 'America/Santiago', CO: 'America/Bogota', PE: 'America/Lima',
};
const E = 'America/New_York', C = 'America/Chicago', M = 'America/Denver', P = 'America/Los_Angeles';
/** A state with two zones goes by the one most of its people live in. */
const STATE: Record<string, string> = {
  ...Object.fromEntries('Connecticut,Delaware,District of Columbia,Florida,Georgia,Indiana,Kentucky,Maine,Maryland,Massachusetts,Michigan,New Hampshire,New Jersey,New York,North Carolina,Ohio,Pennsylvania,Rhode Island,South Carolina,Vermont,Virginia,West Virginia'.split(',').map(s => [s, E])),
  ...Object.fromEntries('Alabama,Arkansas,Illinois,Iowa,Kansas,Louisiana,Minnesota,Mississippi,Missouri,Nebraska,North Dakota,Oklahoma,South Dakota,Tennessee,Texas,Wisconsin'.split(',').map(s => [s, C])),
  ...Object.fromEntries('Colorado,Idaho,Montana,New Mexico,Utah,Wyoming'.split(',').map(s => [s, M])), ...Object.fromEntries('California,Nevada,Oregon,Washington'.split(',').map(s => [s, P])),
  Arizona: 'America/Phoenix', Alaska: 'America/Anchorage', Hawaii: 'Pacific/Honolulu',
  'British Columbia': 'America/Vancouver', Alberta: 'America/Edmonton', Saskatchewan: 'America/Regina', Manitoba: 'America/Winnipeg', 'Nova Scotia': 'America/Halifax', 'New Brunswick': 'America/Halifax', Newfoundland: 'America/St_Johns',
  'Western Australia': 'Australia/Perth', Queensland: 'Australia/Brisbane', 'South Australia': 'Australia/Adelaide', 'Northern Territory': 'Australia/Darwin',
};
const FINER = new Set(['US', 'CA', 'AU']);
const named = new Map(Object.entries(STATE).map(([k, v]) => [k.toLowerCase(), v]));
/** Their time zone, from the country and the place they were found in. `or` is the sender's own, when nothing says. */
export function zoneOf(cc: string, place: string, or: string): string {
  if (FINER.has(cc)) for (const part of place.toLowerCase().split(',').map(s => s.trim())) { const z = named.get(part); if (z) return z; }
  return ZONE[cc] ?? (isZone(or) ? or : 'UTC');
}
export const isZone = (z: string): boolean => { try { new Intl.DateTimeFormat('en', { timeZone: z || '-' }); return true; } catch { return false; } };

/** Friday and Saturday there. The Emirates moved to Saturday and Sunday in 2022. */
const FRI_SAT = new Set(['Asia/Riyadh', 'Asia/Qatar', 'Asia/Kuwait', 'Asia/Bahrain', 'Asia/Muscat', 'Asia/Amman', 'Africa/Cairo', 'Asia/Dhaka', 'Asia/Jerusalem']);
/** Days hardly any office is open, whatever the country. Each country's own holidays are not known here, and no screen says they are. */
const SHUT = new Set(['01-01', '12-25']);

const wall = (at: number, zone: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', weekday: 'short', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at).map(x => [x.type, x.value]));
  return { day: p.weekday, date: `${p.month}-${p.day}`, mins: Number(p.hour) * 60 + Number(p.minute) };
};
const working = (zone: string, day: string, date: string) => !SHUT.has(date) && !(FRI_SAT.has(zone) ? ['Fri', 'Sat'] : ['Sat', 'Sun']).includes(day);
/** Now, when it is a working hour where they are; otherwise the next time it is. */
export function nextOpen(at: number, zone: string, from: number, to: number): number {
  let t = at;
  for (let i = 0; i < 24 * 15; i++) {
    const w = wall(t, zone);
    if (working(zone, w.day, w.date) && w.mins >= from * 60 && w.mins < to * 60) return t;
    /* To the opening on the same day, else to the next full hour. */
    const wait = working(zone, w.day, w.date) && w.mins < from * 60 ? Math.min(from * 60 - w.mins, 60) : 60 - (w.mins % 60);
    t = Math.floor(t / 60_000) * 60_000 + wait * 60_000;
  }
  return at + DAY;
}

/* ── How a campaign sends ── */

export interface Sending {
  /** Signed by. */
  from: string;
  /** Under every email: the law in the United States asks for a postal address. */
  address: string;
  perDay: number;
  /** People in all; 0 is everybody approved. */
  most: number;
  /** Days after the one before. Empty: no follow-ups. */
  follow: number[];
  /** The customer reads each email before it goes. */
  read: boolean;
  hours: [number, number];
  lang: 'en' | 'theirs';
  /** The customer's own time zone: used when theirs is not known. */
  zone: string;
}
export const NO_SENDING: Sending = { from: '', address: '', perDay: 20, most: 0, follow: [3, 5], read: true, hours: [9, 17], lang: 'en', zone: '' };
const num = (v: unknown, lo: number, hi: number, or: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, n)) : or; };
const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);
export function cleanSending(raw: unknown): Sending {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const h = Array.isArray(d.hours) ? d.hours : [];
  const from = num(h[0], 6, 20, 9), to = num(h[1], from + 1, 21, Math.max(17, from + 1));
  return {
    from: clip(d.from, 60), address: clip(d.address, 200), perDay: num(d.perDay, 1, 200, NO_SENDING.perDay), most: num(d.most, 0, 1_000, 0),
    follow: Array.isArray(d.follow) ? d.follow.slice(0, 3).map(x => num(x, 1, 30, 4)) : [...NO_SENDING.follow],
    read: d.read !== false, hours: [from, to], lang: d.lang === 'theirs' ? 'theirs' : 'en', zone: isZone(String(d.zone ?? '')) ? String(d.zone) : '',
  };
}
/** What is missing before it may start, and at which box. */
export function notReady(s: Sending, offer: string): { field: string; text: string } | null {
  if (!offer) return { field: 'campaign.offer', text: 'Say what you offer first, under Email.' };
  if (s.from.length < 2) return { field: 'sending.from', text: 'Type the name the emails are signed with.' };
  if (s.address.length < 10 || !/\d/.test(s.address) || !/\s/.test(s.address)) return { field: 'sending.address', text: 'Type your full postal address. It goes under every email: the law in the United States asks for it.' };
  return null;
}

/* ── What an email looks like ── */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The letter as typed, then who it is from and how to stop it. Plain on purpose: no pictures, no tracking. */
export function dress(body: string, o: { business: string; address: string; stop: string; /** Who gave us their details, by name: its terms ask for that at first contact (lib/people.ts). */ via?: string }): { html: string; text: string } {
  const who = `${o.business}, ${o.address}`, via = o.via ? `Your work contact details came from ${o.via}.` : '';
  return {
    text: `${body}\n\n--\n${who}\n${via ? `${via}\n` : ''}Don't want to hear from us? Reply "stop"${o.stop ? `, or open ${o.stop}` : ''}.`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5">${esc(body).replace(/\n/g, '<br>')}</div>`
      + `<p style="margin-top:28px;font-family:Arial,sans-serif;font-size:12px;color:#667">${esc(who)}<br>${via ? `${esc(via)}<br>` : ''}Don’t want to hear from us? Reply “stop”${o.stop ? `, or <a href="${esc(o.stop)}" style="color:#667">unsubscribe here</a>` : ''}.</p>`,
  };
}

/* ── What came back ── */

/** Only what they typed: not the email it answers, which says "stop" in its own last line. */
export function ownWords(text: string): string {
  const out: string[] = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (/^\s*>/.test(line)) continue;
    if (/^\s*(-{2,}\s*(original message|forwarded)|_{8,}\s*$|(on|am|le|el|il|op)\b.{6,160}\b(wrote|schrieb|écrit|escribió|scritto|schreef)\s*:?\s*$)/i.test(line) || /^\s*(from|von|de)\s*:\s.+@/i.test(line)) break;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const LEAVE = /\b(unsubscribe|remove (me|us)|take (me|us) off|opt(ing)? out|stop (emailing|writing|contacting|sending)|(do not|don'?t|never) (email|contact|write to|message) (me|us)|(desinscri|désinscri|désabonn)\w*|abmelden|dar(me|nos)? de baja)\b/i;
/** Did they ask to be left alone? In so many words anywhere, or with "stop" or "no" as the whole answer. */
export function asksToStop(own: string): boolean {
  const first = own.trim().split('\n').find(l => l.trim())?.trim() ?? '';
  return LEAVE.test(own.slice(0, 600)) || /^(please\s+)?(stop|no|stopp|baja|arr[eê]t(er|ez)?)(,?\s*(thanks|thank you|please))?[.!]*$/i.test(first);
}
/** Written by a machine: out of the office, or "we have your message". */
export const isAutomatic = (h: { auto: string; precedence: string; subject: string }) =>
  (!!h.auto && !/^no$/i.test(h.auto.trim())) || /bulk|auto_reply|junk/i.test(h.precedence) || /^(automatic reply|auto(matic)?[- ]?reply|out of (the )?office|abwesenheit|réponse automatique|respuesta automática)/i.test(h.subject.trim());

/** What the server that received it says of who sent it. Only our own server's word counts: the sender can write such a line too. */
export function authOf(headers: string[], server = 'mx.cloudflare.net'): 'pass' | 'fail' | '' {
  const ours = headers.map(h => h.replace(/\s+/g, ' ')).find(h => new RegExp(`(^|;\\s*)${server.replace(/\./g, '\\.')}\\s*;`, 'i').test(h));
  if (!ours) return '';
  const dkim = /\bdkim=(\w+)/i.exec(ours)?.[1]?.toLowerCase(), dmarc = /\bdmarc=(\w+)/i.exec(ours)?.[1]?.toLowerCase();
  if (dkim === 'pass' && dmarc !== 'fail') return 'pass';
  return dkim || dmarc ? 'fail' : '';
}
/** The server took it and said no because of who we are, not because of who they are. */
export const refusedAsUnwanted = (error: string) => /spam|blocked|blacklist|blocklist|reputation|unsolicited|policy|\b5\.7\.\d/i.test(error);
/** Nothing is wrong with the person: our outgoing server could not be used. */
export const ourServerFailed = (error: string) => /^(Cannot reach|Auth failed|Bad greeting|EHLO|The server refused STARTTLS|The server rejected the from address)|ports .* were all tried/i.test(error);
/** A full mailbox or a busy server: another day. */
export const forNow = (error: string) => /:\s*4\d\d[ -]/.test(error);

/** One SPF record with these senders in it. Two records break them all. null: there are two already. */
export function mergeSpf(records: string[], add: string[]): string | null {
  const spf = records.map(r => r.replace(/"\s*"/g, '').replace(/^"|"$/g, '')).filter(r => /^v=spf1\b/i.test(r));
  if (spf.length > 1) return null;
  const parts = (spf[0] ?? 'v=spf1 ~all').trim().split(/\s+/);
  const all = parts.find(p => /^[~?+-]?all$/i.test(p)) ?? '~all';
  const rest = parts.filter(p => !/^[~?+-]?all$/i.test(p));
  for (const a of add) if (a && !rest.some(p => p.toLowerCase() === a.toLowerCase())) rest.push(a);
  return [...rest, all].join(' ');
}
/** What the owner typed for the outgoing server's SPF: "include:x", "x" or an address. '' when it is none of them. */
export function spfPart(raw: string): string {
  const t = raw.trim().toLowerCase().replace(/^v=spf1\s+/, '').replace(/\s*[~?+-]?all$/, '').trim();
  if (/^(include:[a-z0-9_.-]+\.[a-z]{2,}|ip4:[\d./]+|ip6:[\da-f:./]+)$/.test(t)) return t;
  if (/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/.test(t)) return `ip4:${t}`;
  return /^[a-z0-9_-]+(\.[a-z0-9_-]+)*\.[a-z]{2,}$/.test(t) ? `include:${t}` : '';
}

/* ── What the browser is given ── */

export interface MailCounts { read: number; ready: number; later: number; sent: number; /** With a first email, gone or waiting. */ people: number; /** Whose first email has gone. */ wrote: number; /** Whose first email is written and has not gone. */ first: number; /** Left out: their first email is never to go. */ out: number; failed: number; bounced: number; stopped: number; replied: number; /** Of those, interested. */ hot: number; today: number }
export const NO_MAILS: MailCounts = { read: 0, ready: 0, later: 0, sent: 0, people: 0, wrote: 0, first: 0, out: 0, failed: 0, bounced: 0, stopped: 0, replied: 0, hot: 0, today: 0 };
/** Approved people with no first email yet, as far as the campaign's limit lets it write. Those left out are not waited for. */
export const unwritten = (s: Pick<Sending, 'most'>, m: MailCounts, approved: number) => Math.max(0, Math.min((s.most || Infinity) - m.people, approved - m.people - m.out));
/** Whether anything can go out at all: open, warming (from about when), or none yet. */
export interface Road { state: 'open' | 'warming' | 'none'; from: string; /** People a day, all customers together. */ cap: number }

/** Emails still to be written: a day's worth ahead and ten at least, so the customer can read them in one go. */
export const ahead = (s: Sending, c: MailCounts, approved: number) =>
  Math.max(0, Math.min((s.most ? Math.min(s.most, approved) : approved) - c.people, Math.min(50, Math.max(10, s.perDay)) - c.read - c.ready));

/* ── What the screens are handed. Here, because the browser reads these types and may read no file of the Worker's that uses its runtime. ── */

export interface MailView {
  id: string; campaignId: string; campaign: string; step: number; to: string; email: string; subject: string; body: string; /** What it uses about them. */ known: string; edited: boolean;
  status: 'later' | 'read' | 'ready' | 'sending' | 'sent' | 'failed' | 'unsure' | 'stopped'; dueAt: string; zone: string; sentAt: string; bounced: boolean; error: string; createdAt: string;
}
export interface Check { key: 'zone' | 'receive' | 'spf' | 'dkim' | 'dmarc' | 'server'; ok: boolean; text: string }
export interface BoxView {
  id: string; address: string; state: BoxState; why: string; problem: string; /** Days since its first warm-up email. */ day: number; cap: number; warm: number; opens: string;
  sentToday: number; warmToday: number; sentWeek: number; badWeek: number; /** Warm-up emails that reached another mailbox. */ arrived: number;
}
export interface NetworkView {
  cloudflare: boolean; road: Road; server: { host: string; port: number; encryption: string; username: string; hasPassword: boolean; spf: string; allowed: boolean; seeds: string[] } | null;
  domains: { id: string; domain: string; ready: boolean; checks: Check[]; checkedAt: string; restUntil: string; restWhy: string; boxes: BoxView[] }[];
  /** Nobody they answer could be found, so no customer is shown them. */
  unplaced: { id: string; email: string; name: string; subject: string; body: string; at: string }[];
}
