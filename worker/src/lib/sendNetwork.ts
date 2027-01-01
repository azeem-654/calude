/**
 * The sending network: the operator's own domains and the addresses on them,
 * which write the client finder's emails so that a customer connects nothing
 * (docs/CLIENT-FINDER-PLAN.md §7 step 4).
 *
 * ── What Cloudflare does here, and what it does not ──
 *
 * The domains are on the operator's Cloudflare account. Cloudflare takes in
 * their mail (Email Routing, one rule to this Worker) and holds their records.
 * It has no mailboxes that send: its Email Sending is for sign-in codes and
 * receipts, its own rules say no marketing, and it can suspend the account
 * that carries Protected Central itself. So what goes out goes through one
 * SMTP server the owner chooses, whose terms allow it. Any will do: each email
 * is signed here with the domain's own key (lib/dkim.ts), so changing the
 * server changes nothing about who an email is from.
 *
 * ── The warm-up ──
 *
 * A new mailbox writes to nobody for two weeks. It writes to our other
 * mailboxes, and to the owner's own inboxes elsewhere, and some are answered.
 * That proves the records work and that emails arrive. It does not teach Gmail
 * to trust a sender: the slow rise afterwards does that, and the screen says
 * so. Nothing is opened, clicked or marked by a machine pretending to be a
 * person.
 *
 * Only the install owner sees any of this (routes/sendNetwork.ts). A customer
 * sees `roadOf`: whether emails can go, from about when, and how many a day.
 */
import PostalMime from 'postal-mime';
import { parseDsn } from './bounces';
import { decryptSecret, encryptSecret } from './crypto';
import { installSecret, nowIso, type Env } from './db';
import { deliver, type Delivered } from './deliver';
import { dkimPair, dkimRecord, SELECTOR } from './dkim';
import { CF_MX, CF_SPF, DOMAIN, LOCAL, RESERVED, cf, cleanDomain, hostedConfig, type HostedConfig } from './hostedMail';
import type { MessageInput } from './mime';
import { rateLimit } from './rateLimit';
import {
  PER_DOMAIN, REST_DAYS, authOf, boxState, isAutomatic, mergeSpf, opensAt, shouldRest, spfPart, warmDay, warmDue, warmFromAfterRest, warmLetter,
  type BoxFacts, type BoxState, type Check, type NetworkView, type Road,
} from './sendNetworkPlan';
import { smtpVerify, type Encryption } from './smtp';
import type { Mailbox } from '../routes/mailbox';

const KIND = 'send_network', SECRET = 'mailbox_key';
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const today = () => nowIso().slice(0, 10);

/* ── The outgoing server ── */

export interface Outgoing {
  host: string; port: number; encryption: Encryption; username: string; password: string;
  /** What its addresses are called in an SPF record. */
  spf: string;
  /** The owner has read its terms, and they allow first emails to businesses. */
  allowed: boolean;
  /** The owner's own inboxes elsewhere (a Gmail, an Outlook): warm-up emails go there too. */
  seeds: string[];
}
export async function outgoing(env: Env): Promise<Outgoing | null> {
  const row = await env.DB.prepare('SELECT credentials FROM crm_install_providers WHERE kind = ?').bind(KIND).first<{ credentials: string }>().catch(() => null);
  if (!row?.credentials) return null;
  try { return JSON.parse(await decryptSecret(await installSecret(env.DB, SECRET), row.credentials)) as Outgoing; } catch { return null; }
}
/** As the owner's screen may see it: never the password, not even its length. */
export const outgoingView = (o: Outgoing | null) => (o ? { host: o.host, port: o.port, encryption: o.encryption, username: o.username, hasPassword: !!o.password, spf: o.spf, allowed: o.allowed, seeds: o.seeds } : null);

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i;
export type Refusal = { ok: false; error: string; field?: string };
export async function saveOutgoing(env: Env, p: Record<string, unknown>): Promise<{ ok: true } | Refusal> {
  const old = await outgoing(env);
  const no = (error: string, field: string): Refusal => ({ ok: false, error, field });
  const host = String(p.host ?? old?.host ?? '').trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && host !== 'localhost') return no('Type the server’s name, like smtp.example.com.', 'network.host');
  if (/(^|\.)cloudflare\.(net|com)$/.test(host)) return no('Cloudflare’s own sending is for sign-in codes and receipts. Its rules do not allow these emails, and it can suspend the account Protected Central runs on.', 'network.host');
  const port = Math.round(Number(p.port ?? old?.port ?? 587));
  if (![465, 587, 2525, 1025].includes(port)) return no('Use port 587, 465 or 2525.', 'network.port');
  const username = String(p.username ?? old?.username ?? '').trim().slice(0, 200), typed = String(p.password ?? '');
  /* A password kept from before belongs to the server and the name it was typed for. */
  const password = typed || (old && old.host === host && old.username === username ? old.password : '');
  if (!username) return no('Type the user name the service gave you.', 'network.username');
  if (!password) return no('Type the password for this server.', 'network.password');
  const rawSpf = String(p.spf ?? old?.spf ?? '');
  const spf = spfPart(rawSpf);
  if (!spf) return no('Copy the SPF part from the service’s set-up page, like include:spf.example.com.', 'network.spf');
  if (p.allowed !== true && !(p.allowed === undefined && old?.allowed)) return no('Read the service’s terms first. If they do not allow first emails to businesses, it will close the account.', 'network.allowed');
  const seeds = [...new Set((Array.isArray(p.seeds) ? p.seeds : typeof p.seeds === 'string' ? p.seeds.split(/[\s,;]+/) : old?.seeds ?? []).map(x => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
  const wrong = seeds.find(x => !EMAIL.test(x));
  if (wrong) return no(`"${wrong}" is not an email address.`, 'network.seeds');
  const o: Outgoing = { host, port, encryption: port === 465 ? 'ssl' : 'tls', username, password, spf, allowed: true, seeds };
  if (host === 'localhost') { if (!localOnly(env)) return no('Type the server’s name, like smtp.example.com.', 'network.host'); o.encryption = 'none'; }
  const changed = !old || old.host !== host || old.username !== username || old.password !== password || old.port !== port;
  if (changed) {
    const v = await smtpVerify(o);
    if (!v.ok) return no(`The server did not accept that: ${v.error}`.slice(0, 400), /auth/i.test(v.error) ? 'network.password' : 'network.host');
  }
  await env.DB.prepare(
    `INSERT INTO crm_install_providers (kind, provider, credentials, updated_at) VALUES (?, 'smtp', ?, ?)
     ON CONFLICT(kind) DO UPDATE SET provider = excluded.provider, credentials = excluded.credentials, updated_at = excluded.updated_at`,
  ).bind(KIND, await encryptSecret(await installSecret(env.DB, SECRET), JSON.stringify(o)), nowIso()).run();
  /* Another server is another SPF part: each domain is looked at again before it goes on. */
  if (old && old.spf !== spf) await env.DB.prepare("UPDATE crm_send_domains SET ready = 0, checked_at = ''").run();
  else if (changed) await env.DB.prepare("UPDATE crm_send_mailboxes SET problem = '', next_at = ''").run();
  return { ok: true };
}
/** `wrangler dev` with the tests' stand-ins: nowhere else may a mail server be this machine. */
const localOnly = (env: Env) => /^http:\/\/(localhost|127\.0\.0\.1)/.test(env.HOSTED_CF_BASE ?? '');
/** The time, for what depends on the weekday and the hour. A test must not fail on a Sunday. */
export const clock = (env: Env) => (localOnly(env) && env.SEND_NOW ? Date.parse(env.SEND_NOW) : Date.now());

/* ── Domains ── */

export interface NetDomain { id: string; domain: string; zone_id: string; ready: number; checks: string; dkim_key: string; dkim_pub: string; rest_until: string; rest_why: string; checked_at: string; created_at: string }
type Zone = { id: string; name: string; status: string };
type Rec = { id: string; type: string; name: string; content: string };

/** The domains on the Cloudflare account that could join, and why some cannot. */
export async function zonesToChoose(env: Env): Promise<{ ok: boolean; error: string; zones: { domain: string; status: string; why: string }[] }> {
  const c = await hostedConfig(env);
  if (!c) return { ok: false, error: 'Connect Cloudflare first: Platform services, Email on customers’ domains. The token there is used here too.', zones: [] };
  const out: Zone[] = [];
  for (let page = 1; page <= 4; page++) {
    const r = await cf<Zone[]>(c.cfToken, `/zones?account.id=${c.cfAccountId}&per_page=50&page=${page}`);
    if (!r.ok) return { ok: false, error: `Cloudflare could not list your domains: ${r.error}`, zones: [] };
    out.push(...(r.result ?? []));
    if ((r.result ?? []).length < 50) break;
  }
  const mine = new Set(((await env.DB.prepare('SELECT domain FROM crm_send_domains').all<{ domain: string }>()).results ?? []).map(r => r.domain));
  const zones = await Promise.all(out.filter(z => !mine.has(z.name)).map(async z => ({ domain: z.name, status: z.status, why: await whyNot(env, z.name) })));
  return { ok: true, error: '', zones };
}
/** A domain somebody already gets or sends ordinary mail with: its good name is not ours to spend. */
async function whyNot(env: Env, domain: string): Promise<string> {
  const app = (() => { try { return new URL(env.APP_ORIGIN ?? '').hostname; } catch { return ''; } })();
  if (RESERVED.test(domain) || app === domain || app.endsWith(`.${domain}`)) return 'Protected Central’s own domain. If its name were harmed, sign-in emails would stop arriving.';
  if (await env.DB.prepare('SELECT 1 FROM crm_hosted_domains WHERE domain = ?').bind(domain).first()) return 'A customer uses this domain.';
  if (await env.DB.prepare("SELECT 1 FROM crm_mailbox_accounts WHERE lower(from_email) LIKE ? LIMIT 1").bind(`%@${domain}`).first()) return 'An ordinary mailbox here uses this domain.';
  return '';
}

export async function addNetworkDomain(env: Env, raw: string): Promise<{ ok: true; row: NetDomain } | Refusal> {
  const no = (error: string): Refusal => ({ ok: false, error, field: 'network.domain' });
  const c = await hostedConfig(env);
  if (!c) return no('Connect Cloudflare first: Platform services, Email on customers’ domains.');
  const domain = cleanDomain(raw);
  if (!DOMAIN.test(domain)) return no('Choose a domain.');
  const why = await whyNot(env, domain);
  if (why) return no(why);
  if (await env.DB.prepare('SELECT 1 FROM crm_send_domains WHERE domain = ?').bind(domain).first()) return no('That domain is already in the network.');
  const z = await cf<Zone[]>(c.cfToken, `/zones?name=${encodeURIComponent(domain)}&account.id=${c.cfAccountId}`);
  if (!z.ok) return no(`Cloudflare could not be asked: ${z.error}`);
  const zone = z.result?.[0];
  if (!zone) return no(`${domain} is not on this Cloudflare account.`);
  const taken = await receivesElsewhere(c, zone.id, domain);
  if (taken) return no(taken);
  const k = await dkimPair();
  const row: NetDomain = {
    id: `sd-${crypto.randomUUID()}`, domain, zone_id: zone.id, ready: 0, checks: '[]', dkim_key: await encryptSecret(await installSecret(env.DB, SECRET), k.key), dkim_pub: k.pub,
    rest_until: '', rest_why: '', checked_at: '', created_at: nowIso(),
  };
  await env.DB.prepare('INSERT INTO crm_send_domains (id, domain, zone_id, checks, dkim_key, dkim_pub, created_at) VALUES (?,?,?,?,?,?,?)').bind(row.id, domain, zone.id, '[]', row.dkim_key, row.dkim_pub, row.created_at).run();
  return { ok: true, row: await checkDomain(env, row) };
}

/** Mail must never be quietly moved: a domain whose mail goes to a real mailbox, or is forwarded to one, stays as it is. */
async function receivesElsewhere(c: HostedConfig, zoneId: string, domain: string): Promise<string> {
  const mx = await cf<Rec[]>(c.cfToken, `/zones/${zoneId}/dns_records?type=MX&name=${encodeURIComponent(domain)}`);
  if (!mx.ok) return `The mail records of ${domain} could not be read: ${mx.error}`;
  const other = (mx.result ?? []).filter(r => !CF_MX.test(r.content));
  if (other.length) return `Mail for ${domain} already goes to ${other[0].content}. Joining would take it away from there, so nothing was changed.`;
  const rule = await cf<{ enabled?: boolean; actions?: { type: string; value?: string[] }[] }>(c.cfToken, `/zones/${zoneId}/email/routing/rules/catch_all`);
  const a = rule.ok && rule.result?.enabled ? rule.result.actions?.find(x => x.type !== 'drop' && !(x.type === 'worker' && (x.value ?? []).includes(c.workerName))) : undefined;
  return a ? `Mail for ${domain} is already passed on to ${(a.value ?? ['somewhere else']).join(', ')}. Joining would take it away from there, so nothing was changed.` : '';
}

const bare = (s: string) => s.replace(/"\s+"/g, '').replace(/^"|"$/g, '');
/** A TXT value longer than 255 characters travels in pieces. */
const quoted = (s: string) => (s.length <= 255 ? s : (s.match(/.{1,250}/g) ?? []).map(p => `"${p}"`).join(' '));

/** Bring a domain's records up to what sending needs, and write down what each says now. */
export async function checkDomain(env: Env, row: NetDomain): Promise<NetDomain> {
  const c = await hostedConfig(env), out = await outgoing(env);
  const checks: Check[] = [];
  const say = (key: Check['key'], ok: boolean, text: string) => { checks.push({ key, ok, text: text.slice(0, 400) }); return ok; };
  const api = <T>(path: string, init?: RequestInit) => cf<T>(c!.cfToken, `/zones/${row.zone_id}${path}`, init);
  const txt = (name: string) => api<Rec[]>(`/dns_records?type=TXT&name=${encodeURIComponent(name)}`);
  const put = async (had: Rec | undefined, name: string, content: string) =>
    (had ? await api(`/dns_records/${had.id}`, { method: 'PATCH', body: JSON.stringify({ content: quoted(content) }) })
      : await api('/dns_records', { method: 'POST', body: JSON.stringify({ type: 'TXT', name, content: quoted(content), ttl: 1 }) })).error;

  const z = c ? await cf<Zone>(c.cfToken, `/zones/${row.zone_id}`) : { ok: false, error: 'Cloudflare is not connected.' } as const;
  const active = z.ok && 'result' in z && z.result?.status === 'active';
  if (!say('zone', active, active ? 'On your Cloudflare account' : z.ok ? 'Not active on Cloudflare yet. Its nameservers have to point there first.' : z.error) || !c) return keep(env, row, checks);

  const taken = await receivesElsewhere(c, row.zone_id, row.domain);
  if (taken) say('receive', false, taken);
  else {
    const on = await api('/email/routing/enable', { method: 'POST', body: '{}' });
    const rule = await api('/email/routing/rules/catch_all', { method: 'PUT', body: JSON.stringify({ name: 'Protected Central sending network', enabled: true, matchers: [{ type: 'all' }], actions: [{ type: 'worker', value: [c.workerName] }] }) });
    const st = await api<{ enabled?: boolean }>('/email/routing');
    const good = st.ok && !!st.result?.enabled && rule.ok;
    say('receive', good, good ? 'Answers arrive here' : rule.error || (/already/i.test(on.error) ? '' : on.error) || st.error || 'Cloudflare is still switching it on.');
  }

  const t = await txt(row.domain);
  const spfs = (t.result ?? []).filter(r => /^v=spf1\b/i.test(bare(r.content)));
  const want = out ? mergeSpf(spfs.map(r => r.content), [CF_SPF, out.spf]) : '';
  if (!t.ok) say('spf', false, t.error);
  else if (want === null) say('spf', false, `${row.domain} has ${spfs.length} SPF records, and with more than one every check fails. Merge them in Cloudflare, under DNS.`);
  else if (!want) say('spf', false, 'Waits for the outgoing mail server.');
  else { const e = spfs[0] && bare(spfs[0].content) === want ? '' : await put(spfs[0], row.domain, want); say('spf', !e, e || 'Says which servers may send for it'); }

  const at = `${SELECTOR}._domainkey.${row.domain}`, key = dkimRecord(row.dkim_pub);
  const k = await txt(at);
  const ke = !k.ok ? k.error : k.result?.[0] && bare(k.result[0].content) === key ? '' : await put(k.result?.[0], at, key);
  say('dkim', !ke, ke || 'Each email can be checked as its own');

  const dm = `_dmarc.${row.domain}`;
  const d = await txt(dm);
  const de = !d.ok ? d.error : (d.result ?? []).some(r => /^v=DMARC1/i.test(bare(r.content))) ? '' : await put(undefined, dm, 'v=DMARC1; p=none');
  say('dmarc', !de, de || 'Says what to do with a forged one');
  say('server', !!out, out ? `Goes out through ${out.host}` : 'No outgoing mail server yet.');
  return keep(env, row, checks);
}
async function keep(env: Env, row: NetDomain, checks: Check[]): Promise<NetDomain> {
  const next = { ...row, checks: JSON.stringify(checks), ready: Number(checks.length === 6 && checks.every(x => x.ok)), checked_at: nowIso() };
  await env.DB.prepare('UPDATE crm_send_domains SET checks = ?, ready = ?, checked_at = ? WHERE id = ?').bind(next.checks, next.ready, next.checked_at, row.id).run();
  return next;
}
export const netDomain = (env: Env, id: string) => env.DB.prepare('SELECT * FROM crm_send_domains WHERE id = ?').bind(id).first<NetDomain>();

/** Out of the network. Its records in Cloudflare stay as they are: an answer to an old email must still find its way here. */
export async function removeNetworkDomain(env: Env, id: string): Promise<Refusal | { ok: true }> {
  const used = await env.DB.prepare("SELECT 1 FROM crm_client_mails m JOIN crm_send_mailboxes b ON b.id = m.mailbox_id WHERE b.domain_id = ? AND m.sent_at > ? LIMIT 1").bind(id, ago(30)).first();
  if (used) return { ok: false, error: 'This domain wrote to people in the last 30 days, and their answers still come to it. Switch its mailboxes off instead.' };
  await env.DB.batch([env.DB.prepare('DELETE FROM crm_send_mailboxes WHERE domain_id = ?').bind(id), env.DB.prepare('DELETE FROM crm_send_domains WHERE id = ?').bind(id)]);
  return { ok: true };
}

/* ── Mailboxes ── */

export async function addBoxes(env: Env, domainId: string, raw: string): Promise<{ ok: true; added: number } | Refusal> {
  const no = (error: string): Refusal => ({ ok: false, error, field: 'network.box' });
  const d = await netDomain(env, domainId);
  if (!d) return no('That domain is not in the network.');
  const names = [...new Set(String(raw ?? '').toLowerCase().split(/[\s,;]+/).map(x => x.replace(/@.*$/, '')).filter(Boolean))];
  if (!names.length || names.some(x => !LOCAL.test(x))) return no('Type names like azeem or hello, with commas between them.');
  const have = (await env.DB.prepare('SELECT address FROM crm_send_mailboxes WHERE domain_id = ?').bind(domainId).all<{ address: string }>()).results ?? [];
  const fresh = names.map(x => `${x}@${d.domain}`).filter(a => !have.some(h => h.address === a));
  if (!fresh.length) return no('Those are there already.');
  if (have.length + fresh.length > PER_DOMAIN) return no(`${PER_DOMAIN} mailboxes on one domain at most. More than that and its name is at risk; use another domain.`);
  await env.DB.batch(fresh.map(a => env.DB.prepare('INSERT OR IGNORE INTO crm_send_mailboxes (id, domain_id, address, created_at) VALUES (?,?,?,?)').bind(`sb-${crypto.randomUUID()}`, domainId, a, nowIso())));
  return { ok: true, added: fresh.length };
}
export const switchBox = (env: Env, id: string, off: boolean) => env.DB.prepare('UPDATE crm_send_mailboxes SET off = ? WHERE id = ?').bind(off ? 1 : 0, id).run();

export interface Box extends BoxFacts {
  id: string; address: string; domainId: string; domain: string; dkimKey: string; nextAt: string; problem: string;
  sentToday: number; warmToday: number; sentWeek: number; badWeek: number;
  state: BoxState; cap: number; warm: number; why: string;
}
/** Every mailbox with where it stands now. */
export async function boxes(env: Env, now = Date.now()): Promise<Box[]> {
  const [rows, days, proof] = await Promise.all([
    env.DB.prepare(`SELECT b.id, b.address, b.off, b.warm_from, b.next_at, b.problem, d.id AS did, d.domain, d.ready, d.rest_until, d.dkim_key
      FROM crm_send_mailboxes b JOIN crm_send_domains d ON d.id = b.domain_id ORDER BY d.created_at, b.created_at, b.address`).all<Record<string, string> & { off: number; ready: number }>(),
    env.DB.prepare(`SELECT x.mailbox_id AS id, SUM(CASE WHEN day = ? THEN sent ELSE 0 END) AS st, SUM(CASE WHEN day = ? THEN warm ELSE 0 END) AS wt, SUM(sent) AS sw, SUM(bad) AS bw FROM crm_send_days x
      JOIN crm_send_mailboxes b ON b.id = x.mailbox_id JOIN crm_send_domains d ON d.id = b.domain_id
      WHERE day > ? AND (day = ? OR day > substr(d.rest_until, 1, 10)) GROUP BY x.mailbox_id`).bind(today(), today(), ago(7).slice(0, 10), today()).all<{ id: string; st: number; wt: number; sw: number; bw: number }>(),
    env.DB.prepare("SELECT from_id AS id, COUNT(*) AS n, SUM(auth = 'fail' AND arrived_at > ?) AS f FROM crm_send_warm WHERE arrived_at <> '' GROUP BY from_id").bind(ago(3)).all<{ id: string; n: number; f: number }>(),
  ]);
  const day = new Map((days.results ?? []).map(r => [r.id, r])), got = new Map((proof.results ?? []).map(r => [r.id, r]));
  return (rows.results ?? []).map(r => {
    const d = day.get(r.id), p = got.get(r.id);
    const f: BoxFacts = { off: !!r.off, domainReady: !!r.ready, restUntil: r.rest_until, warmFrom: r.warm_from, arrived: p?.n ?? 0, failed: p?.f ?? 0 };
    return { ...f, ...boxState(f, now), id: r.id, address: r.address, domainId: r.did, domain: r.domain, dkimKey: r.dkim_key, nextAt: r.next_at, problem: r.problem, sentToday: d?.st ?? 0, warmToday: d?.wt ?? 0, sentWeek: d?.sw ?? 0, badWeek: d?.bw ?? 0 };
  });
}
/** What a customer may know of it: whether emails can go, and from about when. */
export function roadOf(all: Box[], now = Date.now()): Road {
  const cap = all.reduce((n, b) => n + b.cap, 0);
  const from = all.map(b => opensAt(b, now)).filter(Boolean).sort()[0] ?? '';
  return { state: cap ? 'open' : from ? 'warming' : 'none', from: cap ? '' : from, cap };
}

/* ── Sending from one ── */

export const newMessageId = (domain: string) => `${crypto.randomUUID()}@${domain}`;
export async function sendFrom(env: Env, out: Outgoing, b: Box, m: Omit<MessageInput, 'fromEmail' | 'dkim' | 'replyTo'>): Promise<Delivered> {
  const mb: Mailbox = {
    id: b.id, accountId: '', label: b.address, isPrimary: false,
    smtp: { host: out.host, port: out.port, encryption: out.encryption, username: out.username, password: out.password },
    from: { name: m.fromName, email: b.address, replyTo: b.address }, imap: { host: '', port: 0, encryption: 'ssl', username: '', password: '', folder: '' },
    provider: { name: 'smtp', key: '', secret: '', domain: '', url: '' },
  };
  return deliver(mb, { ...m, fromEmail: b.address, replyTo: b.address, dkim: { domain: b.domain, key: await decryptSecret(await installSecret(env.DB, SECRET), b.dkimKey) } });
}
export const countDay = (env: Env, id: string, what: 'sent' | 'warm' | 'bad') =>
  env.DB.prepare(`INSERT INTO crm_send_days (mailbox_id, day, ${what}) VALUES (?, ?, 1) ON CONFLICT(mailbox_id, day) DO UPDATE SET ${what} = ${what} + 1`).bind(id, today());
/** Our server could not be used: every mailbox meets the same wall, so this one waits half an hour before it tries again. */
export const boxProblem = (env: Env, id: string, error: string) =>
  env.DB.prepare('UPDATE crm_send_mailboxes SET problem = ?, next_at = ? WHERE id = ?').bind(error.slice(0, 300), new Date(Date.now() + 30 * 60_000).toISOString(), id).run();

/** One of its emails came back, or was refused as unwanted. Too many and the whole domain rests: receivers judge the domain, not the name before the @. */
export async function wentBad(env: Env, mailboxId: string): Promise<void> {
  await countDay(env, mailboxId, 'bad').run();
  const all = await boxes(env), me = all.find(b => b.id === mailboxId);
  if (!me || (me.restUntil && Date.parse(me.restUntil) > Date.now())) return;
  const same = all.filter(b => b.domainId === me.domainId);
  const sent = same.reduce((n, b) => n + b.sentWeek, 0), bad = same.reduce((n, b) => n + b.badWeek, 0);
  if (!shouldRest(sent, bad)) return;
  const until = new Date(Date.now() + REST_DAYS * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE crm_send_domains SET rest_until = ?, rest_why = ? WHERE id = ?').bind(until, `${bad} of ${sent} emails in a week came back or were refused.`, me.domainId),
    env.DB.prepare("UPDATE crm_send_mailboxes SET warm_from = ?1 WHERE domain_id = ?2 AND warm_from <> '' AND warm_from < ?1").bind(warmFromAfterRest(until), me.domainId),
  ]);
}

/* ── The warm-up, every minute ── */

export async function runWarmUp(env: Env, now = clock(env)): Promise<number> {
  const all = await boxes(env, now);
  if (!all.length) return 0;
  const out = await outgoing(env);
  if (!out) return 0;
  let n = 0;
  const ready = all.filter(b => b.warm > 0 && !(b.problem && b.nextAt > nowIso()));
  const send = async (b: Box, to: { id: string; email: string }, subject: string, text: string, replyOf = '') => {
    const id = newMessageId(b.domain), row = `sw-${crypto.randomUUID()}`;
    /* Written down first: two minutes that overlap must not both send it. */
    await env.DB.prepare('INSERT INTO crm_send_warm (id, from_id, to_id, to_email, message_id, subject, reply_of, sent_at) VALUES (?,?,?,?,?,?,?,?)').bind(row, b.id, to.id, to.email, id, subject, replyOf, nowIso()).run();
    const r = await sendFrom(env, out, b, { fromName: personOf(b.address), to: to.email, subject, text, html: `<div>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</div>`, messageId: id, inReplyTo: replyOf || undefined });
    if (!r.ok) {
      await env.DB.prepare('DELETE FROM crm_send_warm WHERE id = ?').bind(row).run();
      await boxProblem(env, b.id, r.error);
      return false;
    }
    await env.DB.batch([countDay(env, b.id, 'warm'), env.DB.prepare("UPDATE crm_send_mailboxes SET problem = '', warm_from = CASE WHEN warm_from = '' THEN ? ELSE warm_from END WHERE id = ?").bind(nowIso(), b.id)]);
    n++;
    return true;
  };

  /* Answers that are due. */
  const due = (await env.DB.prepare("UPDATE crm_send_warm SET answer_at = '' WHERE id IN (SELECT id FROM crm_send_warm WHERE answer_at <> '' AND answer_at <= ? LIMIT 3) RETURNING *").bind(nowIso()).all<{ id: string; from_id: string; to_id: string; message_id: string; subject: string }>()).results ?? [];
  for (const w of due) {
    const b = ready.find(x => x.id === w.to_id), to = all.find(x => x.id === w.from_id);
    if (b && to) await send(b, { id: to.id, email: to.address }, `Re: ${w.subject.replace(/^Re: /, '')}`, warmLetter(b.id + w.id, true).text, w.message_id);
  }
  /* New ones, spread over the day. A server that is down fails once a minute, not once a mailbox. */
  for (const b of ready.filter(x => warmDue(x.id, x.warm, x.warmToday, now)).slice(0, 4)) {
    const others = all.filter(x => x.id !== b.id && !x.off && x.domainReady);
    const away = others.filter(x => x.domainId !== b.domainId);
    const from = away.length ? away : others;
    const seed = out.seeds.length && (!from.length || Math.random() < 0.34) ? out.seeds[Math.floor(Math.random() * out.seeds.length)] : '';
    const box = from[Math.floor(Math.random() * from.length)];
    if (!seed && !box) break;
    const l = warmLetter(`${b.id}${now}`);
    if (!await send(b, seed ? { id: '', email: seed } : { id: box.id, email: box.address }, l.subject, l.text)) break;
  }
  return n;
}
/** "azeem.k@…" → "Azeem K". */
const personOf = (address: string) => address.split('@')[0].split(/[._+-]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

/** Domains that were not ready, or not looked at for a day: three at a time, from the five-minute run. */
export async function recheckDomains(env: Env): Promise<void> {
  const rows = (await env.DB.prepare('SELECT * FROM crm_send_domains WHERE checked_at < ? OR (ready = 0 AND checked_at < ?) ORDER BY checked_at LIMIT 3').bind(ago(1), new Date(Date.now() - 20 * 60_000).toISOString()).all<NetDomain>()).results ?? [];
  for (const r of rows) await checkDomain(env, r);
}

/* ── What arrives ── */

export interface Arrived {
  box: { id: string; address: string }; messageId: string; refs: string[];
  from: string; fromName: string; subject: string; text: string; automatic: boolean;
  /** Addresses that do not take mail, when this is a server saying so. */
  bounced: string[]; isBounce: boolean;
  /** What they attached, without the pictures of a signature. */
  files: { name: string; mime: string; bytes: ArrayBuffer }[];
}
/** Mail for the network. Null: not one of its domains, somebody else's to take. */
export async function receiveHere(message: ForwardableEmailMessage, env: Env): Promise<Arrived | 'done' | null> {
  const to = String(message.to ?? '').trim().toLowerCase();
  const box = await env.DB.prepare('SELECT id, address FROM crm_send_mailboxes WHERE address = ?').bind(to).first<{ id: string; address: string }>();
  if (!box) {
    if (!await env.DB.prepare('SELECT 1 FROM crm_send_domains WHERE domain = ?').bind(to.split('@')[1] ?? '').first()) return null;
    message.setReject('No such address here.');
    return 'done';
  }
  const rl = await rateLimit(env, { what: 'network-in', who: box.id, max: 400, windowSeconds: 3600 });
  if (!rl.allowed || message.rawSize > 10 * 1024 * 1024) { message.setReject(rl.allowed ? 'That message is too large.' : 'This mailbox is receiving too much mail. Try again later.'); return 'done'; }
  const p = await PostalMime.parse(await new Response(message.raw).arrayBuffer());
  const head = (k: string) => p.headers.filter(h => h.key === k).map(h => h.value);
  const ids = (s: string) => [...s.matchAll(/<([^<>\s]+)>/g)].map(m => m[1]);
  const from = String(p.from?.address ?? message.from ?? '').trim().toLowerCase(), subject = String(p.subject ?? '').slice(0, 300);
  const refs = [...new Set([...ids(head('in-reply-to').join(' ')), ...ids(head('references').join(' ')).reverse()])].slice(0, 20);
  const messageId = ids(String(p.messageId ?? ''))[0] ?? '';

  /* One of ours writing to another of ours. */
  const sender = await env.DB.prepare('SELECT id FROM crm_send_mailboxes WHERE address = ?').bind(from).first<{ id: string }>();
  if (sender) {
    /* By its Message-ID, or by who and what when the server on the way wrote its own. */
    const w = await env.DB.prepare("SELECT id, reply_of FROM crm_send_warm WHERE from_id = ? AND to_id = ? AND arrived_at = '' AND (message_id = ? OR subject = ?) ORDER BY message_id = ? DESC, sent_at LIMIT 1").bind(sender.id, box.id, messageId, subject, messageId).first<{ id: string; reply_of: string }>();
    if (w) {
      const answer = !w.reply_of && Math.random() < 0.5 ? new Date(Date.now() + (20 + Math.random() * 220) * 60_000).toISOString() : '';
      await env.DB.prepare('UPDATE crm_send_warm SET arrived_at = ?, auth = ?, answer_at = ?, message_id = CASE WHEN ? <> \'\' THEN ? ELSE message_id END WHERE id = ?')
        .bind(nowIso(), authOf([...head('authentication-results'), ...head('arc-authentication-results').map(h => h.replace(/^\s*i=\d+;\s*/, ''))]), answer, messageId, messageId, w.id).run();
    }
    return 'done';
  }
  const strip = (h: string) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|blockquote)>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const text = (p.text || strip(p.html ?? '')).slice(0, 20_000);
  /* The part of a bounce that a machine writes for a machine comes as an attachment. */
  const parts = (p.attachments ?? []).filter(a => /^(message|text)\//.test(a.mimeType)).map(a => (typeof a.content === 'string' ? a.content : new TextDecoder().decode(a.content))).join('\n').slice(0, 20_000);
  const dsn = parseDsn({ from, fromName: p.from?.name, subject, body: `${head('content-type').join(' ')}\n${text}\n${parts}` });
  return {
    box, messageId, refs: dsn.isDsn ? [...refs, ...ids(/^message-id:.*$/gim.exec(parts)?.[0] ?? '')] : refs, from, fromName: String(p.from?.name ?? '').slice(0, 120), subject, text,
    automatic: isAutomatic({ auto: head('auto-submitted').join(' '), precedence: head('precedence').join(' '), subject }), isBounce: dsn.isDsn, bounced: dsn.hard,
    files: dsn.isDsn ? [] : (p.attachments ?? []).filter(a => a.disposition !== 'inline' && !a.related).slice(0, 10).map(a => ({ name: a.filename || 'file', mime: a.mimeType, bytes: typeof a.content === 'string' ? new TextEncoder().encode(a.content).buffer as ArrayBuffer : a.content as ArrayBuffer })),
  };
}

/* ── The owner's screen ── */

export async function networkView(env: Env): Promise<NetworkView> {
  const [all, domains, out, c, lost] = await Promise.all([
    boxes(env), env.DB.prepare('SELECT * FROM crm_send_domains ORDER BY created_at').all<NetDomain>(), outgoing(env), hostedConfig(env),
    env.DB.prepare("SELECT id, from_email AS email, from_name AS name, subject, body, at FROM crm_client_replies WHERE account_id = '' ORDER BY at DESC LIMIT 20").all<NetworkView['unplaced'][number]>(),
  ]);
  return {
    cloudflare: !!c, server: outgoingView(out), road: roadOf(all),
    domains: (domains.results ?? []).map(d => ({
      id: d.id, domain: d.domain, ready: !!d.ready, checks: JSON.parse(d.checks || '[]') as Check[], checkedAt: d.checked_at, restUntil: Date.parse(d.rest_until) > Date.now() ? d.rest_until : '', restWhy: d.rest_why,
      boxes: all.filter(b => b.domainId === d.id).map(b => ({
        id: b.id, address: b.address, state: b.state, why: b.why, problem: b.problem, day: warmDay(b.warmFrom, Date.now()), cap: b.cap, warm: b.warm, opens: opensAt(b),
        sentToday: b.sentToday, warmToday: b.warmToday, sentWeek: b.sentWeek, badWeek: b.badWeek, arrived: b.arrived,
      })),
    })),
    unplaced: lost.results ?? [],
  };
}
