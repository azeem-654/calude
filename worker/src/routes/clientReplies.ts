/**
 * The Inbox of the client finder (`/api/client-replies.php`,
 * lib/clientReplies.ts). Every action names its account and is checked against
 * it; a conversation is looked up by its person together with that account.
 *
 *   list     conversations: waiting for an answer, interested, or all
 *   open     one, with everything said in it
 *   draft    write the answer again, with a wish
 *   send     the customer's press: this text goes, now
 *   hold     it does not go by itself
 *   sort     what kind of answer it is, when we had it wrong
 *   done     no answer is needed, or one is after all
 *   file     a file they sent
 *   rules    how answers are written and who sends them
 *   save     the same, changed
 *   facts    read the website for facts
 */
import { body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import { rateLimit } from '../lib/rateLimit';
import { Said } from '../lib/clientSearch';
import { sellerOf } from '../lib/clientCampaign';
import { addAnswer, draftAgain, linkFor, listTalks, loadTalk, noticeRead, readFacts, saveWays, sendAnswer, showTalk, waysOf, type FileKept } from '../lib/clientReplies';
import { FILE_BYTES, MOST_FILES, badFile, cleanFacts, cleanRules, gapIn, rulesRefused, sortOf, type Box, type RulesView } from '../lib/clientRepliesPlan';
import { parse } from '../lib/clientSetupPlan';
import type { MailAttachment } from '../lib/mime';

interface Req {
  token?: string; accountId?: string; action?: string; id?: string; projectId?: string; show?: string; offset?: number; note?: string; body?: string; last?: string; key?: string; files?: unknown;
  sort?: string; on?: boolean; reply?: string; index?: number; rules?: Record<string, unknown>; facts?: unknown;
}
const s = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);

export async function handleClientReplies(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this action needs a current session.', 401, { code: 'unauthorised' });
  const accountId = s(d.accountId, 80);
  if (!accountId) return fail('A valid workspace is required.');
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code });
  const act = s(d.action, 20), now = nowIso();

  /* ── A business workspace: its conversations, and how it answers ── */
  if (['list', 'rules', 'save', 'facts'].includes(act)) {
    const projectId = s(d.projectId, 80), me = projectId ? await sellerOf(env, accountId, projectId) : null;
    if (!me) return fail('That business workspace is not one of yours.', 403);
    if (act === 'list') {
      const show: Box = d.show === 'hot' || d.show === 'all' ? d.show : 'open';
      return json({ success: true, show, ...await listTalks(env, accountId, projectId, show, Math.max(0, Math.min(20_000, Math.round(Number(d.offset) || 0)))) });
    }
    const was = await waysOf(env, accountId, projectId);
    const view = async () => { const w = await waysOf(env, accountId, projectId); return json({ success: true, rules: w.rules, facts: w.facts, factsAt: w.factsAt, site: me.site, page: w.page } satisfies RulesView & { success: true }); };
    if (act === 'rules') return view();
    if (act === 'save') {
      const typed = d.rules && typeof d.rules === 'object' ? d.rules : null;
      if (typed) {
        const rules = cleanRules({ ...was.rules, ...typed }), link = linkFor(rules, was.page);
        /* Taking the booking link away switches automatic answers off, and the screen says so, rather than refusing the change. */
        if (rules.auto && !link && typed.auto !== true) rules.auto = false;
        const no = rulesRefused(typed, rules, link);
        if (no) return fail(no.text, 200, { field: no.field });
        await saveWays(env, accountId, projectId, { rules });
        if (!rules.auto) await env.DB.prepare("UPDATE crm_client_talks SET auto_at = '', updated_at = ? WHERE account_id = ? AND project_id = ? AND auto_at <> ''").bind(now, accountId, projectId).run();
      }
      if (Array.isArray(d.facts)) await saveWays(env, accountId, projectId, { facts: cleanFacts(d.facts, was.facts) });
      return view();
    }
    const rl = await rateLimit(env, { what: 'reply-facts', who: accountId, max: 20, windowSeconds: 3600 });
    if (!rl.allowed) return fail('Your website was read many times in the last hour. Try again later.');
    const work = readFacts(env, accountId, projectId, me, was);
    ctx.waitUntil(work.catch(() => undefined));
    try { await work; } catch (e) { if (!(e instanceof Said)) throw e; return fail(e.message); }
    return view();
  }

  /* ── One conversation of this account ── */
  const id = s(d.id, 80), t = id ? await loadTalk(env, id, accountId) : null;
  if (!t) return fail('That conversation is not in this account.', 404, { code: 'gone' });
  const mine = 'prospect_id = ? AND account_id = ?';
  const one = async (extra: Record<string, unknown> = {}) => { const talk = await showTalk(env, id, accountId); return talk ? json({ success: true, talk, ...extra }) : fail('That conversation is no longer here.', 404, { code: 'gone' }); };

  if (act === 'open') {
    await noticeRead(env, user.email, id);
    /* Seen is seen up to what is shown here, not what arrives while it is being read. */
    if (!t.seen_at) await env.DB.prepare(`UPDATE crm_client_talks SET seen_at = ? WHERE ${mine} AND last_id = ?`).bind(now, id, accountId, t.last_id).run();
    return one();
  }
  if (act === 'hold') { await env.DB.prepare(`UPDATE crm_client_talks SET auto_at = '', wait_why = '', updated_at = ? WHERE ${mine}`).bind(now, id, accountId).run(); return one(); }
  if (act === 'done') {
    await env.DB.prepare(`UPDATE crm_client_talks SET open = ?, auto_at = '', nudge_at = '', updated_at = ? WHERE ${mine} AND sort NOT IN ('stop', 'auto')`).bind(d.on === false ? 1 : 0, now, id, accountId).run();
    return one();
  }
  if (act === 'sort') {
    const sort = sortOf(d.sort);
    await env.DB.prepare(`UPDATE crm_client_talks SET sort = ?, why = '', auto_at = '', nudge_at = CASE WHEN ? = 'hot' THEN nudge_at ELSE '' END, open = CASE WHEN ? = 'no' THEN 0 ELSE open END, updated_at = ? WHERE ${mine} AND sort NOT IN ('stop', 'auto')`).bind(sort, sort, sort, now, id, accountId).run();
    return one();
  }
  if (act === 'file') {
    const r = await env.DB.prepare('SELECT files FROM crm_client_replies WHERE id = ? AND prospect_id = ? AND account_id = ?').bind(s(d.reply, 80), id, accountId).first<{ files: string }>();
    const f = parse<FileKept[]>(r?.files ?? '[]', [])[Math.round(Number(d.index) || 0)], o = f?.key ? await env.VIDEO?.get(f.key) : null;
    if (!o) return fail('That file is not kept here any more.');
    /* A stranger's file: handed over to be saved, never shown as a page. */
    return new Response(o.body, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  }

  if (t.sort === 'stop' || t.sort === 'auto') return fail(t.sort === 'stop' ? 'They asked to be left alone, so nothing more is sent to them.' : 'Only an automatic answer came back. There is nobody to answer yet.');
  if (act === 'draft') {
    const rl = await rateLimit(env, { what: 'reply-draft', who: accountId, max: 120, windowSeconds: 3600 });
    if (!rl.allowed) return fail('Many answers were written in the last hour. Try again later, or type this one yourself.');
    const work = draftAgain(env, t, s(d.note, 400));
    ctx.waitUntil(work.catch(() => undefined));
    try { await work; } catch (e) { if (!(e instanceof Said)) throw e; return fail(e.message); }
    return one();
  }
  if (act === 'send') {
    const text = String(d.body ?? '').replace(/\r/g, '').replace(/[^\P{Cc}\n]+/gu, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6_000);
    if (text.length < 2) return fail('Type an answer first.', 200, { field: 'reply.body' });
    const gap = gapIn(text);
    if (gap) return fail(`"${gap}" is a gap to fill in. Fill it in or take it out.`, 200, { field: 'reply.body' });
    const files = takeFiles(d.files);
    if (typeof files === 'string') return fail(files, 200, { field: 'reply.files' });
    if (s(d.last, 80) !== t.last_id) return fail('They wrote again while you had this open. Read it first.', 200, { code: 'changed' });
    const rl = await rateLimit(env, { what: 'reply-send', who: accountId, max: 200, windowSeconds: 86_400 });
    if (!rl.allowed) return fail('200 answers went out today, which is the limit for a day.');
    const last = await env.DB.prepare('SELECT * FROM crm_client_replies WHERE id = ? AND account_id = ?').bind(t.last_id, accountId).first<Parameters<typeof addAnswer>[2]>();
    if (!last) return fail('Their message is no longer here.');
    /* The key is made once for each answer typed, so a second press of the same one finds it here. */
    const key = s(d.key, 40).replace(/[^\w-]/g, ''), aid = `ca-${id}-${key || crypto.randomUUID()}`;
    if (!await addAnswer(env, t, last, { id: aid, kind: 'you', body: text, files: files.map(f => f.filename) })) {
      const old = await env.DB.prepare('SELECT status, error FROM crm_client_answers WHERE id = ? AND account_id = ?').bind(aid, accountId).first<{ status: string; error: string }>();
      if (old && (old.status === 'failed' || old.status === 'stopped')) return fail(`That answer did not go: ${old.error.replace(/\.$/, '')}. Press Send to try once more.`, 200, { code: 'failed' });
      return old ? one({ sent: old.status !== 'ready' }) : fail('An answer to this message is on its way already, or they just wrote again. Look again before you send another.', 200, { code: 'changed' });
    }
    const work = sendAnswer(env, aid, files);
    ctx.waitUntil(work.catch(() => undefined));
    const r = await work;
    if (!r.ok && !r.waits) return fail(`Your answer did not go: ${r.error}${/[.!?]$/.test(r.error) ? '' : '.'}`);
    return one({ sent: r.ok, told: r.error });
  }
  return fail('Unknown action.');
}

/** What the customer attached, or why not. Sent along and not kept. */
function takeFiles(raw: unknown): MailAttachment[] | string {
  const all = Array.isArray(raw) ? raw : [], out: MailAttachment[] = [];
  if (all.length > MOST_FILES) return `${MOST_FILES} files at most.`;
  let size = 0;
  for (const x of all) {
    const f = (x ?? {}) as Record<string, unknown>, filename = s(f.name, 120) || 'file', base64 = String(f.base64 ?? '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
    if (badFile(filename)) return `"${filename}" is a kind of file that mail servers refuse, and the whole email with it.`;
    if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return `"${filename}" could not be read.`;
    size += Math.floor(base64.length * 3 / 4);
    if (size > FILE_BYTES) return 'The files are more than 5 MB together. Send a link instead.';
    out.push({ filename, mime: /^[\w.+-]+\/[\w.+-]+$/.test(String(f.mime)) ? String(f.mime) : 'application/octet-stream', base64 });
  }
  return out;
}
