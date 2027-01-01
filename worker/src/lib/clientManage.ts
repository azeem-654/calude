/**
 * Automatic management of the client finder's campaigns
 * (docs/CLIENT-FINDER-PLAN.md §7 step 6). The rules, and what it may never do,
 * are lib/clientManagePlan.ts; the limits themselves are kept at the moment of
 * sending (lib/clientSending.ts), so a wrong share can send less and never more.
 *
 * Two things are true whether or not the customer switched it on: the day's
 * limit for all campaigns together, and a campaign whose addresses are mostly
 * dead is paused (`stopIfDead`). The mailboxes are shared by every customer, and
 * one bad list would spoil them for all.
 */
import { emailFare } from './allowanceStore';
import { addLine, line } from './clientCampaign';
import { cleanBrief, type CampaignRow, type Work } from './clientCampaignPlan';
import { LEARN, NO_RESULT, RIPE_DAYS, deadWhy, moved, nothingWhy, resultWords, shares, styleB, suggest, STYLE_WORD, type Did, type ManageView, type Result, type Style } from './clientManagePlan';
import { parse } from './clientSetupPlan';
import { nowIso, type Env } from './db';
import { notify } from './office';
import { cleanSending } from './sendNetworkPlan';

const later = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const HOUR = 3_600, DAY = 86_400;

export interface ManageRow { project_id: string; account_id: string; auto: number; day_cap: number; style_b: number; said: string; log: string; due_at: string }
const NEW = (projectId: string, accountId: string): ManageRow => ({ project_id: projectId, account_id: accountId, auto: 0, day_cap: 0, style_b: 50, said: '{}', log: '[]', due_at: '' });
export const manageOf = async (env: Env, accountId: string, projectId: string): Promise<ManageRow> =>
  await env.DB.prepare('SELECT * FROM crm_client_manage WHERE project_id = ? AND account_id = ?').bind(projectId, accountId).first<ManageRow>() ?? NEW(projectId, accountId);

/** Something changed that the shares were worked out from. */
export const lookAgain = (env: Env, accountId: string, projectId: string) =>
  env.DB.prepare("UPDATE crm_client_manage SET due_at = '' WHERE project_id = ? AND account_id = ?").bind(projectId, accountId);
/** Added where it is stored, so that two at once both stay. */
const LOG = "json_insert(CASE WHEN json_array_length(log) >= 80 THEN json_remove(log, '$[0]') ELSE log END, '$[#]', json(?))";
const note = (env: Env, accountId: string, projectId: string, d: Omit<Did, 'at'>) =>
  env.DB.prepare(`UPDATE crm_client_manage SET log = ${LOG}, updated_at = ? WHERE project_id = ? AND account_id = ?`).bind(JSON.stringify({ at: nowIso(), ...d }), nowIso(), projectId, accountId);

/* ── Counting ── */

const GONE = "(m.status IN ('sent', 'unsure') OR m.bounced = 1)";
/** A person's answer that is worth something. One not sorted yet may be: it counts for the campaign, never against it. */
const USEFUL = "('hot', 'question', 'later', 'person', '')";
/** Each campaign's people since it was last judged, and the two ways to open. */
async function resultsOf(env: Env, accountId: string, projectId: string): Promise<{ by: Map<string, Result>; styles: { a: Style; b: Style } }> {
  const rows = (await env.DB.prepare(
    `SELECT m.campaign_id AS id, m.style, m.sent_at > c.judged_from OR (m.sent_at = '' AND m.updated_at > c.judged_from) AS fresh, COUNT(*) AS people, SUM(m.bounced = 0 AND m.sent_at < ?1) AS ripe, SUM(m.bounced) AS bounced,
        SUM(m.sent_at < ?1 AND COALESCE(t.sort, 'none') = 'hot') AS hot, SUM(m.sent_at < ?1 AND COALESCE(t.sort, 'none') IN ${USEFUL} AND t.sort <> 'hot') AS asked, SUM(COALESCE(t.sort, 'none') IN ${USEFUL}) AS good
      FROM crm_client_mails m LEFT JOIN crm_client_campaigns c ON c.id = m.campaign_id AND c.account_id = m.account_id LEFT JOIN crm_client_talks t ON t.prospect_id = m.prospect_id AND t.account_id = m.account_id
     WHERE m.account_id = ?2 AND m.project_id = ?3 AND m.step = 0 AND ${GONE} GROUP BY m.campaign_id, m.style, fresh`,
  ).bind(later(-RIPE_DAYS * DAY), accountId, projectId).all<Result & { id: string; style: string; fresh: number | null }>()).results ?? [];
  const by = new Map<string, Result>(), styles = { a: { people: 0, good: 0 }, b: { people: 0, good: 0 } };
  for (const r of rows) {
    if (r.style === 'a' || r.style === 'b') { styles[r.style].people += r.ripe ?? 0; styles[r.style].good += (r.hot ?? 0) + (r.asked ?? 0); }
    if (!r.fresh) continue;
    const o = by.get(r.id) ?? { ...NO_RESULT };
    for (const k of ['people', 'ripe', 'bounced', 'hot', 'asked', 'good'] as const) o[k] += r[k] ?? 0;
    by.set(r.id, o);
  }
  return { by, styles };
}
interface Work2 { /** Gone today, and the emails that are due today. */ due: number; /** People with a first email, gone or waiting. */ wrote: number; /** Approved, and no first email yet. */ left: number; waiting: number; today: number; held: number }
async function workOf(env: Env, accountId: string, projectId: string): Promise<Map<string, Work2>> {
  const day = nowIso().slice(0, 10), out = new Map<string, Work2>();
  const at = (id: string) => { const w = out.get(id) ?? { due: 0, wrote: 0, left: 0, waiting: 0, today: 0, held: 0 }; out.set(id, w); return w; };
  const [mails, people] = await Promise.all([
    env.DB.prepare(`SELECT campaign_id AS id, SUM(status IN ('sent', 'unsure') AND sent_at >= ?1) AS today, SUM(status IN ('read', 'ready', 'sending') OR (status = 'later' AND due_at < ?2)) AS due, SUM(step = 0 AND status <> 'stopped') AS wrote FROM crm_client_mails WHERE account_id = ?3 AND project_id = ?4 GROUP BY campaign_id`)
      .bind(day, `${day}T99`, accountId, projectId).all<{ id: string; today: number; due: number; wrote: number }>(),
    env.DB.prepare(`SELECT p.campaign_id AS id, SUM(p.stage = 'approved' AND p.email <> '' AND NOT EXISTS (SELECT 1 FROM crm_client_mails m WHERE m.prospect_id = p.id AND m.step = 0)) AS fresh, SUM(p.stage = 'waiting') AS waiting, COUNT(*) AS n
        FROM crm_project_prospects p WHERE p.account_id = ?1 AND p.project_id = ?2 AND p.campaign_id <> '' AND p.stage <> 'no' GROUP BY p.campaign_id`).bind(accountId, projectId).all<{ id: string; fresh: number; waiting: number; n: number }>(),
  ]);
  for (const m of mails.results ?? []) { const w = at(m.id); w.today = m.today ?? 0; w.due = w.today + (m.due ?? 0); w.wrote = m.wrote ?? 0; }
  for (const p of people.results ?? []) { const w = at(p.id); w.left = p.fresh ?? 0; w.waiting = p.waiting ?? 0; w.held = p.n; }
  return out;
}
const campaignsOf = async (env: Env, accountId: string, projectId: string) =>
  (await env.DB.prepare('SELECT * FROM crm_client_campaigns WHERE account_id = ? AND project_id = ? ORDER BY created_at, id LIMIT 60').bind(accountId, projectId).all<CampaignRow>()).results ?? [];
/** Approved people it may still write a first email to: "most people in all" ends it, and one that is done must not hold a share of the day. */
const leftOf = (w: Work2 | undefined, most: number) => (w ? Math.min(w.left, most ? Math.max(0, most - w.wrote) : w.left) : 0);
const needOf = (w: Work2 | undefined, most: number) => (w ? w.due + leftOf(w, most) : 0);
/** Emails all campaigns together may send in a day: the customer's number, or their campaigns' own limits added up. */
const totalOf = (m: ManageRow, on: CampaignRow[]) => m.day_cap || on.reduce((n, c) => n + cleanSending(parse(c.sending, {})).perDay, 0);

/* ── Pausing ── */

/** Never twice for one reason: the press that starts it again sets `judged_from`. */
async function pause(env: Env, c: Pick<CampaignRow, 'id' | 'account_id' | 'project_id' | 'user_email' | 'name'>, why: string, more: string): Promise<boolean> {
  const r = await env.DB.prepare("UPDATE crm_client_campaigns SET send_on = 0, held = 0, share = -1, weight = 1, paused_why = ?, send_why = '', updated_at = ? WHERE id = ? AND account_id = ? AND send_on = 1").bind(why, nowIso(), c.id, c.account_id).run();
  if (!r.meta.changes) return false;
  await env.DB.batch([addLine(env, c, line('us', `Paused sending. ${why}`)), env.DB.prepare('INSERT OR IGNORE INTO crm_client_manage (project_id, account_id, updated_at) VALUES (?,?,?)').bind(c.project_id, c.account_id, nowIso()),
    note(env, c.account_id, c.project_id, { kind: 'pause', campaignId: c.id, campaign: c.name, text: `Paused. ${why}` })]);
  await notify(env, c.user_email, `We paused a campaign: ${c.name}`, `${why} ${more} Nothing is lost, and it stays paused until you start it again.`, `/campaigns/${encodeURIComponent(c.id)}?tab=sending`, 'Look at it').catch(() => undefined);
  return true;
}
/** After every address that turned out dead. */
export async function stopIfDead(env: Env, campaignId: string, accountId: string): Promise<void> {
  const c = await env.DB.prepare('SELECT * FROM crm_client_campaigns WHERE id = ? AND account_id = ? AND send_on = 1').bind(campaignId, accountId).first<CampaignRow>();
  if (!c) return;
  const r = await env.DB.prepare(`SELECT COUNT(*) AS people, COALESCE(SUM(bounced), 0) AS bounced FROM crm_client_mails m WHERE account_id = ? AND campaign_id = ? AND step = 0 AND ${GONE} AND (sent_at > ? OR (sent_at = '' AND updated_at > ?))`).bind(accountId, campaignId, c.judged_from, c.judged_from).first<{ people: number; bounced: number }>();
  const why = r ? deadWhy(r) : '';
  if (why) await pause(env, c, why, c.kind === 'import' ? 'Your list may be old. Take the dead addresses out before you go on.' : 'Look through the people who are left before you go on.');
}

/* ── The hourly look ── */

export async function manageOne(env: Env, m: ManageRow): Promise<void> {
  const [all, work, { by, styles }] = await Promise.all([campaignsOf(env, m.account_id, m.project_id), workOf(env, m.account_id, m.project_id), resultsOf(env, m.account_id, m.project_id)]);
  const on: CampaignRow[] = [];
  for (const c of all) {
    if (!c.send_on || c.held || c.status !== 'on') continue;
    const why = nothingWhy(by.get(c.id) ?? NO_RESULT);
    if (why && await pause(env, c, why, 'Change who it is for or what it offers before you go on.')) continue;
    on.push(c);
  }
  const said = parse<Record<string, number>>(m.said, {}), total = totalOf(m, on);
  const rows = on.map(c => { const s = cleanSending(parse(c.sending, {})); return { id: c.id, cap: s.perDay, need: needOf(work.get(c.id), s.most), result: by.get(c.id) ?? NO_RESULT }; });
  const got = shares(total, rows), even = rows.filter(r => r.need > 0).length, batch: D1PreparedStatement[] = [];
  const logged = parse<Did[]>(m.log, []).filter(d => d.kind === 'share').at(-1)?.at ?? '';
  /* Told once a day at most. It is worked out every hour, and a list of twenty-four small changes says nothing. */
  const tell = logged < later(-20 * HOUR), learnt = rows.reduce((n, r) => n + r.result.ripe, 0) >= LEARN;
  for (const c of on) {
    const s = got.get(c.id)!, r = rows.find(x => x.id === c.id)!;
    if (c.share !== s.share || c.weight !== s.weight) batch.push(env.DB.prepare('UPDATE crm_client_campaigns SET share = ?, weight = ? WHERE id = ? AND account_id = ?').bind(s.share, s.weight, c.id, c.account_id));
    if (s.share < 0) continue;
    const before = said[c.id] ?? Math.min(r.cap, Math.max(1, Math.round(total / even)));
    if (!learnt) said[c.id] = s.share;
    else if (tell && moved(before, s.share)) {
      said[c.id] = s.share;
      batch.push(note(env, m.account_id, m.project_id, { kind: 'share', campaignId: c.id, campaign: c.name, text: `${s.share > before ? 'More' : 'Fewer'} emails: ${s.share} a day now, ${before} before. ${resultWords(r.result).replace(/^./, x => x.toUpperCase())}.` }));
    }
  }
  for (const c of all) if (!on.includes(c) && c.share >= 0) batch.push(env.DB.prepare('UPDATE crm_client_campaigns SET share = -1, weight = 1 WHERE id = ? AND account_id = ?').bind(c.id, c.account_id));
  const b = styleB(styles.a, styles.b);
  if (b !== m.style_b) batch.push(note(env, m.account_id, m.project_id, { kind: 'style', text: b === 50 ? 'The two ways to open an email do about equally well again, so each opens half of them.'
    : `Emails that open with ${STYLE_WORD[b > 50 ? 'b' : 'a']} get more useful answers: ${b > 50 ? `${styles.b.good} of ${styles.b.people} against ${styles.a.good} of ${styles.a.people}` : `${styles.a.good} of ${styles.a.people} against ${styles.b.good} of ${styles.b.people}`}. Four of five new ones open that way now.` }));
  batch.push(env.DB.prepare('UPDATE crm_client_manage SET style_b = ?, said = ?, due_at = ?, updated_at = ? WHERE project_id = ? AND account_id = ? AND auto = 1').bind(b, JSON.stringify(said), later(HOUR), nowIso(), m.project_id, m.account_id));
  await env.DB.batch(batch);
}
/** From the every-minute run: whose hour has passed. */
export async function runClientManage(env: Env): Promise<number> {
  const rows = (await env.DB.prepare('SELECT * FROM crm_client_manage WHERE auto = 1 AND due_at < ? ORDER BY due_at LIMIT 10').bind(nowIso()).all<ManageRow>()).results ?? [];
  let n = 0;
  for (const m of rows) {
    /* Claimed first: an hour that takes longer than a minute must not be worked twice. */
    const mine = await env.DB.prepare('UPDATE crm_client_manage SET due_at = ? WHERE project_id = ? AND due_at = ? AND auto = 1').bind(later(600), m.project_id, m.due_at).run();
    if (!mine.meta.changes) continue;
    try { await manageOne(env, m); n++; } catch (e) { console.error('client manage', e); }
  }
  return n;
}

/* ── The customer's presses ── */

export async function setManage(env: Env, accountId: string, projectId: string, next: { auto: boolean; dayCap: number }): Promise<void> {
  const was = await manageOf(env, accountId, projectId), now = nowIso();
  const text = next.auto !== !!was.auto ? next.auto ? `You switched it on, with ${next.dayCap} emails a day at most.` : `You switched it off. Every campaign goes by its own limit again${next.dayCap ? `, and all together send ${next.dayCap} a day at most` : ''}.`
    : next.dayCap !== was.day_cap ? next.dayCap ? `You set ${next.dayCap} emails a day at most, all campaigns together.` : 'You took the limit for all campaigns together away.' : '';
  await env.DB.batch([
    env.DB.prepare("INSERT INTO crm_client_manage (project_id, account_id, auto, day_cap, due_at, updated_at) VALUES (?1,?2,?3,?4,'',?5) ON CONFLICT (project_id) DO UPDATE SET auto = ?3, day_cap = ?4, due_at = '', updated_at = ?5 WHERE account_id = ?2").bind(projectId, accountId, next.auto ? 1 : 0, next.dayCap, now),
    ...(text ? [note(env, accountId, projectId, { kind: 'you', text })] : []),
    /* Off: nothing it worked out holds any longer. */
    ...(next.auto ? [] : [env.DB.prepare('UPDATE crm_client_campaigns SET share = -1, weight = 1 WHERE account_id = ? AND project_id = ?').bind(accountId, projectId), env.DB.prepare("UPDATE crm_client_manage SET said = '{}', style_b = 50 WHERE project_id = ? AND account_id = ?").bind(projectId, accountId)]),
  ]);
  if (next.auto) await manageOne(env, await manageOf(env, accountId, projectId));
}
/** Everything that is sending, paused in one press, and only that started again by the other. */
export async function holdAll(env: Env, accountId: string, projectId: string, on: boolean): Promise<number> {
  const r = await env.DB.prepare(`UPDATE crm_client_campaigns SET held = ?, updated_at = ? WHERE account_id = ? AND project_id = ? AND send_on = 1 AND held = ?`).bind(on ? 1 : 0, nowIso(), accountId, projectId, on ? 0 : 1).run();
  if (r.meta.changes) await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO crm_client_manage (project_id, account_id, updated_at) VALUES (?,?,?)').bind(projectId, accountId, nowIso()), note(env, accountId, projectId, { kind: 'you', text: on ? 'You paused all sending.' : 'You let all campaigns go on sending.' }), lookAgain(env, accountId, projectId)]);
  return r.meta.changes;
}

export async function manageView(env: Env, accountId: string, projectId: string): Promise<ManageView> {
  const [m, all, work, { by, styles }, fare] = await Promise.all([manageOf(env, accountId, projectId), campaignsOf(env, accountId, projectId), workOf(env, accountId, projectId), resultsOf(env, accountId, projectId), emailFare(env, accountId)]);
  let spent: ManageView['spent'] = null;
  if (fare) {
    /* The credit book's own rows, what was given back taken off: a price that changed since does not change what was paid. */
    const r = await env.DB.prepare(`SELECT m.campaign_id AS id, -SUM(l.delta) AS n FROM crm_client_mails m JOIN crm_credit_ledger l ON l.kind IN ('spend', 'back') AND l.ref >= 'email:' || m.account_id || ':' || m.id || ':' AND l.ref < 'email:' || m.account_id || ':' || m.id || ';'
      WHERE m.account_id = ? AND m.project_id = ? GROUP BY m.campaign_id`).bind(accountId, projectId).all<{ id: string; n: number }>();
    spent = Object.fromEntries((r.results ?? []).map(x => [x.id, x.n]));
  }
  const isOn = (c: CampaignRow) => !!c.send_on && !c.held && c.status === 'on';
  return {
    auto: !!m.auto, dayCap: m.day_cap, today: [...work.values()].reduce((n, w) => n + w.today, 0), log: parse<Did[]>(m.log, []).slice(-60).reverse(), styles: { ...styles, share: m.style_b }, spent,
    learnt: all.filter(isOn).reduce((n, c) => n + (by.get(c.id)?.ripe ?? 0), 0) >= LEARN,
    suggestions: suggest(m.day_cap, all.map(c => {
      const w = work.get(c.id), s = cleanSending(parse(c.sending, {})), k = parse<Work>(c.work, {}), b = cleanBrief(parse(c.brief, {}));
      return { id: c.id, name: c.name, on: isOn(c), find: c.kind === 'find', canFind: !c.job && !c.failed && !k.tired && !(k.look?.dry && !k.look.pool.length) && b.places.length > 0 && b.trades.length > 0 && (w?.held ?? 0) < 950,
        cap: s.perDay, need: needOf(w, s.most), left: leftOf(w, s.most), waiting: w?.waiting ?? 0, result: by.get(c.id) ?? NO_RESULT };
    })),
  };
}
