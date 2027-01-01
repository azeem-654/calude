/**
 * Setting up a business in the client finder (`/api/client-setup.php`,
 * lib/clientSetup.ts). Every action names its workspace and is checked against
 * it; a set-up's id is looked up together with the workspace, never alone.
 *
 *   list      the unfinished ones of this workspace
 *   start     a website, or a name, town and a few words → a new set-up
 *   get       one, as it stands
 *   step      do its next piece of work, and answer with where that left it
 *   save      answers and the card it is on, as they are given
 *   place     what a typed place means, and whether we can search it
 *   go        work out the groups, count one the customer added, look, or write
 *   retry     a job that stopped, once more
 *   finish    it is a business workspace now: each chosen group becomes a campaign
 *             (lib/clientCampaign.ts), with the people already found in it
 *   discard   throw an unfinished one away
 */
import { body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import { rateLimit } from '../lib/rateLimit';
import { urlProblem } from '../lib/readSite';
import { placeFor } from '../lib/placesIndex';
import { loadSetup, stepSetup } from '../lib/clientSetup';
import { insertCampaign } from '../lib/clientCampaign';
import { emailKey, cleanBrief, nextJob, NO_COUNTS, ROUND } from '../lib/clientCampaignPlan';
import { LIST_SIZE, business, cleanAnswers, groupsKey, lookAgain, lookKey, newLook, parse, setupView, type Answers, type Found, type Job, type SetupRow, type Source } from '../lib/clientSetupPlan';

interface Req {
  token?: string; accountId?: string; action?: string; id?: string;
  website?: string; name?: string; town?: string; words?: string;
  answers?: unknown; screen?: number; place?: string;
  what?: string; again?: boolean; group?: string; projectId?: string;
}
const s = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);

export async function handleClientSetup(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this action needs a current session.', 401, { code: 'unauthorised' });
  const accountId = s(d.accountId, 80);
  if (!accountId) return fail('A valid workspace is required.');
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code });

  const act = s(d.action, 20);
  const now = nowIso();
  /* Every one of these costs us searches or AI before anybody has paid. */
  const tooMany = async (what: string, who: string, max: number, windowSeconds: number, words: string) => {
    const v = await rateLimit(env, { what, who, max, windowSeconds });
    return v.allowed ? null : fail(words, 429, { code: 'rate_limited' });
  };

  if (act === 'list') {
    const rows = (await env.DB.prepare("SELECT * FROM crm_client_setups WHERE account_id = ? AND status = 'open' ORDER BY updated_at DESC LIMIT 10").bind(accountId).all<SetupRow>()).results ?? [];
    return json({ success: true, setups: rows.map(setupView).map(v => ({ id: v.id, title: v.title, screen: v.screen, updatedAt: v.updatedAt, working: !!v.job })) });
  }

  if (act === 'place') {
    const typed = s(d.place, 120);
    if (typed.replace(/[^\p{L}\p{N}]/gu, '').length < 2) return fail('Type a town, a state or a country.', 200, { field: 'setup.place' });
    const slow = await tooMany('setup-place', accountId, 200, 3600, 'That is a lot of places. Try again in an hour.');
    if (slow) return slow;
    const p = await placeFor(env, typed);
    if (p.code === 'ok') return json({ success: true, place: { name: p.name, cc: p.cc, wider: p.wider } });
    return fail(p.code === 'not_loaded' ? `We do not have the businesses of ${p.country} yet, so nobody could be found there.`
      : p.code === 'unreadable' ? 'Places cannot be looked up just now. Try again in a minute.'
        : `We could not find "${typed}". Try the town with its state or country, like "Dallas, Texas".`, 200, { field: 'setup.place' });
  }

  if (act === 'start') {
    const source: Source = {};
    if (d.website !== undefined) {
      const site = s(d.website, 400);
      const problem = urlProblem(site);
      if (problem) return fail(problem, 200, { field: 'setup.website' });
      source.website = site;
    } else {
      source.name = s(d.name, 120);
      source.town = s(d.town, 120);
      source.words = s(d.words, 2000);
      if (source.name.length < 2) return fail('Type the name of your business.', 200, { field: 'setup.name' });
      if (source.town.length < 2) return fail('Type the town or city your business is in.', 200, { field: 'setup.town' });
      if (source.words.length < 15) return fail('Say a little more about what you sell. One sentence is enough.', 200, { field: 'setup.words' });
    }
    const words = 'That is a lot of new set-ups for one day. Finish one of those you have, or try again tomorrow.';
    const slow = await tooMany('setup-start', accountId, 15, 86_400, words)
      ?? await tooMany('setup-start-ip', req.headers.get('CF-Connecting-IP') ?? 'none', 25, 86_400, words);
    if (slow) return slow;
    const id = `cs-${crypto.randomUUID()}`;
    await env.DB.prepare(
      "INSERT INTO crm_client_setups (id, account_id, user_email, source, job, seen_at, created_at, updated_at) VALUES (?,?,?,?, 'read', ?,?,?)",
    ).bind(id, accountId, user.email, JSON.stringify(source), now, now, now).run();
    return json({ success: true, setup: setupView((await loadSetup(env, id, accountId))!) });
  }

  /* Everything below is about one set-up of this workspace. */
  const id = s(d.id, 80);
  const row = id ? await loadSetup(env, id, accountId) : null;
  if (!row) return fail('That set-up is not in this account. It may have been finished or removed.', 404, { code: 'gone' });
  const answer = async () => {
    const r = await loadSetup(env, id, accountId);
    return r ? json({ success: true, setup: setupView(r) }) : fail('That set-up was removed.', 404, { code: 'gone' });
  };
  const seen = () => env.DB.prepare('UPDATE crm_client_setups SET seen_at = ? WHERE id = ? AND account_id = ?').bind(now, id, accountId).run();

  if (act === 'get') { await seen(); return answer(); }

  if (act === 'step') {
    await seen();
    /* Kept going when the page is closed in the middle of it. */
    const work = stepSetup(env, id, accountId);
    ctx.waitUntil(work.catch(() => undefined));
    await work;
    return answer();
  }

  if (act === 'discard') {
    if (row.status !== 'open') return fail('That business is already set up. Remove it from its own page.');
    await env.DB.prepare('DELETE FROM crm_client_setups WHERE id = ? AND account_id = ?').bind(id, accountId).run();
    return json({ success: true });
  }

  if (row.status !== 'open') return fail('That business is already set up.', 200, { code: 'done', projectId: row.project_id });

  /* Answers travel with every press, so a press can never run on older ones than the screen shows. */
  const patch = d.answers === undefined ? {} : cleanAnswers(d.answers);
  const answers: Answers = { ...parse<Answers>(row.answers, {}), ...patch };
  const found = parse<Found>(row.found, {});
  const screen = Math.max(2, Math.min(6, Math.round(Number(d.screen) || row.screen)));
  /* Column by column: json_patch merges into what is stored now, not into what was read above. */
  const keep = async () => {
    /* A map or list is replaced whole: json_patch would merge `fit`, and an undone mark would never go away. */
    const sets = Object.keys(patch);
    let q = 'answers';
    const args: unknown[] = [];
    for (const k of sets) { q = `json_set(${q}, ?, json(?))`; args.push(`$.${k}`, JSON.stringify(patch[k as keyof Answers])); }
    await env.DB.prepare(`UPDATE crm_client_setups SET answers = ${q}, screen = ?, seen_at = ?, updated_at = ? WHERE id = ? AND account_id = ?`)
      .bind(...args, screen, now, now, id, accountId).run();
  };

  if (act === 'save') { await keep(); return json({ success: true }); }

  if (act === 'retry') {
    if (!row.failed) return answer();
    await env.DB.prepare("UPDATE crm_client_setups SET failed = '', tries = 0, lease_until = '', seen_at = ? WHERE id = ? AND account_id = ?").bind(now, id, accountId).run();
    return answer();
  }

  if (act === 'go') {
    const b = business(answers, found);
    let job: Job = '';
    let next = found;
    if (d.what === 'groups') {
      if (b.name.length < 2) return fail('Type the name of your business.', 200, { field: 'setup.name' });
      if (b.what.length < 15) return fail('Say what you sell, in a sentence.', 200, { field: 'setup.what' });
      if (!b.places.length) return fail('Add at least one place where your customers are.', 200, { field: 'setup.place' });
      const key = groupsKey(answers, found);
      if (found.groupsFor !== key || !found.groups) {
        job = 'groups';
        delete answers.picked;
        next = { ...found, groups: undefined, groupsFor: key };
      }
    } else if (d.what === 'group') {
      const title = s(d.group, 60);
      if (title.length < 3) return fail('Type a kind of business, like "hotels" or "property managers".', 200, { field: 'setup.group' });
      if ((found.groups ?? []).length >= 12) return fail('Twelve groups is the most. Take one off first.', 200, { field: 'setup.group' });
      if ((found.groups ?? []).some(g => g.title.toLowerCase() === title.toLowerCase())) return fail('That group is already there.', 200, { field: 'setup.group' });
      job = 'count';
      next = { ...found, groups: [...(found.groups ?? []), { id: `own-${row.run + 1}`, title, who: 'You added this one.', why: '', fit: 0, trades: [title], count: null, own: true }] };
    } else if (d.what === 'recount') {
      /* A wider place for the same groups: count again, ask nobody anything. */
      if (!b.places.length) return fail('Add at least one place where your customers are.', 200, { field: 'setup.place' });
      job = 'count';
      next = { ...found, groupsFor: groupsKey(answers, found), groups: (found.groups ?? []).map(g => ({ ...g, count: null })) };
    } else if (d.what === 'look') {
      const picked = (found.groups ?? []).filter(g => answers.picked?.includes(g.id));
      if (!picked.length) return fail('Choose at least one group.', 200, { field: 'setup.groups' });
      if (!picked.some(g => g.count?.emails)) return fail('Nobody in those groups publishes an email address there. Choose another group, or look in a wider area.', 200, { field: 'setup.groups' });
      const key = lookKey(answers, found);
      if (d.again && found.look) {
        job = 'check';
        next = { ...found, look: lookAgain(found.look, answers.fit) };
        if (next.look!.list.length >= LIST_SIZE) job = '';
        /* The example was to one just turned down. */
        if (job && !next.look!.list.some(l => l.ref === found.email?.ref)) next.email = undefined;
      } else if (found.lookFor !== key || !found.look) {
        job = 'find';
        next = { ...found, look: newLook(), lookFor: key, email: undefined };
        delete answers.writeFor;
      }
    } else if (d.what === 'write') {
      if (!found.look?.list.length) return fail('There is nobody on the list to write to yet.');
      job = 'write';
    } else return fail('Unknown request.');

    if (job) {
      const slow = await tooMany('setup-go', accountId, 80, 86_400, 'That is a lot of changes for one day. Your answers are saved: carry on tomorrow.');
      if (slow) return slow;
    }
    await env.DB.prepare(
      `UPDATE crm_client_setups SET answers = ?, found = ?, screen = ?, seen_at = ?, updated_at = ?
         ${job ? ", job = ?, run = run + 1, tries = 0, failed = '', lease_until = ''" : ''} WHERE id = ? AND account_id = ?`,
    ).bind(JSON.stringify(answers), JSON.stringify(next), screen, now, now, ...(job ? [job] : []), id, accountId).run();
    return answer();
  }

  if (act === 'finish') {
    const projectId = s(d.projectId, 80);
    const pj = projectId ? await env.DB.prepare('SELECT id FROM crm_projects WHERE id = ? AND account_id = ?').bind(projectId, accountId).first() : null;
    if (!pj) return fail('That business workspace is not one of yours.', 403);
    /* The ones they saw. "Not a fit" is kept too, so the daily search never brings it back. */
    const seenOnes = found.look?.list ?? [];
    const b = business(answers, found);
    /* The ids come from the set-up's own, so a press that half worked and is pressed again makes nothing twice. */
    const campaignOf = (group: string) => `cc-${id.replace(/^cs-/, '')}-${group}`;
    const groups = (found.groups ?? []).filter(g => answers.picked?.includes(g.id));
    await env.DB.batch([
      ...groups.map(g => {
        const brief = cleanBrief({ offer: b.first, problem: g.why, places: b.places, trades: g.count?.trades ?? g.trades, must: g.own ? [] : [g.who], never: b.rivals, size: b.size });
        const mine = seenOnes.filter(p => p.group === g.id && answers.fit?.[p.ref] !== 'bad');
        const email = found.email && mine.some(p => p.ref === found.email!.ref) ? { ...found.email, key: emailKey(brief) } : undefined;
        const work = { count: g.count, ...(email ? { email } : {}) };
        return insertCampaign(env, { id: campaignOf(g.id), accountId, projectId, email: user.email, name: g.title, kind: 'find', brief, work, job: nextJob('find', brief, work, { ...NO_COUNTS, finding: mine.length }, ROUND), watched: false });
      }),
      ...seenOnes.map(p => {
        const no = answers.fit?.[p.ref] === 'bad';
        return env.DB.prepare(
          `INSERT OR IGNORE INTO crm_project_prospects (id, account_id, project_id, campaign_id, stage, ref, name, email, phone, website, address, category, email_status, query, source, status, found_at, note)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'free', ?,?,?)`,
        ).bind(`pp-${crypto.randomUUID()}`, accountId, projectId, groups.some(g => g.id === p.group) ? campaignOf(p.group) : '', no ? 'no' : 'finding', p.ref, p.name, p.email, p.phone.slice(0, 40), p.website.slice(0, 300), p.address.slice(0, 300), p.category.slice(0, 80),
          p.emailStatus, p.query.slice(0, 200), no ? 'removed' : 'ready', now, JSON.stringify({ about: p.about, why: p.why, at: p.email, ...(no && answers.why?.[p.ref] ? { no: answers.why[p.ref] } : {}) }));
      }),
      env.DB.prepare("UPDATE crm_client_setups SET status = 'done', project_id = ?, job = '', updated_at = ? WHERE id = ? AND account_id = ?").bind(projectId, now, id, accountId),
    ]);
    return json({ success: true, kept: seenOnes.filter(p => answers.fit?.[p.ref] !== 'bad').length });
  }

  return fail('Unknown action.');
}
