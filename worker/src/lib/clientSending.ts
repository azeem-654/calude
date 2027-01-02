/**
 * Sending a campaign of the client finder (docs/CLIENT-FINDER-PLAN.md §7 step
 * 4): an email written for each approved person, the customer's yes, the
 * follow-ups, and what comes back. The mailboxes are the operator's network
 * (lib/sendNetwork.ts); the rules are lib/sendNetworkPlan.ts.
 *
 * ── Two yeses before anybody is written to ──
 *
 * The person is approved on the People tab (stage 'approved'), and "Start
 * sending" is pressed (`send_on`). Unless the customer chose otherwise, each
 * email is a third: it waits as 'read' until they say it may go. Nothing else
 * sets any of these, and all are looked at again at the moment of sending, with
 * who asked to be left alone, what bounced, and every limit.
 *
 * ── Never twice ──
 *
 * One row a person and step, by the table's own rule. A row is claimed before
 * it goes, and one that was claimed and never heard of again is 'unsure': it is
 * shown, and not sent again.
 *
 * ── A follow-up is the same conversation ──
 *
 * From the same mailbox, as an answer to the first. Any answer at all ends
 * them, except a machine's "I am on holiday".
 */
import { check, emailFare, record, type EmailFare } from './allowanceStore';
import { suppress } from './bounces';
import { MATERIAL, Said, ask, signer, writeLetter, type Asker } from './clientSearch';
import { sellerOf } from './clientCampaign';
import { manageOf, stopIfDead } from './clientManage';
import { styleOf } from './clientManagePlan';
import { cleanBrief, emailKey, type Brief, type CampaignRow } from './clientCampaignPlan';
import { parse } from './clientSetupPlan';
import { cleanWho } from './peoplePlan';
import { removedOf } from './placesIndex';
import { nowIso, type Env } from './db';
import { logDelivery } from './deliveryLog';
import { isFreeMail } from './emailVerify';
import { notify } from './office';
import { keepFiles, openTalk, ownerOf } from './clientReplies';
import { boxProblem, boxes, clock, countDay, newMessageId, outgoing, sendFrom, wentBad, type Arrived } from './sendNetwork';
import {
  NO_MAILS, ahead, asksToStop, cleanSending, dress, forNow, gapMinutes, nextOpen, ourServerFailed, ownWords, refusedAsUnwanted, zoneOf,
  type MailCounts, type Sending,
} from './sendNetworkPlan';
import { NO_ANSWER } from './smtp';
import { suppressedSet, unsubscribeUrl } from './suppression';

const later = (seconds: number, from = Date.now()) => new Date(from + seconds * 1000).toISOString();
const DAY = 86_400;
/** Written in one go for one campaign, and campaigns in one minute. Writing takes an AI up to half a minute each. */
const WRITE = 3, AT_ONCE = 4, SEND = 12;
/** Waiting for the same person to be tried again: a full mailbox, a busy server. */
const TRIES = 3;

export interface Mail {
  id: string; account_id: string; project_id: string; campaign_id: string; prospect_id: string; step: number; to_email: string; to_name: string; subject: string; body: string; known: string; key: string; style: string;
  edited: number; status: 'later' | 'read' | 'ready' | 'sending' | 'sent' | 'failed' | 'unsure' | 'stopped'; due_at: string; zone: string; mailbox_id: string; message_id: string; sent_at: string; bounced: number; error: string; tries: number;
}

/* ── Counting ── */

/** Each campaign's emails, by where they stand. One campaign, or all of a business workspace. */
export async function mailCounts(env: Env, accountId: string, where: { project?: string; campaign?: string }): Promise<Map<string, MailCounts>> {
  const [col, id] = where.campaign ? ['campaign_id', where.campaign] : ['project_id', where.project ?? ''];
  const [mails, replies, hot] = await Promise.all([
    env.DB.prepare(`SELECT campaign_id AS id, SUM(status = 'read') AS read, SUM(status = 'ready') AS ready, SUM(status = 'later') AS later, SUM(status IN ('sent', 'unsure')) AS sent, SUM(step = 0 AND status <> 'stopped') AS people, SUM(step = 0 AND status IN ('sent', 'unsure')) AS wrote, SUM(step = 0 AND status IN ('read', 'ready')) AS first, SUM(step = 0 AND status = 'stopped') AS out,
      SUM(status = 'failed' AND bounced = 0) AS failed, SUM(bounced) AS bounced, SUM(status = 'stopped') AS stopped, SUM(status IN ('sent', 'unsure') AND substr(sent_at, 1, 10) = ?) AS today FROM crm_client_mails WHERE account_id = ? AND ${col} = ? GROUP BY campaign_id`)
      .bind(nowIso().slice(0, 10), accountId, id).all<MailCounts & { id: string }>(),
    env.DB.prepare(`SELECT campaign_id AS id, COUNT(DISTINCT prospect_id) AS n FROM crm_client_replies WHERE account_id = ? AND ${col} = ? AND kind <> 'auto' GROUP BY campaign_id`).bind(accountId, id).all<{ id: string; n: number }>(),
    env.DB.prepare(`SELECT campaign_id AS id, COUNT(*) AS n FROM crm_client_talks WHERE account_id = ? AND ${col} = ? AND sort = 'hot' GROUP BY campaign_id`).bind(accountId, id).all<{ id: string; n: number }>(),
  ]);
  const out = new Map<string, MailCounts>();
  for (const { id: c, ...n } of mails.results ?? []) out.set(c, { ...NO_MAILS, ...Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v ?? 0])) });
  for (const r of replies.results ?? []) out.set(r.id, { ...(out.get(r.id) ?? NO_MAILS), replied: r.n });
  for (const r of hot.results ?? []) out.set(r.id, { ...(out.get(r.id) ?? NO_MAILS), hot: r.n });
  return out;
}

/* ── Writing ── */

/** What an email was written from. Change any of it, and one that has not gone is written again. */
const keyOf = (b: Brief, s: Sending) => JSON.stringify([emailKey(b), s.from, s.lang]);
const COUNTRY = new Intl.DisplayNames(['en'], { type: 'region' });
const countryOf = (place: string) => place.split(',').at(-1)?.trim() ?? '';

/** The letter after the last one. Shorter each time: nobody reads a second sales pitch. */
async function writeFollowUp(env: Env, who: Asker, o: { from: string; business: string; to: string; step: number; before: string[]; offer: string; problem: string; lang: string }): Promise<string> {
  const raw = await ask<{ body?: unknown }>(env, who, [
    `Write follow-up number ${o.step} to an email that was not answered. One busy, polite person to another.`,
    MATERIAL,
    `<<<\nFROM: ${o.from}, ${o.business}\nTO: ${o.to}\nSelling: ${o.offer}\nWhy they may need it: ${o.problem}\n${o.before.map((b, i) => `EMAIL ${i + 1}:\n${b}`).join('\n\n')}\n>>>`,
    `Rules: 20 to 50 words. Plain words, no exclamation marks. Do not repeat the emails before, do not say "just following up", "bumping" or "circling back", and never blame them for not answering. Say one new, useful thing from the material, or ask the question in a simpler way.${o.step > 1 ? ' Make it easy to say no.' : ''}`,
    'Never state a price, a discount, a result, a client or a number that the material does not state. Never say you met, called or visited.',
    `Begin with the same greeting as the first email and sign off with "${o.from}". No links, no placeholders, no brackets.${o.lang ? ` Write it in ${o.lang}, like the emails before.` : ''}`,
    'Return JSON only: {"body":""} with \\n between lines.',
  ].join('\n'), 0.5, 'write');
  const body = String(raw.body ?? '').replace(/\r/g, '').replace(/\\n/g, '\n').replace(/[^\P{Cc}\n]+/gu, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 900);
  if (body.length < 30 || /\[[^\]]{2,40}\]|\{\{/.test(body)) throw new Said('The follow-up did not come out right.');
  return body;
}

interface Person { id: string; ref: string; name: string; email: string; phone: string; website: string; address: string; category: string; query: string; person_name: string; person_role: string; note: string }

/** Its own limit a day, or the smaller share automatic management gave it. */
const dayOf = (c: CampaignRow, s: Sending) => (c.share >= 0 ? Math.min(s.perDay, c.share) : s.perDay);

/** What one campaign needs written now: follow-ups that are nearly due, then first emails up to a day's worth ahead. */
export async function writeSome(env: Env, id: string, accountId: string, most = WRITE): Promise<number> {
  const row = await env.DB.prepare("UPDATE crm_client_campaigns SET send_lease = ? WHERE id = ? AND account_id = ? AND send_on = 1 AND held = 0 AND status = 'on' AND send_lease < ? RETURNING *").bind(later(150), id, accountId, nowIso()).first<CampaignRow>();
  if (!row) return 0;
  const brief = cleanBrief(parse(row.brief, {})), s = cleanSending(parse(row.sending, {})), key = keyOf(brief, s);
  let n = 0, why = '';
  try {
    const unsent = "account_id = ? AND campaign_id = ? AND edited = 0 AND status IN ('read', 'ready') AND key <> ?";
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM crm_client_mails WHERE ${unsent} AND step = 0`).bind(accountId, id, key),
      env.DB.prepare(`UPDATE crm_client_mails SET status = 'later', body = '' WHERE ${unsent}`).bind(accountId, id, key),
    ]);
    const me = await sellerOf(env, accountId, row.project_id);
    if (!me) return 0;
    const who: Asker = { id, account_id: accountId, tries: 0, inside: 'email' };
    const from = s.from || await signer(env, row.user_email, me.name);
    const pay = async () => {
      const a = await check(env, accountId, 'ai_emails', 1);
      if (!a.ok) throw new Said(a.message, true);
      return a.standing;
    };
    const status = s.read ? 'read' : 'ready';

    const next = (await env.DB.prepare("SELECT * FROM crm_client_mails WHERE account_id = ? AND campaign_id = ? AND status = 'later' AND due_at < ? ORDER BY due_at LIMIT ?").bind(accountId, id, later(DAY), most).all<Mail>()).results ?? [];
    for (const m of next) {
      const standing = await pay();
      const before = (await env.DB.prepare('SELECT body FROM crm_client_mails WHERE prospect_id = ? AND account_id = ? AND step < ? ORDER BY step').bind(m.prospect_id, accountId, m.step).all<{ body: string }>()).results ?? [];
      const place = parse<{ country?: string }>(m.known || '{}', {}).country ?? '';
      const body = await writeFollowUp(env, who, { from, business: me.name, to: m.to_name, step: m.step, before: before.map(b => b.body), offer: brief.offer || me.services, problem: brief.problem, lang: s.lang === 'theirs' && place ? `the language of business in ${place}` : '' });
      await env.DB.prepare("UPDATE crm_client_mails SET body = ?, status = ?, key = ?, updated_at = ? WHERE id = ? AND status = 'later'").bind(body, status, key, nowIso(), m.id).run();
      await record(env, accountId, 'ai_emails', m.id, 1, standing);
      n++;
    }

    const counts = (await mailCounts(env, accountId, { campaign: id })).get(id) ?? NO_MAILS;
    const approved = (await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage = 'approved'").bind(accountId, id).first<{ n: number }>())?.n ?? 0;
    const people = n >= most ? [] : (await env.DB.prepare(
      `SELECT p.id, p.ref, p.name, p.email, p.phone, p.website, p.address, p.category, p.query, p.person_name, p.person_role, p.note FROM crm_project_prospects p LEFT JOIN crm_client_mails m ON m.prospect_id = p.id AND m.step = 0
        WHERE p.account_id = ? AND p.campaign_id = ? AND p.stage = 'approved' AND p.email <> '' AND m.id IS NULL ORDER BY p.decided_at, p.found_at, p.id LIMIT ?`,
    ).bind(accountId, id, Math.min(most - n, ahead({ ...s, perDay: dayOf(row, s) }, counts, approved))).all<Person>()).results ?? [];
    const no = people.length ? await suppressedSet(env, accountId) : new Set<string>();
    /* Each is paid for before the next is asked for, and written side by side: three in a row was a minute and a half. */
    const go = people.filter(p => !no.has(p.email)), asked = people.filter(p => no.has(p.email));
    /* Asked to be left alone after they were approved: put under "Not sent" with the reason. Only passed over, they would stay first in the queue and keep everybody behind them waiting. */
    if (asked.length) {
      const now = nowIso();
      await env.DB.batch(asked.map(p => env.DB.prepare(
        `INSERT OR IGNORE INTO crm_client_mails (id, account_id, project_id, campaign_id, prospect_id, step, to_email, to_name, subject, body, key, status, error, due_at, created_at, updated_at) VALUES (?,?,?,?,?,0,?,?,'','',?,'stopped','They asked not to be emailed',?,?,?)`,
      ).bind(`cm-${crypto.randomUUID()}`, accountId, row.project_id, id, p.id, p.email, p.name, key, now, now, now)));
      n += asked.length;
    }
    if (go.length) {
      /* Evenly, until one way to open has proved better (lib/clientManage.ts). */
      const m = await manageOf(env, accountId, row.project_id), share = m.auto ? m.style_b : 50;
      const a = await check(env, accountId, 'ai_emails', 1);
      if (!a.ok) throw new Said(a.message, true);
      const some = go.slice(0, a.left < 0 ? go.length : Math.max(1, Math.min(go.length, a.left)));
      const done = await Promise.allSettled(some.map(async (p, i) => {
        const place = p.query.split('|')[1] ?? '';
        const at = brief.places.find(x => x.name.toLowerCase() === place) ?? (brief.places.length === 1 ? brief.places[0] : null);
        const country = at?.cc ? COUNTRY.of(at.cc) ?? '' : countryOf(p.address);
        const style = styleOf(counts.people + i, share);
        const letter = await writeLetter(env, who, {
          from, business: me.name, what: me.what, selling: brief.offer || me.services, need: brief.problem, style, lang: s.lang === 'theirs' && country ? country : '',
          to: { ref: p.ref, name: p.name, category: p.category, address: p.address, website: p.website, about: parse<{ about?: string }>(p.note, {}).about ?? '', person: p.person_name, role: p.person_role },
        });
        const mid = `cm-${crypto.randomUUID()}`, now = nowIso();
        const r = await env.DB.prepare(
          `INSERT OR IGNORE INTO crm_client_mails (id, account_id, project_id, campaign_id, prospect_id, step, to_email, to_name, subject, body, known, key, style, status, due_at, zone, created_at, updated_at)
           SELECT ?,?,?,?,?,0,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM crm_project_prospects WHERE id = ? AND account_id = ? AND stage = 'approved')`,
        ).bind(mid, accountId, row.project_id, id, p.id, p.email, p.name, letter.subject, letter.body, JSON.stringify({ fact: letter.known, country }), key, style, status, now, zoneOf(at?.cc ?? '', `${place}, ${p.address}`, s.zone), now, now, p.id, accountId).run();
        if (r.meta.changes) { await record(env, accountId, 'ai_emails', mid, 1, a.standing); n++; }
      }));
      const bad = done.find((d): d is PromiseRejectedResult => d.status === 'rejected');
      if (bad && !n) throw bad.reason;
    }
  } catch (e) {
    if (!(e instanceof Said)) console.error('client sending, writing', e);
    why = e instanceof Said ? e.message : 'The emails could not be written just now. It is tried again by itself.';
  }
  /* A failure waits ten minutes: an AI that is down must not be asked every minute for every campaign. */
  await env.DB.prepare('UPDATE crm_client_campaigns SET send_lease = ?, send_why = ? WHERE id = ? AND account_id = ?').bind(why && !n ? later(600) : '', why, id, accountId).run();
  if (n) await tellToRead(env, id, accountId);
  return n;
}

/** "Your emails are ready to read", once for each lot, and only when nobody has the campaign open. */
async function tellToRead(env: Env, id: string, accountId: string): Promise<void> {
  const r = await env.DB.prepare(`SELECT c.name, c.user_email, c.seen_at, COUNT(m.id) AS n, MIN(m.created_at) AS first FROM crm_client_campaigns c JOIN crm_client_mails m ON m.campaign_id = c.id AND m.status = 'read' WHERE c.id = ? AND c.account_id = ?`)
    .bind(id, accountId).first<{ name: string; user_email: string; seen_at: string; n: number; first: string }>();
  if (!r?.n || r.seen_at > later(-45)) return;
  const to = `/campaigns/${encodeURIComponent(id)}?tab=sending`;
  const told = await env.DB.prepare('SELECT 1 FROM crm_notices WHERE to_email = ? AND title LIKE ? AND created_at > ? LIMIT 1').bind(r.user_email, `%to read: ${r.name}`, later(-DAY) < r.first ? r.first : later(-DAY)).first();
  if (!told) await notify(env, r.user_email, `Emails are ready to read: ${r.name}`, 'We wrote them for people you approved. None goes out until you say so. Read them, change what you like, and send them off.', to, 'Read them');
}

/* ── Sending ── */

/** Everybody this must not go to now, and why. '' when it may. */
async function notNow(env: Env, m: Mail): Promise<{ why: string; via: string }> {
  const no = (why: string) => ({ why, via: '' });
  const p = await env.DB.prepare("SELECT stage, email, json_extract(NULLIF(note, ''), '$.who') AS who FROM crm_project_prospects WHERE id = ? AND account_id = ?").bind(m.prospect_id, m.account_id).first<{ stage: string; email: string; who: string | null }>();
  if (!p || p.stage !== 'approved') return no('No longer approved');
  if (p.email !== m.to_email) return no('Their address changed');
  const x = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM crm_client_replies WHERE prospect_id = ?1 AND kind <> 'auto') AS replied, (SELECT COUNT(*) FROM crm_client_mails WHERE to_email = ?2 AND bounced = 1) AS bounced,
    (SELECT COUNT(*) FROM crm_unsubscribes WHERE account_id = ?3 AND email = ?2) AS left`).bind(m.prospect_id, m.to_email, m.account_id).first<{ replied: number; bounced: number; left: number }>();
  if (x?.replied) return no('They answered');
  if (x?.left) return no('They asked not to be emailed');
  return { why: x?.bounced ? 'An email to this address came back' : '', via: cleanWho(parse(p.who ?? '', null))?.via ?? '' };
}
const stop = (env: Env, id: string, why: string) => env.DB.prepare("UPDATE crm_client_mails SET status = 'stopped', error = ?, updated_at = ? WHERE id = ? AND status IN ('later', 'read', 'ready')").bind(why, nowIso(), id);
/** What has not gone to this person yet, and now will not. */
export const stopPerson = (env: Env, accountId: string, prospectId: string, why: string) =>
  env.DB.prepare("UPDATE crm_client_mails SET status = 'stopped', error = ?, updated_at = ? WHERE account_id = ? AND prospect_id = ? AND status IN ('later', 'read', 'ready')").bind(why, nowIso(), accountId, prospectId);

/** Every minute: what may go now, from the mailboxes that may send now. */
export async function sendSome(env: Env, until: number, now = clock(env)): Promise<number> {
  /* Claimed ten minutes ago by a run that never came back. It may have gone. */
  await env.DB.prepare("UPDATE crm_client_mails SET status = 'unsure', sent_at = updated_at, error = ? WHERE status = 'sending' AND updated_at < ?").bind('We did not hear whether it went, so it is not sent again.', later(-600)).run();
  const due = (await env.DB.prepare(
    `SELECT * FROM (SELECT m.*, c.weight, ROW_NUMBER() OVER (PARTITION BY m.campaign_id ORDER BY m.step DESC, m.due_at, m.id) AS turn FROM crm_client_mails m JOIN crm_client_campaigns c ON c.id = m.campaign_id AND c.account_id = m.account_id
      WHERE m.status = 'ready' AND m.due_at <= ? AND c.send_on = 1 AND c.held = 0 AND c.status = 'on') WHERE turn <= 60 ORDER BY turn / MAX(0.2, weight), due_at LIMIT 300`,
  ).bind(nowIso()).all<Mail>()).results ?? [];
  if (!due.length) return 0;
  const out = await outgoing(env);
  const pool = out ? (await boxes(env, now)).filter(b => b.cap > b.sentToday && b.nextAt <= nowIso()) : [];
  if (!out || !pool.length) return 0;

  const camps = new Map<string, CampaignRow | null>(), fares = new Map<string, EmailFare | null>(), names = new Map<string, string>(), no = new Map<string, Set<string>>(), held = new Set<string>(), caps = new Map<string, number>();
  let n = 0;
  for (const m of due) {
    if (n >= SEND || !pool.length || Date.now() > until) break;
    if (held.has(m.campaign_id)) continue;
    const c = camps.get(m.campaign_id) ?? await env.DB.prepare('SELECT * FROM crm_client_campaigns WHERE id = ? AND account_id = ?').bind(m.campaign_id, m.account_id).first<CampaignRow>();
    camps.set(m.campaign_id, c);
    if (!c) continue;
    const s = cleanSending(parse(c.sending, {}));
    /* A follow-up waits for the mailbox that began the conversation, unless that one is gone for good. */
    const mine = m.mailbox_id ? pool.findIndex(b => b.id === m.mailbox_id) : 0;
    if (mine < 0 && await env.DB.prepare('SELECT 1 FROM crm_send_mailboxes WHERE id = ? AND off = 0').bind(m.mailbox_id).first()) continue;
    const box = pool[Math.max(0, mine)];

    const open = nextOpen(now, m.zone || 'UTC', s.hours[0], s.hours[1]);
    if (open > now) { await env.DB.prepare("UPDATE crm_client_mails SET due_at = ? WHERE id = ? AND status = 'ready'").bind(new Date(open).toISOString(), m.id).run(); continue; }
    if (!no.has(m.account_id)) no.set(m.account_id, await suppressedSet(env, m.account_id));
    const { why, via } = no.get(m.account_id)!.has(m.to_email) ? { why: 'They asked not to be emailed', via: '' } : await notNow(env, m);
    if (why) { await stop(env, m.id, why).run(); continue; }
    /* Removed everywhere at their own request, perhaps after this was approved. A list that cannot be read: nothing goes now. */
    const removed = await removedOf(env, [m.to_email]);
    if (!removed) continue;
    if (removed.size) { await stop(env, m.id, 'They asked to be removed').run(); continue; }
    if (!names.has(m.project_id)) names.set(m.project_id, (await sellerOf(env, m.account_id, m.project_id))?.name ?? '');
    const business = names.get(m.project_id)!;
    if (!business || !s.address) { held.add(m.campaign_id); continue; }

    /* The mailbox, then the email: each claimed in one statement, so two minutes that overlap cannot both have it. */
    const got = await env.DB.prepare('UPDATE crm_send_mailboxes SET next_at = ? WHERE id = ? AND next_at = ? AND off = 0').bind(later(gapMinutes(box.cap) * 60), box.id, box.nextAt).run();
    pool.splice(pool.indexOf(box), 1);
    if (!got.meta.changes) continue;
    const free = () => env.DB.prepare('UPDATE crm_send_mailboxes SET next_at = ? WHERE id = ?').bind(box.nextAt, box.id).run();
    const limits = `(SELECT COUNT(*) FROM crm_client_mails x WHERE x.campaign_id = crm_client_mails.campaign_id AND (x.status = 'sending' OR (x.status IN ('sent', 'unsure') AND substr(x.sent_at, 1, 10) = ?))) < ?
      AND (step > 0 OR ? = 0 OR (SELECT COUNT(*) FROM crm_client_mails y WHERE y.campaign_id = crm_client_mails.campaign_id AND y.step = 0 AND y.status IN ('sending', 'sent', 'unsure')) < ?)`;
    /* All of this business's campaigns together, whoever presses or manages what. */
    if (!caps.has(m.project_id)) caps.set(m.project_id, (await manageOf(env, m.account_id, m.project_id)).day_cap);
    const cap = caps.get(m.project_id)!, day = nowIso().slice(0, 10);
    const together = `(? = 0 OR (SELECT COUNT(*) FROM crm_client_mails z WHERE z.account_id = crm_client_mails.account_id AND z.project_id = crm_client_mails.project_id AND (z.status = 'sending' OR (z.sent_at >= ? AND z.status IN ('sent', 'unsure')))) < ?)`;
    const messageId = newMessageId(box.domain);
    const claim = await env.DB.prepare(`UPDATE crm_client_mails SET status = 'sending', mailbox_id = ?, message_id = ?, updated_at = ? WHERE id = ? AND status = 'ready'
      AND EXISTS (SELECT 1 FROM crm_client_campaigns c WHERE c.id = crm_client_mails.campaign_id AND c.send_on = 1 AND c.held = 0 AND c.status = 'on') AND ${limits} AND ${together}`)
      .bind(box.id, messageId, nowIso(), m.id, day, dayOf(c, s), s.most, s.most, cap, day, cap).run();
    if (!claim.meta.changes) { await free(); pool.push(box); held.add(m.campaign_id); continue; }
    const giveUp = (status: string, error: string, more = '') => env.DB.prepare(`UPDATE crm_client_mails SET status = ?, error = ?, updated_at = ?${more} WHERE id = ? AND status = 'sending'`).bind(status, error.slice(0, 300), nowIso(), m.id);

    if (!fares.has(m.account_id)) fares.set(m.account_id, await emailFare(env, m.account_id));
    const fare = fares.get(m.account_id), ref = `${m.id}:${m.tries}`;
    const unpaid = fare ? await fare.pay(ref) : '';
    if (unpaid) {
      await env.DB.batch([giveUp('ready', ''), env.DB.prepare('UPDATE crm_client_campaigns SET send_why = ? WHERE id = ? AND account_id = ?').bind(unpaid, c.id, c.account_id)]);
      await free(); pool.push(box); held.add(m.campaign_id); continue;
    }
    const url = await unsubscribeUrl(env, m.account_id, m.to_email, m.campaign_id);
    const first = m.step ? await env.DB.prepare('SELECT subject, message_id FROM crm_client_mails WHERE prospect_id = ? AND account_id = ? AND step < ? AND message_id <> \'\' ORDER BY step DESC LIMIT 1').bind(m.prospect_id, m.account_id, m.step).first<{ subject: string; message_id: string }>() : null;
    const r = await sendFrom(env, out, box, { fromName: s.from, to: m.to_email, subject: m.subject, ...dress(m.body, { business, address: s.address, stop: url, via: m.step ? '' : via }), unsubscribeUrl: url || undefined, messageId, inReplyTo: first?.message_id });
    if (r.ok || r.error.startsWith(NO_ANSWER)) {
      const at = nowIso(), wait = s.follow[m.step];
      await env.DB.batch([
        giveUp(r.ok ? 'sent' : 'unsure', r.ok ? '' : 'We did not hear whether it went, so it is not sent again.', ', sent_at = updated_at'),
        countDay(env, box.id, 'sent'),
        env.DB.prepare("UPDATE crm_send_mailboxes SET problem = '' WHERE id = ?").bind(box.id),
        env.DB.prepare("UPDATE crm_client_campaigns SET send_why = '' WHERE id = ? AND account_id = ? AND send_why <> ''").bind(c.id, c.account_id),
        ...(wait && r.ok ? [env.DB.prepare(
          `INSERT OR IGNORE INTO crm_client_mails (id, account_id, project_id, campaign_id, prospect_id, step, to_email, to_name, subject, known, style, status, due_at, zone, mailbox_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'later',?,?,?,?,?)`,
        ).bind(`cm-${crypto.randomUUID()}`, m.account_id, m.project_id, m.campaign_id, m.prospect_id, m.step + 1, m.to_email, m.to_name, `Re: ${m.subject.replace(/^Re: /, '')}`, m.known, m.style,
          new Date(nextOpen(now + wait * DAY * 1000, m.zone || 'UTC', s.hours[0], s.hours[1])).toISOString(), m.zone, box.id, at, at)] : []),
      ]);
      await logDelivery(env, m.account_id, { source: 'campaign', sourceId: m.campaign_id, sourceName: c.name, stepIndex: m.step, recipient: m.to_email, subject: m.subject, status: 'sent', detail: r.ok ? '' : r.error, sentFrom: box.address });
      n++;
      continue;
    }
    await fare?.back(ref, `Not sent: ${r.error}`);
    if (ourServerFailed(r.error)) {
      /* Nobody else's turn either: the next minute would meet the same wall. */
      await env.DB.batch([giveUp('ready', ''), env.DB.prepare('UPDATE crm_client_mails SET tries = tries + 1, message_id = \'\' WHERE id = ?').bind(m.id)]);
      await boxProblem(env, box.id, r.error);
      break;
    }
    if (forNow(r.error) && m.tries + 1 < TRIES) {
      await giveUp('ready', r.error, `, tries = tries + 1, message_id = '', due_at = '${later(4 * 3600)}'`).run();
      continue;
    }
    const unwanted = refusedAsUnwanted(r.error), dead = !unwanted && /RCPT TO/.test(r.error) && !forNow(r.error);
    await giveUp('failed', r.error, dead ? ', bounced = 1' : '').run();
    await logDelivery(env, m.account_id, { source: 'campaign', sourceId: m.campaign_id, sourceName: c.name, stepIndex: m.step, recipient: m.to_email, subject: m.subject, status: 'failed', detail: r.error, sentFrom: box.address });
    if (dead) { await suppress(env, m.account_id, [m.to_email], 'bounced', r.error); await stopIfDead(env, m.campaign_id, m.account_id); }
    if (unwanted || dead) await wentBad(env, box.id);
  }
  return n;
}

/** The every-minute run: write for a few campaigns, then send. Never at the same moment for one campaign (`send_lease`). */
export async function runClientSending(env: Env, budgetMs = 45_000): Promise<{ wrote: number; sent: number }> {
  const until = Date.now() + budgetMs;
  const sent = await sendSome(env, until);
  const rows = (await env.DB.prepare(
    `SELECT id, account_id FROM crm_client_campaigns WHERE send_on = 1 AND held = 0 AND status = 'on' AND send_lease < ? ORDER BY send_lease, updated_at LIMIT 60`,
  ).bind(nowIso()).all<{ id: string; account_id: string }>()).results ?? [];
  /* Chosen by chance: with more than four at work, the same four must not be first every minute. */
  const some = rows.map(r => [Math.random(), r] as const).sort((a, b) => a[0] - b[0]).slice(0, AT_ONCE).map(x => x[1]);
  const wrote = (await Promise.all(some.map(r => writeSome(env, r.id, r.account_id).catch(() => 0)))).reduce((a, b) => a + b, 0);
  return { wrote, sent };
}

/* ── What comes back ── */

interface Found { id: string; account_id: string; project_id: string; campaign_id: string; prospect_id: string; to_email: string; to_name: string }
const FOUND = 'id, account_id, project_id, campaign_id, prospect_id, to_email, to_name';

/** Which email this answers: by its thread, then by who wrote, then by their company's domain. */
async function answers(env: Env, a: Arrived): Promise<Found | null> {
  for (const ref of a.refs.slice(0, 6)) {
    const m = await env.DB.prepare(`SELECT ${FOUND} FROM crm_client_mails WHERE message_id = ?`).bind(ref).first<Found>();
    if (m) return m;
    /* Or one of our answers to them (lib/clientReplies.ts): the same person, whoever writes now. */
    const a2 = await env.DB.prepare(`SELECT ${FOUND} FROM crm_client_mails WHERE prospect_id = (SELECT prospect_id FROM crm_client_answers WHERE message_id = ?) ORDER BY step LIMIT 1`).bind(ref).first<Found>();
    if (a2) return a2;
  }
  const by = (where: string, v: string) => env.DB.prepare(`SELECT ${FOUND} FROM crm_client_mails WHERE mailbox_id = ? AND status IN ('sent', 'unsure') AND sent_at > ? AND ${where} ORDER BY sent_at DESC LIMIT 1`).bind(a.box.id, later(-120 * DAY), v).first<Found>();
  const domain = a.from.split('@')[1] ?? '';
  return await by('to_email = ?', a.from) ?? (domain && !isFreeMail(domain) ? await by("substr(to_email, instr(to_email, '@') + 1) = ?", domain) : null);
}

export async function takeReply(env: Env, a: Arrived): Promise<void> {
  if (a.isBounce) {
    for (const email of a.bounced.slice(0, 5)) {
      /* An answer of ours to somebody who wrote to us. Their address worked, so it is not written off: the customer is shown that this one did not arrive. */
      const mine = await env.DB.prepare("UPDATE crm_client_answers SET status = 'failed', error = 'It came back: it did not arrive.', updated_at = ? WHERE id = (SELECT id FROM crm_client_answers WHERE mailbox_id = ? AND to_email = ? AND status IN ('sent', 'unsure') AND sent_at > ? ORDER BY sent_at DESC LIMIT 1) RETURNING prospect_id, body").bind(nowIso(), a.box.id, email, later(-5 * DAY)).first<{ prospect_id: string; body: string }>();
      if (mine) {
        await env.DB.prepare("UPDATE crm_client_talks SET open = 1, draft = CASE WHEN draft = '' THEN ? ELSE draft END, draft_kind = CASE WHEN draft_kind = '' THEN 'answer' ELSE draft_kind END, nudge_at = '', error = 'Your answer came back: it did not arrive.', updated_at = ? WHERE prospect_id = ?").bind(mine.body, nowIso(), mine.prospect_id).run();
        await wentBad(env, a.box.id);
        continue;
      }
      const m = await env.DB.prepare(`SELECT ${FOUND} FROM crm_client_mails WHERE mailbox_id = ? AND to_email = ? AND status IN ('sent', 'unsure') AND bounced = 0 ORDER BY sent_at DESC LIMIT 1`).bind(a.box.id, email).first<Found>();
      if (!m) continue;
      await env.DB.batch([env.DB.prepare("UPDATE crm_client_mails SET bounced = 1, error = 'It came back: that address does not take mail.' WHERE id = ?").bind(m.id), stopPerson(env, m.account_id, m.prospect_id, 'The email before came back')]);
      await suppress(env, m.account_id, [email], 'bounced');
      await wentBad(env, a.box.id);
      await stopIfDead(env, m.campaign_id, m.account_id);
    }
    return;
  }
  const m = await answers(env, a);
  const own = ownWords(a.text).slice(0, 8_000), kind = a.automatic ? 'auto' : asksToStop(own) ? 'stop' : 'reply';
  /* The same message twice: a server that did not hear our "received" hands it over again. */
  if (a.messageId && await env.DB.prepare('SELECT 1 FROM crm_client_replies WHERE mailbox_id = ? AND message_id = ?').bind(a.box.id, a.messageId).first()) return;
  const id = `cr-${crypto.randomUUID()}`, c = m && await env.DB.prepare('SELECT user_email FROM crm_client_campaigns WHERE id = ? AND account_id = ?').bind(m.campaign_id, m.account_id).first<{ user_email: string }>();
  const files = m && kind === 'reply' ? await keepFiles(env, m.account_id, m.project_id, id, a.files) : a.files.map(f => ({ name: f.name, mime: f.mime, size: f.bytes.byteLength, key: '' }));
  const add = env.DB.prepare('INSERT INTO crm_client_replies (id, account_id, project_id, campaign_id, prospect_id, mail_id, mailbox_id, kind, from_email, from_name, subject, body, message_id, at, files) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, m?.account_id ?? '', m?.project_id ?? '', m?.campaign_id ?? '', m?.prospect_id ?? '', m?.id ?? '', a.box.id, kind, a.from, a.fromName, a.subject, own, a.messageId, nowIso(), JSON.stringify(files));
  if (!m) { await add.run(); return; }
  /* The message and its place in the Inbox together. Sorting it, drafting an answer and telling the customer is the minute's run (lib/clientReplies.ts). */
  await env.DB.batch([add, ...openTalk(env, { prospect: m.prospect_id, account: m.account_id, project: m.project_id, campaign: m.campaign_id, tell: c?.user_email || await ownerOf(env, m.account_id), reply: id, kind })]);
  if (kind === 'auto') return;
  await stopPerson(env, m.account_id, m.prospect_id, kind === 'stop' ? 'They asked not to be emailed' : 'They answered').run();
  if (kind === 'stop') {
    await env.DB.batch([...new Set([a.from, m.to_email])].map(e => env.DB.prepare('INSERT OR IGNORE INTO crm_unsubscribes (account_id, email, campaign_id, at) VALUES (?,?,?,?)').bind(m.account_id, e, m.campaign_id, nowIso())));
  }
}
