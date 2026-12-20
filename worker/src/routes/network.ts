/**
 * /api/network.php — the Protron sun dashboard's data, in one call.
 *
 *   get   every business workspace (crm_projects) of the account, the
 *         services each uses and the work in them, and per-service totals
 *         (src/components/ProtronSun/types.ts `Network`).
 *
 * v1 reads what is attributable today:
 *   - AI Autopilot: each project's recent actions (crm_autopilot_actions,
 *     per project_id) — done is on track, awaiting is to watch, failed needs
 *     work; the last hour's count drives the string's flow.
 *   - Email and SMS: sends and failures over 7 days (crm_delivery_log). These
 *     are per account, not per project, so they feed the service totals only.
 *
 * Every other service returns volume null and no items until its counter is
 * wired (COUNTERS below; README lists the table for each). The dashboard
 * leaves out what is null — it never shows a made-up number.
 *
 * Signed in only; the account is checked with canAccess. Counts and names
 * only: no contact data, no message bodies.
 */
import { body, fail, ok } from '../lib/http';
import { canAccess, userFromToken, type Env } from '../lib/db';

interface Body { token?: string; accountId?: string; action?: string }

type Status = 'good' | 'watch' | 'bad';
interface Item { id: string; name: string; metric: string; status: Status; updatedAt?: string; path?: string }
interface Group { service: string; items: Item[] }
interface Ws { id: string; name: string; kind: string; health: number | null; groups: Group[]; pulse: number }
interface Stat { id: string; good: number; watch: number; bad: number; volume: number | null; volumeLabel?: string }

const HOUR = 3600_000, DAY = 24 * HOUR;
/** Same order and ids as src/components/ProtronSun/services.ts. */
const SERVICE_IDS = ['autopilot', 'prospecting', 'contacts', 'deals', 'quotes', 'jobs', 'email', 'sms', 'whatsapp', 'funnels', 'websites', 'seo', 'video', 'shorts', 'graphics', 'social', 'reviews', 'inbox', 'support', 'calls', 'booking', 'calendar', 'shop', 'marketplaces'];

const STATUS_OF: Record<string, Status | undefined> = { done: 'good', awaiting: 'watch', pending: 'watch', failed: 'bad' };
const WORD: Record<Status, string> = { good: 'Done', watch: 'Waiting for you', bad: 'Failed' };

/**
 * Account-level counters per service for the last 7 days: [volume, label, failed].
 * `failed` is kept for the re-optimisation engine; the map's status bar counts work items only.
 * Add one per service as its table is confirmed; leave it out to show nothing.
 */
const COUNTERS: Record<string, (env: Env, accountId: string, since: string) => Promise<[number, string, number] | null>> = {
  email: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS s, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS f FROM crm_delivery_log WHERE account_id = ? AND channel = 'email' AND created_at > ?`).bind(a, since).first<{ s: number | null; f: number | null }>();
    return r ? [Number(r.s) || 0, 'emails sent', Number(r.f) || 0] : null;
  },
  sms: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS s, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS f FROM crm_delivery_log WHERE account_id = ? AND channel = 'sms' AND created_at > ?`).bind(a, since).first<{ s: number | null; f: number | null }>();
    return r ? [Number(r.s) || 0, 'texts sent', Number(r.f) || 0] : null;
  },
  autopilot: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS d, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS f FROM crm_autopilot_actions WHERE account_id = ? AND created_at > ? AND kind NOT IN ('observe','error')`).bind(a, since).first<{ d: number | null; f: number | null }>();
    return r ? [Number(r.d) || 0, 'actions taken', Number(r.f) || 0] : null;
  },
};

export async function handleNetwork(req: Request, env: Env): Promise<Response> {
  const d = await body<Body>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this needs a current session.', 401, { code: 'unauthorised' });
  const accountId = String(d.accountId ?? '').trim();
  if (!/^[A-Za-z0-9_.\-]{1,64}$/.test(accountId)) return fail('A valid workspace is required.');
  if (!(await canAccess(env.DB, user, accountId))) return fail('That workspace is not yours.', 403);
  if ((d.action ?? 'get') !== 'get') return fail('Unknown action.');

  const now = Date.now();
  const week = new Date(now - 7 * DAY).toISOString(), hour = new Date(now - HOUR).toISOString(), fortnight = new Date(now - 14 * DAY).toISOString();

  const projects = (await env.DB.prepare('SELECT id, name, objective FROM crm_projects WHERE account_id = ? ORDER BY created_at LIMIT 400')
    .bind(accountId).all<{ id: string; name: string; objective: string }>()).results ?? [];

  /* Recent autopilot work per project: the latest 12 of each, newest first. */
  const acts = (await env.DB.prepare(
    `SELECT id, project_id AS p, status, summary, created_at FROM (
       SELECT id, project_id, status, summary, created_at,
              ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at DESC) AS rn
         FROM crm_autopilot_actions
        WHERE account_id = ? AND created_at > ? AND kind NOT IN ('observe','error') AND project_id <> ''
     ) WHERE rn <= 12`,
  ).bind(accountId, fortnight).all<{ id: string; p: string; status: string; summary: string; created_at: string }>().catch(() => ({ results: [] }))).results ?? [];

  const pulses = (await env.DB.prepare('SELECT project_id AS p, COUNT(*) AS n FROM crm_autopilot_actions WHERE account_id = ? AND created_at > ? GROUP BY project_id')
    .bind(accountId, hour).all<{ p: string; n: number }>().catch(() => ({ results: [] }))).results ?? [];

  const workspaces: Ws[] = projects.map(p => {
    const items: Item[] = acts.filter(a => a.p === p.id).flatMap(a => {
      const st = STATUS_OF[a.status];
      return st ? [{ id: a.id, name: a.summary.slice(0, 80) || 'Autopilot step', metric: WORD[st], status: st, updatedAt: a.created_at, path: '/autopilot' }] : [];
    });
    const groups: Group[] = items.length ? [{ service: 'autopilot', items }] : [];
    const health = items.length ? Math.round((items.reduce((s, i) => s + (i.status === 'good' ? 1 : i.status === 'watch' ? 0.6 : 0.15), 0) / items.length) * 100) : null;
    return {
      id: p.id, name: p.name, kind: (p.objective || 'Business workspace').slice(0, 60),
      health, groups, pulse: Number(pulses.find(x => x.p === p.id)?.n) || 0,
    };
  });

  const services: Stat[] = await Promise.all(SERVICE_IDS.map(async id => {
    const items = workspaces.flatMap(w => w.groups.filter(g => g.service === id).flatMap(g => g.items));
    const c = COUNTERS[id] ? await COUNTERS[id](env, accountId, week).catch(() => null) : null;
    return {
      id,
      good: items.filter(i => i.status === 'good').length,
      watch: items.filter(i => i.status === 'watch').length,
      bad: items.filter(i => i.status === 'bad').length,
      volume: c ? c[0] : null,
      volumeLabel: c ? c[1] : undefined,
    };
  }));

  return ok({ network: { workspaces, services, updatedAt: new Date(now).toISOString() } });
}
