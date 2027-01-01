/**
 * Campaigns in the client finder (`/api/client-campaign.php`,
 * lib/clientCampaign.ts). Every action names its account and is checked against
 * it; a campaign's id is looked up together with the account, never alone.
 *
 *   list      the campaigns of a business workspace, with how many people each has
 *   create    a name and a place → a campaign that fills itself in
 *   import    a piece of the customer's own list → a campaign, or more of one
 *   get step  one, and its next piece of work
 *   save      boxes on its page          chat      a sentence about it
 *   answer    yes or no to a change that turns people away
 *   undo      a change, the other way round
 *   same      a change, in the other campaigns too
 *   people    a page of them             more      look for another fifty
 *   approve   the customer's yes         unapprove remove restore
 *   write     the example email, again   stop start retry delete
 *
 * Only `approve` makes anybody approved, and it says which people were on the
 * screen: somebody found a second ago is not approved by a press about others.
 */
import { body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import { rateLimit } from '../lib/rateLimit';
import { suppressedSet } from '../lib/suppression';
import { parse } from '../lib/clientSetupPlan';
import { cleanWho } from '../lib/peoplePlan';
import { lookAgain } from '../lib/clientManage';
import { mailCounts } from '../lib/clientSending';
import { boxes, roadOf } from '../lib/sendNetwork';
import { campaignNow } from './clientSending';
import { Said as SaidError } from '../lib/clientSearch';
import { addLine, carryOn, changeCampaign, countOne, countsOf, insertCampaign, line, loadCampaign, sellerOf, stepCampaign, understandChat } from '../lib/clientCampaign';
import {
  IMPORT_MOST, MOST, NO_COUNTS, ROUND, campaignView, changesTo, cleanBrief, cleanRows, effect, real, undo,
  type CampaignRow, type Op, type Said, type Work,
} from '../lib/clientCampaignPlan';

interface Req {
  token?: string; accountId?: string; action?: string; id?: string; projectId?: string; name?: string; place?: string;
  brief?: Record<string, unknown>; text?: string; entry?: string; yes?: boolean; confirm?: boolean;
  stage?: string; offset?: number; ids?: unknown; all?: boolean; before?: string; expect?: number; why?: string; ref?: string; note?: string; rows?: unknown;
}
const s = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);
const PAGE = 50;
const STAGES = ['waiting', 'approved', 'no', 'checking'];

export async function handleClientCampaign(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this action needs a current session.', 401, { code: 'unauthorised' });
  const accountId = s(d.accountId, 80);
  if (!accountId) return fail('A valid workspace is required.');
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code });

  const act = s(d.action, 20);
  const now = nowIso();
  const tooMany = async (what: string, max: number, words: string) => {
    const v = await rateLimit(env, { what, who: accountId, max, windowSeconds: 86_400 });
    return v.allowed ? null : fail(words, 429, { code: 'rate_limited' });
  };
  const logOf = (r: CampaignRow) => parse<Said[]>(r.log, []).slice(-60);
  const one = async (id: string, extra: Record<string, unknown> = {}) => {
    const r = await loadCampaign(env, id, accountId);
    if (!r) return fail('That campaign was removed.', 404, { code: 'gone' });
    return json({ success: true, ...await campaignNow(env, r), log: logOf(r), ...extra });
  };

  if (act === 'list' || act === 'create' || (act === 'import' && !d.id)) {
    const projectId = s(d.projectId, 80);
    const seller = projectId ? await sellerOf(env, accountId, projectId) : null;
    if (!seller) return fail('That business workspace is not one of yours.', 403);
    const rows = (await env.DB.prepare('SELECT * FROM crm_client_campaigns WHERE account_id = ? AND project_id = ? ORDER BY created_at DESC, id LIMIT 60').bind(accountId, projectId).all<CampaignRow>()).results ?? [];
    if (act === 'list') {
      const [counts, mails, all] = await Promise.all([countsOf(env, accountId, projectId), mailCounts(env, accountId, { project: projectId }), boxes(env)]);
      return json({ success: true, road: roadOf(all), campaigns: rows.map(r => campaignView(r, counts.get(r.id) ?? NO_COUNTS, mails.get(r.id))) });
    }
    const name = s(d.name, 80);
    if (name.length < 3) return fail(act === 'create' ? 'Say who it is for, like "Hotels in Dallas".' : 'Give the list a name.', 200, { field: 'campaign.name' });
    if (rows.some(r => r.name.toLowerCase() === name.toLowerCase())) return fail('You have a campaign with that name already.', 200, { field: 'campaign.name' });
    if (rows.length >= 40) return fail('Forty campaigns is the most for one business. Delete one first.', 200, { field: 'campaign.name' });
    const slow = await tooMany('campaign-new', 30, 'That is a lot of new campaigns for one day. Try again tomorrow.');
    if (slow) return slow;
    /* Whoever must never be written to is the same in every campaign. */
    const never = [...new Set(rows.flatMap(r => cleanBrief(parse(r.brief, {})).never))].slice(0, 60);
    const id = `cc-${crypto.randomUUID()}`;
    if (act === 'create') {
      await insertCampaign(env, { id, accountId, projectId, email: user.email, name, kind: 'find', brief: { never }, work: { placeTyped: s(d.place, 120) || undefined }, job: 'draft', watched: true }).run();
      return one(id);
    }
    await insertCampaign(env, { id, accountId, projectId, email: user.email, name, kind: 'import', brief: { never, offer: seller.services.split(', ')[0] ?? '' }, job: '', watched: true }).run();
    d.id = id;
  }

  /* Everything below is about one campaign of this account. */
  const id = s(d.id, 80);
  const row = id ? await loadCampaign(env, id, accountId) : null;
  if (!row) return fail('That campaign is not in this account. It may have been deleted.', 404, { code: 'gone' });

  if (act === 'import') {
    if (row.kind !== 'import') return fail('People can only be added to a campaign made from your own list.');
    const { rows, bad, twice } = cleanRows(d.rows);
    const have = (await env.DB.prepare('SELECT COUNT(*) AS n FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ?').bind(accountId, id).first<{ n: number }>())?.n ?? 0;
    const room = rows.slice(0, Math.max(0, IMPORT_MOST - have));
    /* Somebody already found or brought is in one campaign, and stays in that one. */
    const known = new Set<string>();
    for (let i = 0; i < room.length; i += 90) {
      const some = room.slice(i, i + 90);
      const r = await env.DB.prepare(`SELECT email FROM crm_project_prospects WHERE account_id = ? AND project_id = ? AND email IN (${some.map(() => '?').join(',')})`).bind(accountId, row.project_id, ...some.map(x => x.email)).all<{ email: string }>();
      for (const x of r.results ?? []) known.add(x.email);
    }
    const fresh = room.filter(x => !known.has(x.email));
    if (fresh.length) {
      await env.DB.batch([
        ...fresh.map(x => env.DB.prepare(
          `INSERT OR IGNORE INTO crm_project_prospects (id, account_id, project_id, campaign_id, stage, ref, name, email, phone, website, category, person_name, person_role, source, status, found_at, note)
           VALUES (?,?,?,?, 'checking', ?,?,?,?,?, '', ?,?, 'manual', 'candidate', ?, '{}')`,
        ).bind(`pp-${crypto.randomUUID()}`, accountId, row.project_id, id, `csv:${x.email}`, x.company, x.email, x.phone, x.website, x.person, x.role, now)),
        env.DB.prepare("UPDATE crm_client_campaigns SET job = CASE WHEN status = 'on' THEN 'mail' ELSE '' END, run = run + 1, tries = 0, failed = '', lease_until = '', told_at = '', seen_at = ?, updated_at = ? WHERE id = ? AND account_id = ?").bind(now, now, id, accountId),
      ]);
    }
    return one(id, { added: fresh.length, bad, same: twice + known.size, over: rows.length - room.length });
  }

  const seen = () => env.DB.prepare('UPDATE crm_client_campaigns SET seen_at = ? WHERE id = ? AND account_id = ?').bind(now, id, accountId).run();
  if (act === 'get') { await seen(); return one(id); }
  if (act === 'step') {
    await seen();
    /* Kept going when the page is closed in the middle of it. */
    const work = stepCampaign(env, id, accountId);
    ctx.waitUntil(work.catch(() => undefined));
    await work;
    return one(id);
  }

  if (act === 'people') {
    const stage = STAGES.includes(String(d.stage)) ? String(d.stage) : 'waiting';
    const offset = Math.max(0, Math.min(20_000, Math.round(Number(d.offset) || 0)));
    const at = [accountId, id, stage] as const;
    const [people, kinds, sum] = await Promise.all([
      env.DB.prepare(`SELECT id, ref, name, email, phone, website, address, category, person_name AS person, person_role AS role, email_status AS emailStatus, query, found_at AS foundAt, note FROM crm_project_prospects
        WHERE account_id = ? AND campaign_id = ? AND stage = ? ORDER BY COALESCE(json_extract(NULLIF(note, ''), '$.why'), '') = '', found_at, id LIMIT ${PAGE} OFFSET ?`).bind(...at, offset).all<Record<string, string>>(),
      env.DB.prepare('SELECT category AS kind, COUNT(*) AS n FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage = ? GROUP BY category ORDER BY n DESC LIMIT 6').bind(...at).all<{ kind: string; n: number }>(),
      env.DB.prepare("SELECT COUNT(*) AS n, MAX(found_at) AS last, SUM(website = '') AS nosite, SUM(COALESCE(json_extract(NULLIF(note, ''), '$.who.own'), 0)) AS own FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage = ?").bind(...at).first<{ n: number; last: string | null; nosite: number | null; own: number | null }>(),
    ]);
    return json({
      success: true, stage, offset, total: sum?.n ?? 0, last: sum?.last ?? '', noSite: sum?.nosite ?? 0, own: sum?.own ?? 0, kinds: (kinds.results ?? []).filter(k => k.kind),
      people: (people.results ?? []).map(({ note, query, ...p }) => { const n = parse<{ about?: string; why?: string; no?: string; who?: unknown }>(note, {}); return { ...p, who: cleanWho(n.who), place: query.split('|')[1] ?? '', why: n.why ?? '', about: n.about ?? '', no: n.no ?? '' }; }),
    });
  }

  if (act === 'approve') {
    if (row.status === 'stopped') return fail('This campaign is stopped. Start it again before approving anybody.');
    const no = await suppressedSet(env, accountId);
    let who: { id: string; email: string }[];
    if (d.all) {
      const before = s(d.before, 40);
      who = (await env.DB.prepare("SELECT id, email FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage = 'waiting' AND found_at <= ?").bind(accountId, id, before).all<{ id: string; email: string }>()).results ?? [];
      /* Another window, or a changed rule: what is approved is what was read. */
      if (who.length !== Number(d.expect)) return fail('The list has changed since you opened it. Look at it again, then approve.', 200, { code: 'changed' });
    } else {
      const ids = (Array.isArray(d.ids) ? d.ids : []).map(x => s(x, 80)).slice(0, 80);
      if (!ids.length) return fail('Choose somebody first.');
      who = (await env.DB.prepare(`SELECT id, email FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage = 'waiting' AND id IN (${ids.map(() => '?').join(',')})`).bind(accountId, id, ...ids).all<{ id: string; email: string }>()).results ?? [];
    }
    /* Asked to be left alone since they were found. */
    const out = who.filter(w => no.has(w.email)), yes = who.filter(w => !no.has(w.email));
    const set = (stage: string, list: typeof who, note = '') => {
      const q: D1PreparedStatement[] = [];
      for (let i = 0; i < list.length; i += 80) {
        const some = list.slice(i, i + 80);
        q.push(env.DB.prepare(`UPDATE crm_project_prospects SET stage = ?, decided_at = ?, decided_by = ?${note ? ", status = 'removed', note = json_patch(CASE WHEN note = '' THEN '{}' ELSE note END, ?)" : ''} WHERE account_id = ? AND stage = 'waiting' AND id IN (${some.map(() => '?').join(',')})`)
          .bind(stage, now, user.email, ...(note ? [JSON.stringify({ no: note })] : []), accountId, ...some.map(x => x.id)));
      }
      return q;
    };
    const batch = [...set('approved', yes), ...set('no', out, 'They asked not to be emailed')];
    if (batch.length) await env.DB.batch(batch);
    return one(id, { approved: yes.length, left: out.length });
  }

  if (act === 'unapprove' || act === 'remove' || act === 'restore') {
    const ids = (Array.isArray(d.ids) ? d.ids : []).map(x => s(x, 80)).slice(0, 80);
    if (!ids.length) return fail('Choose somebody first.');
    const [from, to, status] = act === 'remove' ? ["'waiting', 'approved'", 'no', 'removed'] : act === 'restore' ? ["'no'", 'waiting', 'ready'] : ["'approved'", 'waiting', 'ready'];
    const why = act === 'remove' ? s(d.why, 200) : '';
    await env.DB.prepare(`UPDATE crm_project_prospects SET stage = ?, status = ?, decided_at = ?, decided_by = ?, note = json_set(CASE WHEN note = '' THEN '{}' ELSE note END, '$.no', ?) WHERE account_id = ? AND campaign_id = ? AND stage IN (${from}) AND id IN (${ids.map(() => '?').join(',')})`)
      .bind(to, status, now, user.email, why, accountId, id, ...ids).run();
    /* What was written for them and has not gone must not go. Approved again, it is written again. */
    if (act !== 'restore') await env.DB.prepare(`DELETE FROM crm_client_mails WHERE account_id = ? AND campaign_id = ? AND status IN ('later', 'read', 'ready', 'stopped') AND prospect_id IN (${ids.map(() => '?').join(',')})`).bind(accountId, id, ...ids).run();
    return one(id);
  }

  if (act === 'save') {
    if (d.name !== undefined) {
      const name = s(d.name, 80);
      if (name.length < 3) return fail('A campaign needs a name.', 200, { field: 'campaign.name' });
      await env.DB.prepare('UPDATE crm_client_campaigns SET name = ?, updated_at = ? WHERE id = ? AND account_id = ?').bind(name, now, id, accountId).run();
      if (!d.brief) return one(id);
    }
    const ops = changesTo(cleanBrief(parse(row.brief, {})), d.brief && typeof d.brief === 'object' ? d.brief : {});
    /* Words about the offer are typed again and again: only a change to who is looked for is worth a line. */
    const told = ops.some(o => !('to' in o) || o.field === 'size' || o.field === 'reach');
    const r = await changeCampaign(env, row, ops, { confirm: d.confirm === true, ...(told ? { log: line('you', 'Changed on the page.') } : {}) });
    return r.confirm ? one(id, { confirm: r.confirm }) : one(id);
  }

  const entryOf = (r: CampaignRow) => parse<Said[]>(r.log, []).find(l => l.id === s(d.entry, 20));
  /** One line of the log marked, where it is stored. */
  const mark = (entry: string, key: 'undone' | 'ask' | 'refused', value: unknown) => env.DB.prepare(
    `UPDATE crm_client_campaigns SET log = (SELECT json_group_array(json(CASE WHEN json_extract(value, '$.id') = ? THEN json_set(value, '$.${key}', json(?)) ELSE value END)) FROM json_each(log)) WHERE id = ? AND account_id = ?`,
  ).bind(entry, JSON.stringify(value), id, accountId).run();

  if (act === 'chat') {
    const text = s(d.text, 600);
    if (text.length < 2) return fail('Type what you want to change.', 200, { field: 'campaign.chat' });
    if (row.kind === 'import') return fail('This campaign writes to your own list, so there is no search to steer.', 200, { field: 'campaign.chat' });
    const slow = await tooMany('campaign-chat', 150, 'That is a lot of messages for one day. Change the boxes on the page instead, or carry on tomorrow.');
    if (slow) return slow;
    let got: Awaited<ReturnType<typeof understandChat>>;
    try { got = await understandChat(env, { ...row, tries: 0 }, text); } catch (e) {
      return fail(e instanceof SaidError ? e.message : 'The answer did not come. Try again.', 200, { field: 'campaign.chat' });
    }
    await addLine(env, row, line('you', text)).run();
    if (!got.ops.length) { await addLine(env, row, line('us', got.reply)).run(); return one(id); }
    const fresh = await loadCampaign(env, id, accountId);
    if (!fresh) return one(id);
    const r = await changeCampaign(env, fresh, got.ops, { log: line('us', got.reply) });
    /* It would turn away people already found: that is asked, not done. */
    if (r.confirm) await addLine(env, row, line('us', got.reply, { ops: r.ops, ask: r.confirm })).run();
    else if (!r.ops.length) await addLine(env, row, line('us', 'It is already set that way.')).run();
    return one(id);
  }

  if (act === 'answer') {
    const e = entryOf(row);
    if (!e?.ask || !e.ops) return fail('That question was answered already.', 200, { code: 'changed' });
    await mark(e.id, 'ask', null);
    if (!d.yes) { await mark(e.id, 'refused', true); return one(id); }
    const fresh = await loadCampaign(env, id, accountId);
    if (fresh) await changeCampaign(env, fresh, e.ops, { confirm: true });
    return one(id);
  }

  if (act === 'undo') {
    const e = entryOf(row);
    if (!e?.ops || e.ask || e.undone || e.refused) return fail('That change cannot be undone any more.', 200, { code: 'changed' });
    const r = await changeCampaign(env, row, undo(e.ops), { confirm: d.confirm === true, undo: true });
    if (r.confirm) return one(id, { confirm: r.confirm });
    await mark(e.id, 'undone', true);
    return one(id);
  }

  if (act === 'same') {
    const e = entryOf(row);
    if (!e?.ops || e.ask || e.undone || e.refused) return fail('That change is not in force any more.', 200, { code: 'changed' });
    /* What is offered belongs to one campaign. Who to leave out, and where, is what people mean by "the others too". */
    const ops = e.ops.filter((o: Op) => !('to' in o) || o.field === 'size').filter(o => o.field !== 'trades' && o.field !== 'examples');
    if (!ops.length) return fail('That change only makes sense in this campaign.');
    const others = (await env.DB.prepare("SELECT * FROM crm_client_campaigns WHERE account_id = ? AND project_id = ? AND id <> ? AND kind = 'find' LIMIT 40").bind(accountId, row.project_id, id).all<CampaignRow>()).results ?? [];
    let turned = 0, changed = 0;
    if (!d.confirm) for (const o of others) turned += await wouldTurnAway(env, o, ops);
    if (turned) return one(id, { confirm: turned });
    for (const o of others) if ((await changeCampaign(env, o, ops, { confirm: true, log: line('you', `The same change as in ${row.name}.`) })).ops.length) changed++;
    return one(id, { changed });
  }

  if (act === 'more') {
    if (row.kind === 'import') return fail('This campaign writes to your own list. Add people to the list instead.');
    const c = await countOne(env, accountId, id), have = c.waiting + c.approved + c.checking + c.finding;
    if (have >= MOST) return fail(`One campaign holds ${MOST.toLocaleString('en')} people at most. Start another for the next ones.`);
    const slow = await tooMany('campaign-more', 60, 'That is a lot of searching for one day. Carry on tomorrow.');
    if (slow) return slow;
    const work = parse<Work>(row.work, {});
    await carryOn(env, row, { want: Math.min(MOST, have + ROUND), work: { ...work, tired: false, round: { judged: 0, kept: 0 } } });
    return one(id);
  }

  if (act === 'write') {
    const slow = await tooMany('campaign-write', 80, 'That is a lot of examples for one day. Carry on tomorrow.');
    if (slow) return slow;
    const work = parse<Work>(row.work, {});
    const ref = s(d.ref, 200) || work.email?.ref || 'any';
    if (row.status === 'stopped') return fail('This campaign is stopped. Start it again first.');
    await carryOn(env, row, { work: { ...work, writeFor: ref, emailNote: s(d.note, 300) || undefined, emailFailed: undefined } });
    return one(id);
  }

  if (act === 'stop' || act === 'start') {
    const on = act === 'start';
    if ((row.status === 'on') !== on) await carryOn(env, row, { status: on ? 'on' : 'stopped', log: line('you', on ? 'Started it again. Starting approves nobody.' : 'Stopped the campaign.') });
    await lookAgain(env, accountId, row.project_id).run();
    return one(id);
  }
  if (act === 'retry') {
    if (row.failed) {
      await env.DB.prepare("UPDATE crm_client_campaigns SET failed = '', tries = 0, lease_until = '', seen_at = ? WHERE id = ? AND account_id = ?").bind(now, id, accountId).run();
    }
    return one(id);
  }
  if (act === 'delete') {
    await env.DB.batch([
      /* Somebody turned down stays turned down: the next campaign must not bring them back. */
      env.DB.prepare("DELETE FROM crm_client_mails WHERE account_id = ? AND campaign_id = ? AND status NOT IN ('sending', 'sent', 'unsure')").bind(accountId, id),
      /* Nor does one who was written to go: what was sent and answered stays on the Sent page, and they must not get another first email. */
      env.DB.prepare("DELETE FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage <> 'no' AND NOT EXISTS (SELECT 1 FROM crm_client_mails m WHERE m.prospect_id = crm_project_prospects.id)").bind(accountId, id),
      env.DB.prepare("UPDATE crm_project_prospects SET campaign_id = '', stage = '' WHERE account_id = ? AND campaign_id = ?").bind(accountId, id),
      env.DB.prepare('DELETE FROM crm_client_campaigns WHERE id = ? AND account_id = ?').bind(id, accountId),
    ]);
    return json({ success: true });
  }

  return fail('Unknown action.');
}

/** How many a change would turn away in another campaign, without changing it. */
async function wouldTurnAway(env: Env, row: CampaignRow, ops: Op[]): Promise<number> {
  const before = cleanBrief(parse(row.brief, {}));
  const mine = real(before, ops);
  if (!mine.length) return 0;
  const fx = effect(before, mine);
  const rows = (await env.DB.prepare("SELECT query, stage, COALESCE(json_extract(NULLIF(note, ''), '$.who.own'), 0) AS own FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage IN ('waiting', 'checking', 'finding')").bind(row.account_id, row.id).all<{ query: string; stage: string; own: number }>()).results ?? [];
  return rows.filter(p => fx.drops(p.query) || (fx.named && p.stage === 'waiting' && !p.own)).length;
}
