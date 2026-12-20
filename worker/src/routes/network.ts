/**
 * /api/network.php — the Protron sun dashboard's data, in one call.
 *
 *   get   every business workspace (crm_projects) of the account, the
 *         services each uses and the work in them, and per-service totals
 *         (src/components/ProtronSun/types.ts `Network`).
 *
 * What is attributable to a business workspace today, and how:
 *   - AI Autopilot: each project's recent actions (crm_autopilot_actions,
 *     per project_id) — done is on track, awaiting is to watch, failed needs
 *     work; the last hour's count drives the string's flow.
 *   - Records Autopilot (or the AI office) wrote into the account's storage
 *     carry `source.projectId` (src/types/provenance.ts): email and SMS
 *     campaigns, funnels, websites, blog posts, social posts, Short scripts.
 *     Records the customer made by hand have no project, so they are not on a
 *     workspace's block (they still count in the service totals).
 *   - Tables with their own project column: booking pages, products,
 *     daily finders (prospecting), video projects (autopilot_project_id) and
 *     their Shorts.
 * Each item's status is the record's own state, never a judgement: a draft
 * waits for the customer (watch), live or sent is on track (good), failed is
 * failed (bad). Totals per service come from COUNTERS; a service without one
 * shows no volume — the dashboard leaves out what is null, never a made-up number.
 *
 * Signed in only; the account is checked with canAccess. Counts and names
 * only: no contact data, no message bodies.
 */
import { body, fail, ok } from '../lib/http';
import { canAccess, dataGet, userFromToken, type Env } from '../lib/db';

interface Body { token?: string; accountId?: string; action?: string }

type Status = 'good' | 'watch' | 'bad';
interface Screen { id: string; label: string; kind: 'app' | 'site' | 'preview' | 'chrome'; src?: string }
interface Item { id: string; name: string; metric: string; status: Status; updatedAt?: string; path?: string; screens?: Screen[]; stats?: { label: string; value: string }[] }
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
  funnels: async (env, a) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n, SUM(views) AS v FROM crm_public_pages WHERE account_id = ? AND kind = 'funnel'`).bind(a).first<{ n: number; v: number | null }>();
    return r && r.n ? [Number(r.v) || 0, 'page views', 0] : null;
  },
  websites: async (env, a) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n, SUM(views) AS v FROM crm_public_pages WHERE account_id = ? AND kind = 'site'`).bind(a).first<{ n: number; v: number | null }>();
    return r && r.n ? [Number(r.v) || 0, 'page views', 0] : null;
  },
  booking: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_bookings WHERE account_id = ? AND created_at > ? AND status <> 'cancelled'`).bind(a, since).first<{ n: number }>();
    return r ? [Number(r.n) || 0, 'bookings', 0] : null;
  },
  shop: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_orders WHERE account_id = ? AND placed_at > ? AND paid_at IS NOT NULL`).bind(a, since).first<{ n: number }>();
    return r ? [Number(r.n) || 0, 'paid orders', 0] : null;
  },
  prospecting: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_project_prospects WHERE account_id = ? AND added_at > ?`).bind(a, since).first<{ n: number }>();
    return r ? [Number(r.n) || 0, 'leads added', 0] : null;
  },
  reviews: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_reviews WHERE account_id = ? AND review_time > ?`).bind(a, since).first<{ n: number }>();
    return r ? [Number(r.n) || 0, 'new reviews', 0] : null;
  },
  inbox: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_conversation_messages WHERE account_id = ? AND created_at > ? AND internal = 0`).bind(a, since).first<{ n: number }>();
    return r ? [Number(r.n) || 0, 'messages', 0] : null;
  },
  video: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_video_outputs WHERE account_id = ? AND kind = 'long' AND created_at > ?`).bind(a, since).first<{ n: number }>();
    return r ? [Number(r.n) || 0, 'videos made', 0] : null;
  },
  shorts: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_video_outputs WHERE account_id = ? AND kind = 'short' AND created_at > ?`).bind(a, since).first<{ n: number }>();
    return r ? [Number(r.n) || 0, 'Shorts made', 0] : null;
  },
  autopilot: async (env, a, since) => {
    const r = await env.DB.prepare(`SELECT SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS d, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS f FROM crm_autopilot_actions WHERE account_id = ? AND created_at > ? AND kind NOT IN ('observe','error')`).bind(a, since).first<{ d: number | null; f: number | null }>();
    return r ? [Number(r.d) || 0, 'actions taken', Number(r.f) || 0] : null;
  },
};

/** A record in the account's storage (crm_data), as far as the map reads it. */
interface Rec { id?: string; name?: string; title?: string; status?: string; type?: string; createdAt?: string; updatedAt?: string; sent?: number; opened?: number; clicked?: number; publishedUrl?: string; platform?: string; hook?: string; source?: { projectId?: string } }

function recs(raw: string | null): Rec[] {
  if (!raw) return [];
  try { const v = JSON.parse(raw) as unknown; return Array.isArray(v) ? (v as Rec[]).filter(r => r && typeof r === 'object' && typeof r.id === 'string') : []; } catch { return []; }
}
const pct = (a: number, b: number) => `${Math.round((a / Math.max(1, b)) * 1000) / 10}%`;
const STORED = ['crm_campaigns', 'crm_funnels', 'crm_websites', 'crm_blog_posts', 'crm_social_posts', 'crm_shorts'] as const;
/** Pieces of work per service per block: the map shows 8 and "+N more", the side panel the rest. */
const PER_GROUP = 24;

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
  const all = <T>(q: Promise<D1Result<T>>) => q.then(r => r.results ?? []).catch(() => [] as T[]);

  const projects = (await env.DB.prepare('SELECT id, name, objective FROM crm_projects WHERE account_id = ? ORDER BY created_at LIMIT 400')
    .bind(accountId).all<{ id: string; name: string; objective: string }>()).results ?? [];

  const [acts, pulses, pages, booking, products, finders, videos, shortsOut, ...stored] = await Promise.all([
    /* Recent autopilot work per project: the latest 12 of each, newest first. */
    all(env.DB.prepare(
      `SELECT id, project_id AS p, status, summary, created_at FROM (
         SELECT id, project_id, status, summary, created_at,
                ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at DESC) AS rn
           FROM crm_autopilot_actions
          WHERE account_id = ? AND created_at > ? AND kind NOT IN ('observe','error') AND project_id <> ''
       ) WHERE rn <= 12`,
    ).bind(accountId, fortnight).all<{ id: string; p: string; status: string; summary: string; created_at: string }>()),
    all(env.DB.prepare('SELECT project_id AS p, COUNT(*) AS n FROM crm_autopilot_actions WHERE account_id = ? AND created_at > ? GROUP BY project_id')
      .bind(accountId, hour).all<{ p: string; n: number }>()),
    /* Published sites and funnels: their address and public page loads. */
    all(env.DB.prepare('SELECT slug, kind, item_id, views FROM crm_public_pages WHERE account_id = ?').bind(accountId).all<{ slug: string; kind: string; item_id: string; views: number }>()),
    all(env.DB.prepare('SELECT id, project_id AS p, slug, public, updated_at FROM crm_booking_pages WHERE account_id = ? AND project_id IS NOT NULL').bind(accountId).all<{ id: string; p: string; slug: string; public: string; updated_at: string }>()),
    all(env.DB.prepare(`SELECT id, project_id AS p, name, price_cents, currency, status, updated_at FROM crm_products WHERE account_id = ? AND project_id <> '' ORDER BY updated_at DESC LIMIT 600`).bind(accountId).all<{ id: string; p: string; name: string; price_cents: number; currency: string; status: string; updated_at: string }>()),
    all(env.DB.prepare(
      `SELECT f.id, f.project_id AS p, f.name, f.status, f.last_run_at,
              (SELECT COUNT(*) FROM crm_project_prospects x WHERE x.account_id = f.account_id AND x.finder_id = f.id AND x.added_at > ?) AS week
         FROM crm_prospect_finders f WHERE f.account_id = ?`,
    ).bind(week, accountId).all<{ id: string; p: string; name: string; status: string; last_run_at: string; week: number }>()),
    all(env.DB.prepare(`SELECT id, autopilot_project_id AS p, name, status, updated_at FROM crm_video_projects WHERE account_id = ? AND autopilot_project_id IS NOT NULL AND autopilot_project_id <> '' ORDER BY updated_at DESC LIMIT 400`).bind(accountId).all<{ id: string; p: string; name: string; status: string; updated_at: string }>()),
    all(env.DB.prepare(
      `SELECT o.id, o.project_id AS vp, v.autopilot_project_id AS p, o.title, o.status, o.duration, o.updated_at
         FROM crm_video_outputs o JOIN crm_video_projects v ON v.id = o.project_id
        WHERE o.account_id = ? AND o.kind = 'short' AND v.autopilot_project_id IS NOT NULL AND v.autopilot_project_id <> ''
        ORDER BY o.updated_at DESC LIMIT 600`,
    ).bind(accountId).all<{ id: string; vp: string; p: string; title: string; status: string; duration: number; updated_at: string }>()),
    ...STORED.map(k => dataGet(env.DB, accountId, k).then(recs).catch(() => [] as Rec[])),
  ]);
  const [campaigns, funnels, websites, posts, social, shortScripts] = stored as Rec[][];
  const pub = (kind: string, id: string) => pages.find(x => x.kind === kind && x.item_id === id);
  const forms: Screen = { id: 'forms', label: 'Form replies', kind: 'app', src: '/engagement?tab=submissions' };

  /** Every piece of work a project has, by service. */
  const itemsFor = (pid: string): Map<string, Item[]> => {
    const by = new Map<string, Item[]>();
    const add = (svc: string, it: Item) => { const l = by.get(svc) ?? []; l.push(it); by.set(svc, l); };
    const mine = (l: Rec[]) => l.filter(r => r.source?.projectId === pid);

    for (const a of acts.filter(x => x.p === pid)) {
      const st = STATUS_OF[a.status];
      if (st) add('autopilot', { id: a.id, name: a.summary.slice(0, 80) || 'Autopilot step', metric: WORD[st], status: st, updatedAt: a.created_at, path: `/autopilot?project=${encodeURIComponent(pid)}` });
    }
    for (const c of mine(campaigns)) {
      const sent = Number(c.sent) || 0, id = encodeURIComponent(c.id!);
      const st: Status = c.status === 'draft' || c.status === 'paused' ? 'watch' : 'good';
      add(c.type === 'sms' ? 'sms' : 'email', {
        id: c.id!, name: (c.name || 'Campaign').slice(0, 80), status: st, updatedAt: c.updatedAt ?? c.createdAt,
        metric: sent ? (c.type === 'sms' ? `${sent} sent` : `Opened ${pct(Number(c.opened) || 0, sent)}`) : c.status === 'draft' ? 'Draft' : (c.status ?? 'Draft'),
        stats: sent ? [{ label: 'Sent', value: String(sent) }, ...(c.type === 'sms' ? [] : [{ label: 'Opened', value: pct(Number(c.opened) || 0, sent) }, { label: 'Clicked', value: pct(Number(c.clicked) || 0, sent) }])] : undefined,
        path: `/marketing?campaign=${id}`,
        screens: [{ id: 'editor', label: 'Campaign editor', kind: 'app', src: `/marketing?campaign=${id}` }, { id: 'results', label: 'Results', kind: 'app', src: `/marketing?campaign=${id}&view=results` }],
      });
    }
    for (const [list, kind, svc, mod, key, word] of [[funnels, 'funnel', 'funnels', '/funnels', 'funnel', 'Funnel builder'], [websites, 'site', 'websites', '/websites', 'site', 'Website editor']] as const) {
      for (const r of mine(list)) {
        const live = pub(kind, r.id!), id = encodeURIComponent(r.id!);
        add(svc, {
          id: r.id!, name: (r.name || (kind === 'site' ? 'Website' : 'Funnel')).slice(0, 80), status: live ? 'good' : 'watch', updatedAt: r.updatedAt ?? r.createdAt,
          metric: live ? `${Number(live.views) || 0} views` : 'Draft',
          path: `${mod}?${key}=${id}`,
          screens: [
            ...(live ? [{ id: 'site', label: kind === 'site' ? 'Live website' : 'Live page', kind: 'site' as const, src: `/s/${live.slug}` }] : []),
            { id: 'editor', label: word, kind: 'app', src: `${mod}?${key}=${id}` },
            forms,
          ],
        });
      }
    }
    for (const r of mine(posts)) {
      const live = r.status === 'published', id = encodeURIComponent(r.id!);
      const url = typeof r.publishedUrl === 'string' ? r.publishedUrl : '';
      add('seo', {
        id: r.id!, name: (r.title || 'Blog post').slice(0, 80), status: live ? 'good' : 'watch', updatedAt: r.updatedAt ?? r.createdAt,
        metric: live ? 'Published' : 'Draft', path: `/blog-automation?post=${id}`,
        /* a post on the customer's own site is another origin: it cannot be framed, so it is the summary in their Chrome */
        screens: [
          ...(live && url ? [url.startsWith('/') ? { id: 'site', label: 'Live post', kind: 'site' as const, src: url } : { id: 'site', label: 'Live post', kind: 'chrome' as const, src: url }] : []),
          { id: 'editor', label: 'Blog draft', kind: 'app', src: `/blog-automation?post=${id}` },
        ],
      });
    }
    for (const r of mine(social)) {
      const st: Status = r.status === 'failed' ? 'bad' : r.status === 'draft' || !r.status ? 'watch' : 'good';
      add('social', {
        id: r.id!, name: (r.title || r.name || `${r.platform ?? 'Social'} post`).slice(0, 80), status: st, updatedAt: r.updatedAt ?? r.createdAt,
        metric: r.status === 'draft' || !r.status ? 'Draft' : r.status[0].toUpperCase() + r.status.slice(1),
        path: `/social-creator/editor/${encodeURIComponent(r.id!)}`,
        screens: [{ id: 'editor', label: 'Post editor', kind: 'app', src: `/social-creator/editor/${encodeURIComponent(r.id!)}` }, { id: 'all', label: 'All posts', kind: 'app', src: '/social-creator' }],
      });
    }
    for (const r of mine(shortScripts)) {
      add('shorts', {
        id: r.id!, name: (r.title || 'Short script').slice(0, 80), status: 'watch', metric: 'Script, not filmed', updatedAt: r.createdAt,
        path: `/autopilot?project=${encodeURIComponent(pid)}&tab=assets`,
      });
    }
    for (const v of videos.filter(x => x.p === pid)) {
      const st: Status = v.status === 'ready' ? 'good' : v.status === 'failed' ? 'bad' : 'watch', id = encodeURIComponent(v.id);
      add('video', {
        id: v.id, name: v.name.slice(0, 80) || 'Video', status: st, updatedAt: v.updated_at,
        metric: v.status === 'ready' ? 'Ready' : v.status === 'failed' ? 'Failed' : v.status === 'processing' ? 'Processing' : 'Waiting for the video',
        path: `/video-studio/${id}`,
        screens: [{ id: 'player', label: 'Player', kind: 'app', src: `/video-studio/${id}?view=play` }, { id: 'editor', label: 'Video editor', kind: 'app', src: `/video-studio/${id}` }],
      });
    }
    for (const o of shortsOut.filter(x => x.p === pid)) {
      const st: Status = o.status === 'failed' ? 'bad' : o.status === 'approved' || o.status === 'ready_to_publish' ? 'good' : 'watch', id = encodeURIComponent(o.vp);
      add('shorts', {
        id: o.id, name: o.title.slice(0, 80) || 'Short', status: st, updatedAt: o.updated_at,
        metric: { processing: 'Rendering', needs_review: 'Check it', approved: 'Approved', ready_to_publish: 'Ready to post', failed: 'Failed' }[o.status] ?? o.status,
        stats: o.duration ? [{ label: 'Length', value: `${Math.round(o.duration)} s` }] : undefined,
        path: `/video-studio/${id}`,
        screens: [{ id: 'player', label: 'Player', kind: 'app', src: `/video-studio/${id}?view=play` }, { id: 'editor', label: 'Shorts editor', kind: 'app', src: `/video-studio/${id}?tab=shorts` }],
      });
    }
    for (const b of booking.filter(x => x.p === pid)) {
      let title = 'Booking page';
      try { const v = JSON.parse(b.public) as { title?: unknown }; if (typeof v.title === 'string' && v.title.trim()) title = v.title.trim(); } catch { /* the page's name stays generic */ }
      add('booking', {
        id: b.id, name: title.slice(0, 80), status: 'good', metric: `/book/${b.slug}`, updatedAt: b.updated_at, path: '/scheduling',
        screens: [{ id: 'site', label: 'Booking page', kind: 'site', src: `/book/${encodeURIComponent(b.slug)}` }, { id: 'editor', label: 'Booking pages', kind: 'app', src: '/scheduling' }, { id: 'calendar', label: 'Calendar', kind: 'app', src: '/calendar' }],
      });
    }
    for (const r of products.filter(x => x.p === pid)) {
      add('shop', {
        id: r.id, name: r.name.slice(0, 80) || 'Product', status: r.status === 'active' ? 'good' : 'watch', updatedAt: r.updated_at,
        metric: `${(r.price_cents / 100).toFixed(2)} ${r.currency}`, path: '/sell',
        screens: [{ id: 'editor', label: 'Online shop', kind: 'app', src: '/sell' }],
      });
    }
    for (const f of finders.filter(x => x.p === pid)) {
      const st: Status = f.status === 'active' ? 'good' : f.status === 'exhausted' ? 'bad' : 'watch';
      add('prospecting', {
        id: f.id, name: f.name.slice(0, 80) || 'Daily finder', status: st, updatedAt: f.last_run_at || undefined,
        metric: `${Number(f.week) || 0} leads this week`, path: '/prospecting',
        screens: [{ id: 'leads', label: 'Leads', kind: 'app', src: `/autopilot?project=${encodeURIComponent(pid)}&tab=prospects` }, { id: 'search', label: 'AI Prospecting', kind: 'app', src: '/prospecting' }],
      });
    }
    for (const l of by.values()) l.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
    return by;
  };

  const order = (svc: string) => { const i = SERVICE_IDS.indexOf(svc); return i < 0 ? 99 : i; };
  const workspaces: Ws[] = projects.map(p => {
    const by = itemsFor(p.id);
    const groups: Group[] = [...by.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([service, items]) => ({ service, items: items.slice(0, PER_GROUP) }));
    const flat = groups.flatMap(g => g.items);
    const health = flat.length ? Math.round((flat.reduce((s, i) => s + (i.status === 'good' ? 1 : i.status === 'watch' ? 0.6 : 0.15), 0) / flat.length) * 100) : null;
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
