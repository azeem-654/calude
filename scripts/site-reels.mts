/**
 * Photographs every screen the marketing site shows, from the real app.
 *
 *   VITE_BASE=/ npm run build
 *   npx tsx scripts/site-reels.mts            # every picture
 *   npx tsx scripts/site-reels.mts hero-flow  # just the ones named
 *
 * Self-contained: it starts its own `wrangler dev` (port 8797) over a fresh
 * database in `.wrangler-reels`, and its own business directory (port 8857 —
 * Geoapify's two endpoints and DNS-over-HTTPS, serving the invented businesses
 * of `demo-world.mjs`), so AI Prospecting is photographed *running a search*
 * and not drawn.
 *
 * ── Why against the Worker, not Vite ──
 *
 * The parts that matter most (AI Autopilot's projects, workflows, the daily
 * prospect finder, forms, tickets) live on the server. A picture of Autopilot
 * from a workspace with no server is a picture of an empty state. So this signs
 * a real account up, writes the sample business (`site-seed.mjs`) into its
 * server-side workspace, creates real clients, projects, workflows and a
 * finder through the real API, and then photographs the running app.
 *
 * ── Every picture is the whole window ──
 *
 * The owner found the hero's pictures were "half a screen": close crops of one
 * diagram, a panel cut off at its edge, a project board with one project and a
 * four-step workflow. So every picture is now the whole app window — the nav,
 * the page, the panel — at 1600×1000, against a workspace that looks like a
 * business that has been running a while: five clients in different trades,
 * projects with branching workflows that tag, assign, text, email and create
 * tasks, thirty days of prospects found, a pipeline across six stages.
 *
 * ── What it refuses ──
 *
 * A shot in `src/components/Site/reels.ts` with no recipe here stops the run
 * before anything is taken, and a screen showing the error boundary is refused
 * rather than written — a marketing page with an error on it is worse than one
 * with a gap. So is a shot whose recipe did not prove where it landed
 * (`onScreen`: the module's own address and heading): a picture of the
 * dashboard under a Contacts caption is how the sections came to show each
 * other's screens. A refused shot keeps its old picture and the run exits 1.
 *
 * HOLD=1 seeds the workspace and stops before photographing, with the sign-in
 * written to /tmp/site-reel-raw/session.json, for working out a new recipe.
 */
import { LIVE_LOOK } from './live-look.mts';
import pw from '/opt/node22/lib/node_modules/playwright/index.js';
import { execSync, spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { REEL_FILES } from '../src/components/Site/reels.ts';
import { TEMPLATES } from '../src/components/Autopilot/workflowTemplates.ts';
import { designFromPost } from '../worker/src/lib/projectAgents.ts';
import { buildFunnelPageBlocks, buildWebsiteTemplatePages } from '../src/components/shared/pageTemplates.ts';
// @ts-expect-error — plain .mjs modules shared with the older capture scripts.
import { workspaceSeed } from './site-seed.mjs';
// @ts-expect-error — as above.
import { INDUSTRIES, TOWNS, businessesIn, countFor, townFor } from './demo-world.mjs';

const PORT = 8797, MOCK = 8857, INSPECT = 9397;
const B = `http://127.0.0.1:${PORT}`;
const G = `http://127.0.0.1:${MOCK}`;
const OUT = 'public/site/reel';
const RAW = '/tmp/site-reel-raw';
/* The whole window, wide enough that a five-column workflow fits the project
   card without scrolling sideways; written out at 1600 wide, which stays sharp
   where the hero draws it largest. */
const VIEW = { width: 1920, height: 1200 };
/* Each shot three ways: the desktop page at 1.5× (2000 wide, for a big
   screen and for the zoom into its focus), the same at 1200 for a smaller
   one, and the app's own phone layout at 390 wide, 3× (1000 wide), for a
   phone — where no zoom can make a whole desktop window readable (ShotReel).
   Each is the page from the window down, not the window alone. */
const SCALE = 1.5;
const PHONE = { width: 390, height: 720 };
const GEOKEY = 'reel'.repeat(8);
const HKEY = 'cd'.repeat(20);

if (!fs.existsSync('dist/index.html')) { console.log('Build first: VITE_BASE=/ npm run build'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
fs.rmSync(RAW, { recursive: true, force: true });
fs.mkdirSync(RAW, { recursive: true });

/* ── The directory ───────────────────────────────────────────────────────── */

type Ind = { key: string; trade: string; label: string; cat: string };
type Town = { name: string; short: string; lat: number; lon: number };
const send = (res: http.ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const mock = http.createServer((req, res) => {
  const u = new URL(req.url ?? '/', G);
  if (u.pathname === '/dns-query') {
    const name = (u.searchParams.get('name') ?? '').replace(/\.$/, '');
    /* Most domains take mail; one in nine has no mail server, so the checks
       have something to say no to — as they would on a real list. */
    const bad = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 9 === 0;
    if (u.searchParams.get('type') === 'MX' && !bad) return send(res, 200, { Status: 0, Answer: [{ type: 15, data: `10 mx.${name}.` }] });
    return send(res, 200, { Status: 0, Answer: [] });
  }
  /* The owner's mailbox verifier (Hunter's three endpoints): most published
     addresses are deliverable, a few are catch-alls, one in twenty bounces —
     and a named person is found on some sites, with the page they were on. */
  if (['/v2/account', '/v2/email-verifier', '/v2/domain-search'].includes(u.pathname)) {
    if (u.searchParams.get('api_key') !== HKEY) return send(res, 401, { errors: [{ id: 'authentication_failed' }] });
    if (u.pathname === '/v2/account') return send(res, 200, { data: { requests: { searches: { used: 0, available: 500 }, verifications: { used: 0, available: 1000 } } } });
    const subject = u.searchParams.get('email') ?? u.searchParams.get('domain') ?? '';
    const k = [...subject].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    if (u.pathname === '/v2/email-verifier') {
      if (k % 20 === 3) return send(res, 200, { data: { status: 'invalid', result: 'undeliverable' } });
      if (k % 6 === 1) return send(res, 200, { data: { status: 'accept_all', result: 'risky', accept_all: true } });
      return send(res, 200, { data: { status: 'valid', result: 'deliverable' } });
    }
    const PEOPLE = [['Dana', 'Whitlock', 'Broker / Owner'], ['Marcus', 'Hale', 'Managing Broker'], ['Priya', 'Raman', 'Practice Manager'], ['Elena', 'Cruz', 'Office Manager'], ['James', 'Okoro', 'Managing Partner'], ['Sofia', 'Lind', 'Director']];
    const [f, l, role] = PEOPLE[k % PEOPLE.length];
    return send(res, 200, { data: { emails: k % 3 === 0 ? [] : [
      { value: `${f.toLowerCase()}@${subject}`, type: 'personal', confidence: 90, sources: [{ uri: `https://${subject}/team` }], first_name: f, last_name: l, position: role },
    ] } });
  }
  if (u.searchParams.get('apiKey') !== GEOKEY) return send(res, 401, { message: 'Invalid apiKey' });
  if (u.pathname === '/v1/geocode/search') {
    const t = townFor(u.searchParams.get('text') ?? '') as Town | null;
    if (!t) return send(res, 200, { results: [{ place_id: 'p-london', lon: -0.12, lat: 51.5, result_type: 'city' }] });
    return send(res, 200, { results: [{ place_id: `p-${t.short}`, lon: t.lon, lat: t.lat, result_type: 'city' }] });
  }
  if (u.pathname === '/v2/places') {
    const cats = u.searchParams.get('categories') ?? '';
    const filter = (u.searchParams.get('filter') ?? '').replace(/^place:p-/, '');
    const offset = Number(u.searchParams.get('offset') ?? 0), limit = Number(u.searchParams.get('limit') ?? 60);
    const ind = (INDUSTRIES as Ind[]).find(i => cats.split(',').includes(i.cat.split(',')[0]));
    const town = (TOWNS as Town[]).find(t => t.short === filter);
    if (!ind || !town) return send(res, 200, { features: [] });
    const all = businessesIn(ind, town, countFor(ind, town)) as { name: string; address: string; phone: string; website: string; email: string; lat: number; lon: number; category: string }[];
    return send(res, 200, {
      features: all.slice(offset, offset + limit).map((b, n) => ({
        type: 'Feature',
        properties: {
          place_id: `geo-${ind.key}-${town.short}-${offset + n}`, name: b.name, formatted: `${b.name}, ${b.address}`,
          categories: [b.category.split('.')[0], b.category], lat: b.lat, lon: b.lon,
          website: b.website || undefined, contact: { phone: b.phone, email: b.email || undefined },
          datasource: { sourcename: 'openstreetmap', raw: {} },
        },
      })),
    });
  }
  send(res, 404, { message: 'no such path in the mock' });
});
await new Promise<void>(r => mock.listen(MOCK, '127.0.0.1', () => r()));

/* ── A fresh database and the real Worker ─────────────────────────────────── */

const persist = path.resolve('.wrangler-reels');
fs.rmSync(persist, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const vars = [`APP_ORIGIN:${B}`, `GEOAPIFY_BASE:${G}`, `DOH_BASE:${G}/dns-query`, `EMAIL_VERIFIER_BASE:${G}`,
  /* An AI key, when one is in this shell's environment, so screens that write
     with AI (the email campaign's drafts) are pictured doing it, as on live.
     Never stored: it lives only on this wrangler's command line. */
  ...(process.env.AI_API_KEY ? [`AI_API_KEY:${process.env.AI_API_KEY}`] : []),
  ...(process.env.OPENROUTER_API_KEY ? [`OPENROUTER_API_KEY:${process.env.OPENROUTER_API_KEY}`] : [])];
/* Local `wrangler dev` can exit when a browser drops a request mid-flight —
   it took the whole phone pass down with it once, every shot after it
   "connection refused". So it is started again whenever it exits, on the
   same database, and the next navigation waits for it. */
let wr: ReturnType<typeof spawn>;
let wlog = '';
let stopping = false;
const startWrangler = () => {
  wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', String(INSPECT), '--persist-to', persist, ...vars.flatMap(v => ['--var', v])], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  wr.stdout!.on('data', c => { wlog += c; }); wr.stderr!.on('data', c => { wlog += c; });
  wr.on('exit', code => {
    if (stopping) return;
    console.log(`wrangler exited (${code}) — starting it again`);
    setTimeout(startWrangler, 1000);
  });
};
startWrangler();
const stop = () => { stopping = true; try { process.kill(-wr.pid!, 'SIGTERM'); } catch { /* gone */ } mock.close(); };
process.on('exit', stop);
process.on('uncaughtException', e => { console.log(e); console.log(wlog.slice(-2000)); stop(); process.exit(1); });
const ready = async () => {
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', headers: { Connection: 'close' }, body: '{"action":"ping"}' }); if (r.ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 1000));
  }
};
await ready();

/* Retried on a dropped connection only; a real error answer is returned as it is. */
async function post(p: string, body: Record<string, unknown>): Promise<Record<string, any>> {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(`${B}${p}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', 'CF-Connecting-IP': `10.7.0.${attempt}` }, body: JSON.stringify(body),
      });
      return await r.json() as Record<string, any>;
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise(r => setTimeout(r, 2500 * attempt));
    }
  }
}

/* Long statements go through a file: a command line has a length limit, and
   thirty days of found prospects is longer than that. */
const d1 = (sql: string) => {
  const f = `${RAW}/q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.sql`;
  fs.writeFileSync(f, sql);
  try {
    execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --file ${f}`, { stdio: 'pipe' });
  } catch (e) {
    const err = e as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(`D1 refused: ${sql.slice(0, 160)}\n${String(err.stdout ?? '')}${String(err.stderr ?? '')}`.slice(0, 1400));
  }
};
const q = (s: string) => `'${String(s).replace(/'/g, "''")}'`;

/* ── The install owner, and the directory on their key ─────────────────────── */

await post('/api/auth.php', { action: 'bootstrap', email: 'owner@reels.test', password: 'Tq9!vX2#pLm7wZ-rl', name: 'Owner' });
const owner = await post('/api/auth.php', { action: 'login', email: 'owner@reels.test', password: 'Tq9!vX2#pLm7wZ-rl' });
const geo = await post('/api/geoapify.php', { token: owner.token, action: 'save', apiKey: GEOKEY });
if (!geo.success) throw new Error(`the directory key was refused: ${JSON.stringify(geo)}`);
const hv = await post('/api/email-verifier.php', { token: owner.token, action: 'save', provider: 'hunter', apiKey: HKEY });
if (!hv.success) throw new Error(`the verifier key was refused: ${JSON.stringify(hv)}`);

/* ── The account ─────────────────────────────────────────────────────────── */

const signup = await post('/api/auth.php', {
  action: 'register', email: `alex.${Date.now().toString(36)}@riverastudio.test`,
  password: 'Studio-capture-2026!', name: 'Alex Rivera', businessName: 'Rivera Studio',
});
if (!signup.success) throw new Error(`could not sign up: ${JSON.stringify(signup)}`);
const TOK: string = signup.token;
const ACCT: string = signup.user.accountId;
const as = (p: string, body: Record<string, unknown>) => post(p, { token: TOK, accountId: ACCT, ...body });
/* A sample agency on the Agency plan, granted by hand: five clients' projects
   are more than a trial's allowance (lib/allowances.ts), and the pictures
   show a business that pays. */
d1(`INSERT OR REPLACE INTO crm_plans (owner_email, plan_id, resell_limit, source, updated_at)
    SELECT email, 'agency', -1, 'manual', '${new Date().toISOString()}' FROM crm_users WHERE account_id = '${ACCT}'`);

/* ── The business, written where the app reads it ─────────────────────────── */

const seed = workspaceSeed();
const w = seed.data;
const now = new Date().toISOString();
const ago = (days: number, hours = 0) => new Date(Date.now() - days * 86_400_000 - hours * 3_600_000).toISOString();

/* The sites and funnels with real pages in them, built by the same builders
   the New Website and funnel wizards use — a builder photographed on an
   empty canvas ("Start Building") is not a picture of a website builder. */
type Page = { name: string; type: string; visitors: number; conversions: number };
const SITE_LOOK: Record<string, [string, string, string]> = {
  'ws-1': ['agency', '#6d3bf5', 'Growth, sites and booking for local services'],
  'ws-2': ['business', '#0369a1', 'Family and cosmetic dentistry in Leeds'],
  'ws-3': ['business', '#b45309', 'Strength and conditioning in Austin'],
};
w.websites = w.websites.map((site: { id: string; name: string; pages: Page[] }) => {
  const [tpl, color, tagline] = SITE_LOOK[site.id] ?? ['business', '#6d3bf5', ''];
  const pages = buildWebsiteTemplatePages(tpl, { name: site.name, color, tagline });
  return { ...site, pages: pages.map((pg, i) => ({ ...pg, visitors: site.pages[i]?.visitors ?? 0, conversions: site.pages[i]?.conversions ?? 0 })) };
});
w.funnels = w.funnels.map((f: { pages: Page[] }) => ({
  ...f,
  pages: f.pages.map(pg => ({ ...pg, blocks: buildFunnelPageBlocks(pg.type as never, {
    name: 'Rivera Studio', color: '#6d3bf5', tagline: 'Growth, sites and booking for local services',
    heroTitle: pg.type === 'landing' ? `${pg.name} — for owner-run clinics and firms` : undefined,
  }) })),
}));

/* Social posts with real canvases, composed exactly as the agent composes them. */
const POSTS = [
  { platform: 'instagram', headline: 'Winter is when boilers give up', body: 'Book the service now.', hashtags: ['#heating'], co: 'Northside Plumbing', color: '#6d3bf5' },
  { platform: 'linkedin', headline: 'Three homes listed this week in Richmond', body: 'Tours open Saturday.', hashtags: ['#realestate'], co: 'Brightline Realty', color: '#0f766e' },
  { platform: 'instagram', headline: 'New patients: first check-up on us', body: 'Book online in a minute.', hashtags: ['#dentist'], co: 'Parkway Dental', color: '#0369a1' },
  { platform: 'instagram', headline: 'January memberships, half price', body: 'Ten days only.', hashtags: ['#fitness'], co: 'Legacy Fitness', color: '#b45309' },
  { platform: 'linkedin', headline: 'What the new tenancy rules mean for landlords', body: 'A two-minute read.', hashtags: ['#law'], co: 'Harbour Law', color: '#7c3aed' },
  { platform: 'facebook', headline: 'Catering for 20 to 200 — booking spring now', body: 'Menus inside.', hashtags: ['#catering'], co: 'Vine Street Kitchen', color: '#be123c' },
];
const posts = POSTS.map((p, i) => designFromPost(p, {
  id: `sp-reel-${i}`, brandColor: p.color, company: p.co,
  source: { origin: 'autopilot', title: 'AI Autopilot', route: '/autopilot', at: now }, now,
}));

/* The lists AI Prospecting has saved, and the searches it remembers — across
   trades and towns, so the side panel reads like an agency working several
   markets rather than one search. */
const LISTS = [
  { id: 'list-va-realtors', name: 'Virginia realtors — daily', count: 412, color: '#0f766e' },
  { id: 'list-leeds-dentists', name: 'Leeds & Manchester dentists', count: 186, color: '#0369a1' },
  { id: 'list-austin-food', name: 'Austin restaurants & cafés', count: 141, color: '#be123c' },
  { id: 'list-denver-law', name: 'Denver & Phoenix law firms', count: 96, color: '#7c3aed' },
  { id: 'list-gyms', name: 'Gyms & studios, US', count: 233, color: '#b45309' },
  { id: 'list-trades', name: 'Electricians & auto repair, UK', count: 158, color: '#334155' },
];
const contactLists = LISTS.map((l, i) => ({
  id: l.id, name: l.name, type: 'static', rules: [], match: 'all',
  memberIds: w.contacts.filter((_: unknown, n: number) => n % LISTS.length === i).map((c: { id: string }) => c.id),
  color: l.color, createdAt: ago(20 - i * 2), createdBy: 'Alex Rivera', kind: 'cold', origin: 'prospecting',
}));
const SEARCHES = [
  ['real estate agents', 'Richmond, Virginia', 48, true], ['dentists', 'Leeds', 52, true], ['law firms', 'Denver, Colorado', 41, false],
  ['gyms', 'Austin, Texas', 57, false], ['restaurants', 'Miami, Florida', 59, false], ['accountants', 'Manchester', 44, false],
  ['hair salons', 'Bristol', 38, false], ['auto repair shops', 'Phoenix, Arizona', 46, false], ['insurance agencies', 'Norfolk, Virginia', 35, false],
  ['veterinarians', 'Plano, Texas', 39, false], ['wedding venues', 'Virginia Beach, Virginia', 36, false],
].map(([trade, place, count, saved], i) => ({ source: 'free', trade, place, count, saved, at: ago(0, i * 5 + 1) }));

/* The addresses the daily finder's thirty days hold (below), so their checks can be seeded with the rest. */
const FINDER_EMAILS: string[] = (INDUSTRIES as Ind[]).filter(i => ['realtor', 'property', 'mortgage'].includes(i.key))
  .flatMap(ind => ['Richmond, Virginia', 'Virginia Beach, Virginia', 'Norfolk, Virginia']
    .flatMap(t => (businessesIn(ind, (TOWNS as Town[]).find(x => x.name === t)!, 60) as { email: string }[]).map(b => b.email).filter(Boolean)));

const items: Record<string, string> = {
  crm_contacts: JSON.stringify(w.contacts),
  crm_pipelines: JSON.stringify(w.pipelines),
  crm_sequences: JSON.stringify(w.sequences),
  crm_ai_campaigns: JSON.stringify([w.campaign]),
  crm_campaigns: JSON.stringify(w.campaigns),
  crm_contact_emails: JSON.stringify(w.emails),
  crm_sequence_enrollments: JSON.stringify(w.enrolments),
  crm_appointments: JSON.stringify(w.appointments),
  crm_ai_leads: JSON.stringify(w.leads),
  crm_funnels: JSON.stringify(w.funnels),
  crm_websites: JSON.stringify(w.websites),
  crm_bookings: JSON.stringify(w.bookings),
  crm_reviews: JSON.stringify(w.reviews),
  crm_blog_projects: JSON.stringify(w.blogProjects),
  crm_social_posts: JSON.stringify(posts),
  crm_contact_lists: JSON.stringify(contactLists),
  crm_prospect_searches: JSON.stringify(SEARCHES),
  /* The workspace's own address checks, as its Contacts screen keeps them —
     most deliverable, some catch-alls, a few that bounce, the way a checked
     list really comes back. Without them every `.example` address is judged
     in the browser alone, where a reserved domain is rightly "risky". */
  crm_email_health: JSON.stringify(Object.fromEntries(
    [...w.contacts.map((c: { email: string }) => c.email), ...FINDER_EMAILS].map((e: string, i: number) => [e.toLowerCase(), {
      verdict: i % 17 === 5 ? 'invalid' : i % 7 === 3 ? 'risky' : 'valid', score: i % 17 === 5 ? 5 : i % 7 === 3 ? 55 : 92,
      reason: i % 17 === 5 ? 'The mail server refused it' : i % 7 === 3 ? 'Accepts everything (catch-all)' : 'Mailbox confirmed', at: ago(i % 9),
    }]),
  )),
  crm_setup_hidden: '1',
  /* The booking page as an owner who has filled it in has it — Scheduling →
     Booking page shows the editor beside the real page. The website fill has
     already run (it would otherwise read riverastudio.com, find nothing on
     this machine and say so across the picture). No testimonial: the page
     shows one only when the owner typed a real one. */
  crm_booking_autofilled: 'riverastudio.com',
  crm_schedule: JSON.stringify({
    userId: 'user-1', title: 'Free 30-minute growth audit', duration: 30, bufferBefore: 0, bufferAfter: 10, dailyLimit: 6,
    timezone: 'America/Chicago', slug: 'rivera-studio', location: 'Google Meet',
    description: 'We look at where your enquiries come from today, what happens to them, and the two or three changes that would bring in more.',
    hostName: 'Alex Rivera', hostRole: 'Founder, Rivera Studio', tagline: 'Growth, sites and booking for local services',
    tags: ['Booking', 'Websites', 'Follow-up', 'Reviews'],
    pointsTitle: 'What you leave with',
    points: [
      { icon: 'chart', title: 'Where enquiries come from', detail: 'Your sources, counted — and which ones turn into customers.' },
      { icon: 'clock', title: 'How fast you answer', detail: 'The gap between an enquiry and your reply, and how to close it.' },
      { icon: 'star', title: 'Your reviews', detail: 'Where you stand on Google, and a simple way to ask for more.' },
      { icon: 'target', title: 'Three changes', detail: 'The ones worth doing first, in plain words, yours to keep.' },
    ],
    discuss: ['Your website and booking', 'Follow-up after an enquiry', 'Reviews and referrals'],
    theme: 'midnight-lime', help: 'alex@riverastudio.com',
    weekly: {
      mon: { enabled: true, from: '09:00', to: '17:00' }, tue: { enabled: true, from: '09:00', to: '17:00' },
      wed: { enabled: true, from: '09:00', to: '17:00' }, thu: { enabled: true, from: '09:00', to: '17:00' },
      fri: { enabled: true, from: '09:00', to: '15:00' }, sat: { enabled: false, from: '09:00', to: '17:00' },
      sun: { enabled: false, from: '09:00', to: '17:00' },
    },
  }),
  /* A configured workspace: a banner saying "email provider not set up yet"
     across a photograph of the campaigns screen is the wrong picture of a
     product that sends mail. The password is placeholder dots. */
  crm_email_provider: JSON.stringify({ provider: 'smtp' }),
  crm_smtp: JSON.stringify({
    host: 'smtp.riverastudio.com', port: '587', user: 'alex@riverastudio.com', pass: '••••••••',
    fromName: 'Alex Rivera', fromEmail: 'alex@riverastudio.com', encryption: 'tls',
  }),
  crm_deliverability_settings: JSON.stringify({ sendingDomain: 'riverastudio.com', dkimSelectors: ['default'] }),
  crm_onboarding: JSON.stringify({
    version: 1, step: 5, completed: true, skipped: false,
    profile: {
      companyName: 'Rivera Studio', industry: 'Marketing Agency',
      description: 'Growth, sites and booking for clinics, firms, trades and shops across the US and UK',
      audience: 'Owner-run clinics, law firms, realtors, gyms and trades doing $1m–$10m a year',
      brandVoice: 'Friendly & approachable', brandColor: '#6d3bf5',
      website: 'riverastudio.com', email: 'alex@riverastudio.com', phone: '(972) 555-0100',
    },
    goals: {}, channels: ['email', 'sms', 'blog'], plan: [], audit: [],
  }),
};
const bulk = await as('/api/data.php', { action: 'bulk_set', items });
if (!bulk.success) throw new Error(`could not write the workspace: ${JSON.stringify(bulk).slice(0, 300)}`);

/* The agency's own mailboxes, on the server where they live, and proved —
   "Your mailbox" is a picture of mailboxes, not of "No mailbox connected yet".
   The passwords and keys are placeholders: nothing here sends (no cron runs,
   and these hosts are not reachable from the capture machine). */
for (const mb of [
  { label: 'Sales', from: { name: 'Alex Rivera', email: 'alex@riverastudio.com' },
    smtp: { host: 'smtp.gmail.com', port: 587, encryption: 'tls', username: 'alex@riverastudio.com', password: 'placeholder-app-password' },
    imap: { host: 'imap.gmail.com', port: 993, encryption: 'ssl', username: 'alex@riverastudio.com', password: 'placeholder-app-password' } },
  { label: 'Campaigns', from: { name: 'Rivera Studio', email: 'hello@riverastudio.com' }, provider: { name: 'brevo', key: 'placeholder-brevo-key' } },
  { label: 'Support', from: { name: 'Rivera Studio support', email: 'support@riverastudio.com' },
    smtp: { host: 'smtp.office365.com', port: 587, encryption: 'tls', username: 'support@riverastudio.com', password: 'placeholder-app-password' },
    imap: { host: 'outlook.office365.com', port: 993, encryption: 'ssl', username: 'support@riverastudio.com', password: 'placeholder-app-password' } },
]) {
  const r = await as('/api/mailbox.php', { action: 'save', ...mb });
  if (!r.success) throw new Error(`could not save the ${mb.label} mailbox: ${JSON.stringify(r).slice(0, 200)}`);
}
d1(`UPDATE crm_mailbox_accounts SET out_verified_at = ${q(ago(2))}, out_verified_port = 587,
    in_verified_at = CASE WHEN imap_host = '' THEN NULL ELSE ${q(ago(2))} END WHERE account_id = ${q(ACCT)};`);

/* ── Clients, projects and their workflows, through the real API ──────────── */

type Node = { id: string; type: string; label: string; config: Record<string, unknown>; nextId: string | null; yesId?: string | null; noId?: string | null };
const n = (id: string, type: string, label: string, config: Record<string, unknown>, nextId: string | null, br: { yesId?: string | null; noId?: string | null } = {}): Node =>
  ({ id, type, label, config, nextId, ...br });

/*
 * The workflows a busy business would actually run — each one a shape the
 * engine runs today (automationEngine.ts), and each drawn in five columns so
 * the whole of it fits the card. The owner asked for full, complex ones: every
 * flow asks three or four questions, and a question's Yes and No each lead to
 * a question of their own before anything is sent, so the picture shows the
 * if / else / then a real business would set up — not one fork.
 */
const FLOWS: Record<string, { name: string; description: string; nodes: Node[] }> = {
  qualify: {
    name: 'New enquiry — qualify, route and book',
    description: 'Big local jobs go to a senior within the hour; out-of-area ones are referred on; the rest get prices or the calendar',
    nodes: [
      n('n0', 'trigger', 'A form is submitted', { event: 'form_submitted', formName: 'Get a quote' }, 'n1'),
      n('n1', 'condition', 'A job over $5k?', { field: 'tag', operator: 'equals', value: 'big job' }, 'n2', { yesId: 'n2', noId: 'n7' }),
      n('n2', 'condition', 'In our service area?', { field: 'tag', operator: 'equals', value: 'in area' }, 'n3', { yesId: 'n3', noId: 'n5' }),
      n('n3', 'assign_to', 'Give it to a senior', { user: 'Maya' }, 'n4'),
      n('n4', 'create_task', 'Ring within the hour', { title: 'Big enquiry — ring within the hour' }, null),
      n('n5', 'send_email', 'Refer to a partner', { subject: 'Someone closer to you, {{firstName}}', body: 'Hello {{firstName}},\n\nWe would not do you justice from here — our partner can.' }, 'n6'),
      n('n6', 'add_tag', 'Tag: referred out', { tag: 'referred out' }, null),
      n('n7', 'condition', 'Asked for prices?', { field: 'tag', operator: 'equals', value: 'pricing' }, 'n8', { yesId: 'n8', noId: 'n10' }),
      n('n8', 'send_email', 'Send the price list', { subject: 'Our prices, {{firstName}}', body: 'Hello {{firstName}},\n\nHere are our prices, plainly.' }, 'n9'),
      n('n9', 'add_tag', 'Tag: priced', { tag: 'priced' }, null),
      n('n10', 'condition', 'Booked a call already?', { field: 'tag', operator: 'equals', value: 'booked' }, 'n11', { yesId: 'n11', noId: 'n12' }),
      n('n11', 'update_field', 'Stage: booked', { field: 'status', value: 'customer' }, null),
      n('n12', 'send_email', 'Here is my calendar', { subject: 'Pick a time, {{firstName}}', body: 'Hello {{firstName}},\n\nPick any time that suits: {{bookingLink}}' }, null),
    ],
  },
  missed: {
    name: 'Missed call — text back and book',
    description: 'Patients due a check-up are offered one; other patients get a call back; new callers are welcomed by text or email, or rung',
    nodes: [
      n('n0', 'trigger', 'A tag is added', { event: 'tag_added', tag: 'missed call' }, 'n1'),
      n('n1', 'condition', 'Already a patient?', { field: 'status', operator: 'equals', value: 'customer' }, 'n2', { yesId: 'n2', noId: 'n6' }),
      n('n2', 'condition', 'Due a check-up?', { field: 'tag', operator: 'equals', value: 'check-up due' }, 'n3', { yesId: 'n3', noId: 'n5' }),
      n('n3', 'send_sms', 'Missed you — book in', { message: 'Sorry we missed you, {{firstName}} — your check-up is due: {{bookingLink}}' }, 'n4'),
      n('n4', 'add_tag', 'Tag: recall sent', { tag: 'recall sent' }, null),
      n('n5', 'create_task', 'Call them back today', { title: 'Missed call from a patient — call back' }, null),
      n('n6', 'condition', 'Said yes to texts?', { field: 'tag', operator: 'equals', value: 'sms opt-in' }, 'n7', { yesId: 'n7', noId: 'n9' }),
      n('n7', 'send_sms', 'Welcome + booking link', { message: 'Hi {{firstName}}, sorry we missed you — your first check-up is on us: {{bookingLink}}' }, 'n8'),
      n('n8', 'update_field', 'Stage: new patient', { field: 'status', value: 'lead' }, null),
      n('n9', 'condition', 'Left an email?', { field: 'tag', operator: 'equals', value: 'has email' }, 'n10', { yesId: 'n10', noId: 'n11' }),
      n('n10', 'send_email', 'New-patient welcome', { subject: 'Welcome, {{firstName}}', body: 'Hello {{firstName}},\n\nYour first check-up is on us: {{bookingLink}}' }, null),
      n('n11', 'create_task', 'Ring them back', { title: 'New caller, no email — ring back' }, null),
    ],
  },
  outreach: {
    name: 'Prospect outreach — email, follow up, hand over',
    description: 'A reply asking for a call becomes a demo; other replies get the case study; the quiet ones get a text if they opted in, else proof by email',
    nodes: [
      n('n0', 'trigger', 'A tag is added', { event: 'tag_added', tag: 'autopilot' }, 'n1'),
      n('n1', 'send_email', 'Open with a listing tip', { subject: 'More listings this spring, {{firstName}}?', body: 'Hello {{firstName}},\n\nOne idea for {{company}}.\n\nP.S. Would a text be easier? Say yes here and we will text you instead: {{smsOptInLink}}' }, 'n2'),
      n('n2', 'condition', 'Replied in 3 days?', { field: 'status', operator: 'equals', value: 'replied' }, 'n3', { yesId: 'n3', noId: 'n6' }),
      n('n3', 'condition', 'Wants a call?', { field: 'tag', operator: 'equals', value: 'wants a call' }, 'n4', { yesId: 'n4', noId: 'n5' }),
      n('n4', 'create_task', 'Book the demo', { title: 'Replied — book the demo' }, null),
      n('n5', 'send_email', 'Send the case study', { subject: 'How Keystone did it, {{firstName}}', body: 'Hello {{firstName}},\n\nA short example.' }, null),
      n('n6', 'condition', 'Said yes to texts?', { field: 'tag', operator: 'equals', value: 'sms opt-in' }, 'n7', { yesId: 'n7', noId: 'n8' }),
      n('n7', 'send_sms', 'Text the offer', { message: 'Hi {{firstName}} — here is the offer we mentioned.' }, null),
      n('n8', 'send_email', 'Follow up with proof', { subject: 'Three listings in a month, {{firstName}}', body: 'Hello {{firstName}},\n\nWhat it did for an agent like you.' }, null),
    ],
  },
  reviews: {
    name: 'After the visit — reviews, rescue, referrals',
    description: 'Happy customers are asked for a review, then a referral; unhappy ones reach the owner first, with what went wrong',
    nodes: [
      n('n0', 'trigger', 'A deal moves to Won', { event: 'deal_stage_changed', stage: 'won' }, 'n1'),
      n('n1', 'send_email', 'How did we do?', { subject: 'How did we do, {{firstName}}?', body: 'Hello {{firstName}},\n\nOne click: how was it?' }, 'n2'),
      n('n2', 'condition', 'Happy (4–5 stars)?', { field: 'tag', operator: 'equals', value: 'happy' }, 'n3', { yesId: 'n3', noId: 'n6' }),
      n('n3', 'condition', 'Left a Google review?', { field: 'tag', operator: 'equals', value: 'reviewed' }, 'n4', { yesId: 'n4', noId: 'n5' }),
      n('n4', 'send_sms', 'Referral offer by text', { message: 'Thanks {{firstName}}! Refer a friend and you both get 20% off.' }, null),
      n('n5', 'send_email', 'Ask for a Google review', { subject: 'Would you say so on Google?', body: 'Hello {{firstName}},\n\nIt would mean a lot.' }, null),
      n('n6', 'condition', 'Told us what went wrong?', { field: 'tag', operator: 'equals', value: 'feedback given' }, 'n7', { yesId: 'n7', noId: 'n8' }),
      n('n7', 'create_task', 'Owner: call and put it right', { title: 'Unhappy customer — call today' }, null),
      n('n8', 'send_email', 'Sorry — tell us more', { subject: 'We would like to put it right, {{firstName}}', body: 'Hello {{firstName}},\n\nWhat should we have done differently?' }, null),
    ],
  },
};

/* The clients, each a different trade, so the board reads like an agency. */
const CLIENTS = [
  { name: 'Brightline Realty', desc: 'Residential real estate across Richmond, Norfolk and Virginia Beach.', project: 'Brightline Realty — Virginia listings', objective: 'Win listing appointments from agents and homeowners across Virginia, found every day', kind: 'leadgen', flows: ['outreach', 'qualify', 'reviews'], templates: ['daily-posts'] },
  { name: 'Parkway Dental', desc: 'Family and cosmetic dentistry in Leeds and Manchester.', project: 'Parkway Dental — new patients', objective: 'Fill 40 new-patient check-ups a month and win back lapsed patients', kind: 'leadgen', flows: ['missed', 'reviews'], templates: ['appointment-reminders', 'daily-posts'] },
  { name: 'Harbour Law', desc: 'Property and family law, Denver and Phoenix.', project: 'Harbour Law — consultations', objective: 'Book 25 paid consultations a month from enquiries and referrals', kind: 'consultancy', flows: ['qualify', 'reviews'], templates: ['seo-blog-pipeline'] },
  { name: 'Legacy Fitness', desc: 'Strength and conditioning gyms in Austin and Denver.', project: 'Legacy Fitness — January memberships', objective: 'Sell 300 memberships in January and keep them past March', kind: 'ecommerce', flows: ['missed'], templates: ['multi-platform-social', 'dormant-winback'] },
  { name: 'Vine Street Kitchen', desc: 'Restaurant and catering in Austin.', project: 'Vine Street Kitchen — catering season', objective: 'Book 60 catering events this spring and fill weeknight tables', kind: 'general', flows: ['reviews'], templates: ['daily-posts', 'birthday-anniversary'] },
];

const projects: { id: string; name: string; wf: string[] }[] = [];
for (const [ci, c] of CLIENTS.entries()) {
  const pf = await as('/api/projects.php', { action: 'save_portfolio', name: c.name, profile: { description: c.desc, website: `${c.name.toLowerCase().replace(/[^a-z]+/g, '')}.example` } });
  const pr = await as('/api/projects.php', {
    action: 'save_project', portfolioId: pf.id, name: c.project, objective: c.objective, kind: c.kind,
    guardrails: { sendEmail: 'approval', sendSms: 'approval', createWorkflows: 'on', activateWorkflows: 'approval' },
    launchSteps: [{ label: 'Get email sending' }, { label: 'Answer every enquiry fast' }, { label: 'Post every morning' }, { label: 'Ask for reviews' }],
  });
  if (!pr.success) throw new Error(`could not make "${c.project}": ${JSON.stringify(pr).slice(0, 300)}`);
  const wf: string[] = [];
  for (const key of c.flows) {
    const f = FLOWS[key];
    const r = await as('/api/autopilot.php', { action: 'save_workflow', projectId: pr.id, record: { name: f.name, description: f.description, nodes: f.nodes, status: 'active' } });
    if (!r.success) throw new Error(`could not save "${f.name}": ${JSON.stringify(r).slice(0, 200)}`);
    wf.push(r.id);
  }
  for (const k of c.templates) {
    const t = TEMPLATES.find(x => x.key === k);
    if (!t) continue;
    const r = await as('/api/autopilot.php', { action: 'save_workflow', projectId: pr.id, record: { name: t.name, description: t.description, nodes: t.nodes, status: 'active', key: k }, templateKey: k });
    if (r.success) wf.push(r.id);
  }
  projects.push({ id: pr.id, name: c.project, wf });
  d1(`UPDATE crm_projects SET last_planned_at = ${q(ago(0, ci + 1))}, status = 'running', created_at = ${q(ago(40 - ci * 6))} WHERE id = ${q(pr.id)};`);
}
const REALTY = projects[0];

/* ── Thirty days of Brightline's daily prospect finder ─────────────────────── */

const vaTowns = ['Richmond, Virginia', 'Virginia Beach, Virginia', 'Norfolk, Virginia'];
const fs1 = await as('/api/finders.php', {
  action: 'save', projectId: REALTY.id, trades: ['real estate agents', 'property managers', 'mortgage brokers'],
  places: vaTowns, perDay: 20, source: 'free', listId: 'list-va-realtors', listName: 'Virginia realtors — daily',
});
if (!fs1.success) throw new Error(`could not start the finder: ${JSON.stringify(fs1).slice(0, 300)}`);
const FID = String(fs1.finderId ?? '');
const finderId = FID || ((): string => { throw new Error(`no finder id in ${JSON.stringify(fs1).slice(0, 200)}`); })();

{
  const rows: string[] = [];
  const runs: string[] = [];
  let seq = 0;
  const realtors = (INDUSTRIES as Ind[]).filter(i => ['realtor', 'property', 'mortgage'].includes(i.key));
  for (let d = 29; d >= 0; d--) {
    /* Twenty most days; fewer at the weekend, when the directories have less new. */
    const date = new Date(Date.now() - d * 86_400_000);
    const weekend = [0, 6].includes(date.getUTCDay());
    const added = d === 0 ? 14 : weekend ? 11 + (d % 4) : 18 + (d % 3);
    const ind = realtors[d % realtors.length];
    const town = (TOWNS as Town[]).find(t => t.name === vaTowns[d % vaTowns.length])!;
    const bs = businessesIn(ind, town, 60) as { name: string; email: string; phone: string; website: string; address: string }[];
    const pool = bs.filter(b => b.email);
    for (let k = 0; k < added + 3; k++) {
      const b = pool[(k + d * 7) % pool.length];
      const at = new Date(date.getTime() - (k * 23 + 40) * 60_000).toISOString();
      const ok = k < added;
      const status = ok ? 'added' : k === added ? 'no_email' : 'known';
      const es = ok ? (k % 9 === 0 ? 'valid' : k % 13 === 5 ? 'risky' : 'domain_ok') : '';
      rows.push(`(${q(`pp-reel-${seq}`)}, ${q(ACCT)}, ${q(REALTY.id)}, ${q(finderId)}, ${q(`geo-reel-${d}-${k}-${ind.key}`)}, ${q(b.name)}, ${q(ok ? b.email : '')}, ${q(b.phone)}, ${q(b.website)}, ${q(b.address)}, ${q(ind.label.toLowerCase())}, '', '', '', ${q(es)}, ${q(`${ind.trade}|${town.name}`)}, 'free', ${q(status)}, ${q(ok ? `pf-pp-reel-${seq}` : '')}, ${q(at)}, ${q(ok ? at : '')})`);
      seq++;
    }
    runs.push(`(${q(`fr-reel-${d}-s`)}, ${q(finderId)}, ${q(ACCT)}, ${q(REALTY.id)}, 'search', ${q(`Searched ${ind.trade} in ${town.name} — ${40 + (d % 17)} found`)}, ${40 + (d % 17)}, 0, ${q(new Date(date.getTime() - 9 * 3_600_000).toISOString())})`);
    runs.push(`(${q(`fr-reel-${d}-r`)}, ${q(finderId)}, ${q(ACCT)}, ${q(REALTY.id)}, 'read', ${q(`Read ${added + 6} websites — ${added + 2} published an address, ${added} checked out`)}, ${added + 2}, 0, ${q(new Date(date.getTime() - 8 * 3_600_000).toISOString())})`);
    runs.push(`(${q(`fr-reel-${d}-a`)}, ${q(finderId)}, ${q(ACCT)}, ${q(REALTY.id)}, 'add', ${q(`Added ${added} to "Virginia realtors — daily"`)}, 0, ${added}, ${q(new Date(date.getTime() - 7 * 3_600_000).toISOString())})`);
  }
  for (let i = 0; i < rows.length; i += 150) {
    d1(`INSERT INTO crm_project_prospects (id, account_id, project_id, finder_id, ref, name, email, phone, website, address, category, person_name, person_role, company_number, email_status, query, source, status, contact_id, found_at, added_at) VALUES ${rows.slice(i, i + 150).join(',\n')};`);
  }
  d1(`INSERT INTO crm_finder_runs (id, finder_id, account_id, project_id, kind, detail, found, added, at) VALUES ${runs.join(',\n')};`);
  d1(`UPDATE crm_prospect_finders SET day = ${q(now.slice(0, 10))}, day_added = 14, day_searches = 3, day_reads = 41, cursor = 4,
      next_run_at = ${q(new Date(Date.now() + 4 * 60_000).toISOString())}, last_run_at = ${q(ago(0, 0.2))}, created_at = ${q(ago(31))} WHERE id = ${q(finderId)};`);
  /* The project's brief, so its Overview and the planner both know who it writes to. */
  d1(`UPDATE crm_projects SET brief = ${q(JSON.stringify({ version: 1, audience: { listId: 'list-va-realtors', listName: 'Virginia realtors — daily' }, smsOptIn: true, createdWith: 'wizard-v2' }))} WHERE id = ${q(REALTY.id)};`);
}

/* What the agents have made, so every project's "made so far" rail has
   something true on it: the posts above, recorded as their runs. */
/* Each post on its own client's project, and a post for a client with no
   project (the plumber) on none — a Brightline Realty board listing a
   plumber's post as "made so far" is a picture of the wrong client. */
d1(posts.flatMap((p, i) => {
  const pj = projects.find(x => x.name.startsWith(POSTS[i].co));
  if (!pj) return [];
  return `INSERT INTO crm_agent_runs (id, account_id, project_id, workflow_id, node_id, produces, outcome, detail, link, created_at)
   VALUES (${q(`ar-reel-${i}`)}, ${q(ACCT)}, ${q(pj.id)}, ${q(pj.wf[pj.wf.length - 1])}, 'n1', 'social', 'ok',
     'Made 1 post from the client portfolio.',
     ${q(JSON.stringify({ kind: 'social-post', id: p.id, label: String(p.name), route: '/social-creator' }))},
     ${q(ago(i % 3, i))});`;
}).join('\n'));

/* Protron's campaign watch with something to say (the film's re-optimisation
   chapter, owner 2026-11-21): Brightline's outreach has sent 46 emails in ten
   days and nobody replied, so the strip above it reads "Needs you" with the
   flag protronWatch.ts writes. Real rows in the tables the strip reads —
   crm_delivery_log and crm_protron_alerts — not a mocked screen. */
{
  const wf = REALTY.wf[0];
  d1(Array.from({ length: 46 }, (_, i) =>
    `INSERT INTO crm_delivery_log (id, account_id, channel, source, source_id, source_name, recipient, subject, status, created_at)
     VALUES (${q(`dl-reel-${i}`)}, ${q(ACCT)}, 'email', 'workflow', ${q(wf)}, 'Prospect outreach — email, follow up, hand over',
       ${q(`agent${i}@realty-${i % 9}.example`)}, 'More listings this spring?', 'sent', ${q(ago(i % 10, i % 7))});`).join('\n'));
  d1(`INSERT INTO crm_protron_alerts (account_id, source_id, kind, told_at) VALUES (${q(ACCT)}, ${q(wf)}, 'low_replies', ${q(ago(0, 2))});`);
}

/* The help button as live has it: the install owner's in-app widget, which
   houseWidgetKey() finds and the built-in Protron (houseKnowledge.ts) answers.
   Without it the app draws no help button and the film cannot show Protron in
   the support chat. Key: hex, as engage.ts requires. */
/* The install owner has no workspace until they first sign in, and
   houseWidgetKey() finds the widget through it — so it is made here. */
d1(`INSERT OR IGNORE INTO crm_workspaces (account_id, owner_email, created_at) VALUES ('acct-reel-owner', 'owner@reels.test', ${q(ago(60))});
    INSERT INTO crm_widgets (id, account_id, name, public_key, title, launcher, features, status, in_app, created_at, updated_at)
    SELECT 'w-reel-house', ws.account_id, 'Help', 'a1b2c3d4e5f60718293a4b5c6d7e8f90', 'Help & support', 'Help', '["chat","ticket"]', 'live', 1, ${q(ago(30))}, ${q(ago(1))}
      FROM crm_workspaces ws WHERE ws.owner_email = 'owner@reels.test' LIMIT 1;`);

/* What Autopilot has done for each project, and what waits for a person —
   the board's log and the dashboard's panel read these. Each one is the kind
   of thing the planner writes (autopilotPlan.ts), in its words. */
{
  const ACTS: [string, string, string, string][] = [
    ['enrol', 'done', 'Started 20 new prospects on "Prospect outreach"', 'they were added to the audience today and are in no sequence yet'],
    ['send', 'done', 'Sent 46 follow-ups from your own mailbox', 'they had not replied in three days'],
    ['create', 'done', 'Wrote 3 social posts for this week', 'the content workflow runs every weekday morning'],
    ['enrol', 'awaiting', 'Start the next 20 prospects on the outreach', 'cold lists go 20 at a time, each batch waiting for you'],
    ['book', 'done', 'Booked 4 calls from replies', 'they answered yes and picked a time on your calendar'],
    ['send', 'done', 'Asked 12 happy customers for a review', 'their deals moved to Won two days ago'],
    ['observe', 'done', 'Spotted 3 deals with no activity in 14 days', 'they are in Proposal sent and nobody has written since'],
  ];
  /* What each client's project is waiting on a person for — its own, so the
     dashboard does not read as one sentence five times. */
  const WAITING: [string, string][] = [
    ['Start the next 20 Virginia realtors on the outreach', 'cold lists go 20 at a time, each batch waiting for you'],
    ['Send 14 new-patient welcomes from Monday\'s missed calls', 'texts and emails to people who called are held for approval'],
    ['Publish "What the new tenancy rules mean for landlords"', 'a blog post goes out under the firm\'s name, so a partner reads it first'],
    ['Text 38 lapsed members the January offer', 'a text to people who have not visited in 60 days waits for you'],
    ['Email 22 past catering clients about spring dates', 'they booked last spring and have not been asked since'],
  ];
  const rows: string[] = [];
  projects.forEach((pj, i) => {
    ACTS.map(a => (a[1] === 'awaiting' ? [a[0], a[1], WAITING[i][0], WAITING[i][1]] as [string, string, string, string] : a)).forEach(([kind, status, summary, because], k) => {
      if ((k + i) % 5 === 4 && status === 'done') return;
      const at = ago(0, i * 2 + k * 3 + 1);
      rows.push(`(${q(`aa-reel-${i}-${k}`)}, ${q(ACCT)}, ${q(pj.id)}, ${q(kind)}, ${q(status)}, ${q(summary)}, ${q(because)}, '{}', ${q(JSON.stringify({ type: kind === 'observe' ? 'none' : 'none' }))}, ${q(status === 'done' ? 'Done.' : '')}, NULL, ${q(at)}, ${status === 'done' ? q(at) : 'NULL'})`);
    });
  });
  d1(`INSERT INTO crm_autopilot_actions (id, account_id, project_id, kind, status, summary, because, counts, effect, detail, due_at, created_at, acted_at) VALUES ${rows.join(',\n')};`);
  d1(projects.map((pj, i) => `UPDATE crm_projects SET last_acted_at = ${q(ago(0, i * 0.7 + 0.3))} WHERE id = ${q(pj.id)};`).join('\n'));
}

/* Thirty days of paid orders, each credited to the project that brought it
   in (lib/revenue.ts: the project's shop link, its shop, or its products) and
   a few to none — Reports → Revenue by project reads these. */
{
  const VIA = ['link', 'shop', 'products'];
  const ITEMS: [string, number][] = [['Growth audit', 49000], ['Website care plan', 29000], ['Booking setup', 89000], ['Review campaign', 39000], ['Local SEO month', 69000]];
  const rows: string[] = [];
  for (let k = 0; k < 46; k++) {
    const pj = k % 9 === 8 ? null : projects[[0, 0, 1, 2, 0, 1, 3, 4][k % 8]];
    const [item, cents] = ITEMS[k % ITEMS.length];
    const at = ago(k % 29, k % 7);
    const status = k % 13 === 6 ? 'refunded' : k % 5 === 2 ? 'fulfilled' : 'paid';
    rows.push(`(${q(`ord-reel-${k}`)}, ${q(ACCT)}, ${q(`buyer${k}@customers.example`)}, ${q(JSON.stringify([{ name: item, qty: 1, priceCents: cents }]))}, ${cents}, 'USD', ${q(status)}, 'shop', ${q(at)}, ${q(at)}, ${q(at)}, ${q(pj?.id ?? '')}, ${q(pj ? VIA[k % 3] : '')})`);
  }
  d1(`INSERT INTO crm_orders (id, account_id, email, items, total_cents, currency, status, channel, placed_at, updated_at, paid_at, project_id, project_via) VALUES ${rows.join(',\n')};`);
}

/* ── Engagement: forms and tickets ───────────────────────────────────────── */

/* Saved oldest first: the list is newest first, and the form the editor
   picture opens ("Get a quote", saved last) is the one filled in fully. */
for (const name of ['Newsletter sign-up', 'Catering enquiry', 'New-patient sign-up', 'Book a consultation', 'Get a quote']) {
  const full = name === 'Get a quote';
  await as('/api/engagement.php', {
    action: 'save_form', record: {
      name, headline: full ? 'Get a quote in one working day' : name, status: 'live', createPerson: true,
      blurb: full ? 'Tell us about the job and we will come back with a price — no call needed unless you want one.' : '',
      successMessage: full ? 'Thanks — your quote is on its way. Most arrive the same day.' : '',
      consentText: full ? 'I agree to be contacted about this quote.' : '',
      notifyEmails: full ? 'alex@riverastudio.com, maya@riverastudio.com' : '',
      fields: [
        { key: 'name', label: 'Your name', type: 'text', required: true },
        { key: 'email', label: 'Email', type: 'email', required: true },
        ...(full ? [
          { key: 'phone', label: 'Phone', type: 'phone', required: false },
          { key: 'service', label: 'What do you need?', type: 'select', required: true, options: ['A new website', 'More enquiries', 'Online booking', 'Reviews'] },
          { key: 'budget', label: 'Monthly budget', type: 'number', required: false },
          { key: 'details', label: 'Anything else we should know', type: 'textarea', required: false },
        ] : []),
      ],
    },
  });
}
for (const [subject, priority] of [['Booking link shows the wrong clinic hours', 'urgent'], ['Invoice question for March', 'normal'], ['Can you quote for two more locations?', 'normal'], ['Add our Norfolk office to the listings', 'normal'], ['Review request went to an old address', 'urgent']]) {
  await as('/api/engagement.php', { action: 'create_ticket', subject, bodyText: subject, priority, category: 'service' });
}

/* A paying agency, not a trial: no trial bar across the top of every picture,
   and none of the welcome notices a new sign-up is shown. */
d1(`UPDATE crm_users SET trial_ends_at = NULL WHERE account_id = ${q(ACCT)}; DELETE FROM crm_notices;`);
/* The cron has just run, as it has on the live site: the cloud in the top bar
   is lit "live", not amber for a schedule that never ran here. Dated a little
   ahead so it stays inside the twenty minutes for the whole of the run. */
d1(`INSERT INTO crm_ticks (id, at) VALUES ('reel-tick', ${q(new Date(Date.now() + 15 * 60_000).toISOString())});`);

/* ── Photographing ───────────────────────────────────────────────────────── */

/* HOLD=1 stops here with the seeded workspace running, and writes how to sign
   in to it — for working out a new recipe by hand before writing it down. */
if (process.env.HOLD) {
  fs.writeFileSync(`${RAW}/session.json`, JSON.stringify({ base: B, token: TOK, accountId: ACCT, projects }, null, 2));
  console.log(`holding: ${B}, sign-in in ${RAW}/session.json — stop with Ctrl+C`);
  await new Promise(() => {});
}

/* The pages are reached as app.protectedcentral.com (a host-resolver rule;
   nothing leaves the machine) so isRehearsal() is false and the incubator is
   off as on live — the testing-only modules never reach a public picture. */
const APP = 'http://app.protectedcentral.com';
const browser = await pw.chromium.launch({ args: [`--host-resolver-rules=MAP app.protectedcentral.com:80 127.0.0.1:${PORT}`] });
const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE });
await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
const phoneCtx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
await phoneCtx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
const signIn = ([token, acct]: string[]) => {
  localStorage.setItem('crm_session', JSON.stringify({
    token, backend: 'php', user: { email: 'alex@riverastudio.com', name: 'Alex Rivera', role: 'agency', accountId: acct },
  }));
  localStorage.setItem('crm_active_account', acct);
  /* The agency's client list as the browser holds it; the active one is the
     real server workspace everything else is read from. */
  localStorage.setItem('crm_subaccounts', JSON.stringify([
    { id: acct, name: 'Rivera Studio', plan: 'agency', status: 'active', price: 0 },
    { id: 'reel-c1', parentId: acct, name: 'Brightline Realty', plan: 'pro', status: 'active', price: 2497, createdAt: '2026-05-12T09:00:00Z' },
    { id: 'reel-c2', parentId: acct, name: 'Parkway Dental', plan: 'growth', status: 'active', price: 1497, createdAt: '2026-06-19T09:00:00Z' },
    { id: 'reel-c3', parentId: acct, name: 'Harbour Law', plan: 'pro', status: 'active', price: 2497, createdAt: '2026-07-02T09:00:00Z' },
    { id: 'reel-c4', parentId: acct, name: 'Legacy Fitness', plan: 'starter', status: 'active', price: 897, createdAt: '2026-07-08T09:00:00Z' },
    { id: 'reel-c5', parentId: acct, name: 'Vine Street Kitchen', plan: 'growth', status: 'active', price: 1497, createdAt: '2026-08-14T09:00:00Z' },
    { id: 'reel-c6', parentId: acct, name: 'Northside Plumbing', plan: 'growth', status: 'active', price: 1497, createdAt: '2026-08-30T09:00:00Z' },
    { id: 'reel-c7', parentId: acct, name: 'Tenby Roofing', plan: 'starter', status: 'trial', price: 897, createdAt: '2026-09-10T09:00:00Z' },
  ]));
  localStorage.setItem('crm_sidebar_mode', JSON.stringify('hidden'));
  /* The site shows the app dark (owner, 2026-11-18), said outright so a
     default changing cannot quietly turn the stills light. */
  localStorage.setItem('crm_theme', 'dark');
  /* Still frames: nothing mid-animation in a photograph. */
  localStorage.setItem('crm_motion', 'reduced');
};
await ctx.addInitScript({ content: 'window.__name = (f) => f;' });
await phoneCtx.addInitScript({ content: 'window.__name = (f) => f;' });
await ctx.addInitScript(signIn, [TOK, ACCT]);
await phoneCtx.addInitScript(signIn, [TOK, ACCT]);
await ctx.addInitScript(LIVE_LOOK);
await phoneCtx.addInitScript(LIVE_LOOK);
/* The recipes drive whichever window is being photographed. */
let page = await ctx.newPage();
const errs: string[] = [];
page.on('pageerror', e => errs.push(`${page.url()}: ${e.message}`));

const hideNoise = async () => {
  /* The notices the seeded automations raise, the trial bar and the corner
     help offer: real, but not the picture of the screen. */
  await page.addStyleTag({ content: '.toast-stack,[data-trialbar],.trial-bar,[aria-label="Help"],[data-corner-help]{display:none!important}' }).catch(() => {});
};
const go = async (route: string, settle = 2000) => {
  await ready();
  await page.goto(`${APP}${route}`, { waitUntil: 'networkidle' });
  await hideNoise();
  await page.waitForTimeout(settle);
};
/*
 * Where a recipe has to have landed before its picture may be taken.
 *
 * The owner found sections showing each other's screens. A recipe that lands
 * somewhere else does not fail on its own: an unknown route redirects to the
 * dashboard (App.tsx's `*`), a tab that is gone leaves the page on its first
 * tab, a click that misses leaves the list where it was — and the picture is
 * taken all the same, of the wrong module, under that module's caption. So
 * every recipe ends by naming the address it must be on and the module's own
 * heading (or a line only that screen carries), and `photograph` refuses a
 * shot whose recipe did not.
 */
let proved = '';
const onScreen = async (path: string, heading: string | RegExp | null, ...texts: (string | RegExp)[]) => {
  const here = new URL(page.url()).pathname;
  if (here !== path) throw new Error(`landed on ${here}, not ${path}`);
  if (heading) {
    await page.getByRole('heading', { name: heading }).locator('visible=true').first().waitFor({ timeout: 12_000 })
      .catch(() => { throw new Error(`${path}: no heading "${heading}" on the screen`); });
  }
  for (const t of texts) {
    await page.getByText(t).locator('visible=true').first().waitFor({ timeout: 12_000 })
      .catch(() => { throw new Error(`${path}: "${t}" is not on the screen`); });
  }
  proved = `${path} ${heading}`;
};
/** Scroll so `el` starts just under the app's sticky bar. */
const under = async (text: string | RegExp, gap = 150) => {
  await page.getByText(text).first().evaluate((el, g) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - g), gap).catch(() => {});
  await page.waitForTimeout(600);
};
/* A search as somebody runs it: the sentence, then the mailbox checks and
   the named people on the owner's verifier. Each workspace's verifier
   allowance is a hundred checks a day, which is why only two searches verify. */
const aiSearch = async (ask: string, verify = false) => {
  await go('/prospecting', 1200);
  const box = page.getByLabel('Who to look for').first();
  await box.fill(ask);
  await page.keyboard.press('Enter');
  /* "Checked 41 contacts — format, domain and mail server" in the step log. */
  await page.getByText(/Checked \d+ (address|contact)/).first().waitFor({ timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (verify) {
    await page.getByRole('button', { name: /^Verify \d+ mailbox/ }).first().click().catch(() => {});
    await page.getByText(/Verified \d+ mailbox/).first().waitFor({ timeout: 45_000 }).catch(() => {});
    await page.getByRole('button', { name: /Search the web for named people/ }).first().click().catch(() => {});
    await page.getByText(/Searched the web for addresses/).first().waitFor({ timeout: 45_000 }).catch(() => {});
    await page.waitForTimeout(1200);
  }
  /* The results screen scrolls inside its own panes; all of them back to the top. */
  await page.evaluate(() => { for (const el of document.querySelectorAll<HTMLElement>('*')) if (el.scrollTop) el.scrollTop = 0; window.scrollTo(0, 0); });
  await page.waitForTimeout(800);
  await hideNoise();
};
const focusProject = (id: string, tab = '') => go(`/autopilot?project=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ''}`, 2600);
/** A project's card on one of its tabs (Workflows, AI Agents, Activity…). */
const projectTab = async (id: string, name: string) => {
  await focusProject(id);
  /* A phone draws the tabs differently; if neither form is there, the card
     stays on the tab it opened on — and the screen check after it says so. */
  await page.locator(`#project-${id}`).getByRole('tab', { name: new RegExp(`^${name}`) }).first().click({ timeout: 6000 })
    .catch(() => page.locator(`#project-${id}`).getByText(new RegExp(`^${name}`)).first().click({ timeout: 6000 }))
    .catch(() => {});
  await page.waitForTimeout(1500);
  await toProject(id);
};
/* The board lists every business workspace, newest on top, so the one named
   is rarely first: the picture is taken from the window down, and it once
   showed another client's workflows above the one the caption was about.
   Its card is put at the top, and a card that will not come there refuses
   the shot rather than photographing whatever is above it. */
const toProject = async (id: string, gap = 84) => {
  const card = page.locator(`#project-${id}`).first();
  await card.evaluate((el, g) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - g), gap);
  await page.waitForTimeout(700);
  const top = await card.evaluate(el => el.getBoundingClientRect().top);
  if (top < 0 || top > 320) throw new Error(`the business workspace's card is at ${Math.round(top)}px, not at the top of the picture`);
};
const workflowsOf = (id: string) => projectTab(id, 'Workflows');
/* On a phone a Settings panel sits under the whole Settings menu, so every
   Settings picture opened on the same list of tabs; and a tab pressed lower
   down leaves the page scrolled to where it was. There the picture starts
   at the panel itself. A wide window shows both side by side and is left. */
const phoneUnder = async (text: string | RegExp) => {
  if ((page.viewportSize()?.width ?? 1920) < 600) await under(text, 16);
};
/** Contacts, the person's profile open from a search for them. */
const profileOf = async (name: string) => {
  await go('/contacts');
  await page.getByPlaceholder(/Search name/).first().fill(name);
  await page.waitForTimeout(700);
  await page.getByText(name, { exact: true }).first().click();
  await page.waitForTimeout(1200);
};
/** The person whose profile is photographed: a customer with deals and meetings. */
const PERSON = (w.contacts as { name: string; status: string }[])[2].name;

/** How to reach each picture. Every file in reels.ts must be here, and every one ends on `onScreen`. */
const RECIPES: Record<string, () => Promise<void>> = {
  /* ── The hero: the whole platform, one screen at a time ── */
  'hero-board': async () => {
    await projectTab(REALTY.id, 'Overview');
    await onScreen('/autopilot', 'AI Autopilot', REALTY.name);
  },
  'hero-flow': async () => {
    await workflowsOf(REALTY.id);
    await under('Prospect outreach — email, follow up, hand over', 120);
    await onScreen('/autopilot', 'AI Autopilot', 'Prospect outreach — email, follow up, hand over', 'Replied in 3 days?');
  },
  'hero-prospecting': async () => {
    await aiSearch('real estate agents in Richmond, Virginia with a website', true);
    await onScreen('/prospecting', null, 'Live data', /Searched live for real estate agents/);
  },
  'hero-daily': async () => {
    await projectTab(REALTY.id, 'Prospects');
    await onScreen('/autopilot', 'AI Autopilot', "Where this business workspace's leads come from", 'All leads');
  },
  'hero-dashboard': async () => {
    await go('/', 2600);
    await onScreen('/', /This week|Today's schedule/, /Good (morning|afternoon|evening)/);
  },
  'hero-pipeline': async () => {
    await go('/pipelines');
    await onScreen('/pipelines', 'Deals', 'Active Pipeline');
  },

  /* ── AI Autopilot's own section ── */
  'ap-describe': async () => {
    /* `?new=1` opens the wizard itself: the New project button is drawn
       differently on a phone, and missing it photographed the board. */
    await go('/autopilot?new=1', 1600);
    const box = page.getByRole('dialog').locator('textarea').first();
    await box.fill('I want to sell my products to real estate agents in Virginia — find new ones every day, email them, and text the ones who say yes.').catch(() => {});
    await page.waitForTimeout(500);
    await onScreen('/autopilot', /What would you like/);
  },
  'ap-diagram': async () => {
    await workflowsOf(projects[1].id);
    await under('Missed call — text back and book', 168);
    await onScreen('/autopilot', 'AI Autopilot', 'Missed call — text back and book', 'Already a patient?');
  },
  'ap-step': async () => {
    await workflowsOf(projects[2].id);
    await under('New enquiry — qualify, route and book', 168);
    const flow = page.getByRole('group', { name: 'Workflow diagram' }).filter({ hasText: 'A job over $5k?' }).first();
    await flow.getByRole('button', { name: 'Edit step: A form is submitted' }).click();
    await page.waitForTimeout(1000);
    await onScreen('/autopilot', 'AI Autopilot', 'They fill in a form');
  },
  'ap-gallery': async () => {
    await go('/autopilot?view=templates');
    await onScreen('/autopilot', 'AI Workflow Template Gallery');
  },
  'ap-activity': async () => {
    await projectTab(REALTY.id, 'Activity');
    await onScreen('/autopilot', 'AI Autopilot', 'Going on now', 'What the agents made');
  },

  /* ── AI Prospecting's own section ── */
  'pr-start': async () => {
    await go('/prospecting', 1800);
    await onScreen('/prospecting', 'Who do you want to sell to?');
  },
  'pr-dentists': async () => {
    await aiSearch('dentists in Leeds', true);
    await onScreen('/prospecting', null, 'Live data', /Searched live for dentists/);
  },
  'pr-lawyers': async () => {
    await aiSearch('law firms in Denver, Colorado');
    await onScreen('/prospecting', null, 'Live data', /Searched live for law firms/);
  },
  'pr-addto': async () => {
    await aiSearch('accountants in Manchester');
    /* The last five rows: the panel opens under the table, and a picture
       starting above the first rows ends long before it. */
    const boxes = page.locator('tbody input[type="checkbox"]');
    const rows = await boxes.count();
    for (let i = Math.max(0, rows - 5); i < rows; i++) await boxes.nth(i).check();
    await page.getByRole('button', { name: 'Add to an email campaign' }).first().click();
    await page.waitForTimeout(1200);
    await hideNoise();
    await under(/^Showing \d+ of \d+/, 560);
    await onScreen('/prospecting', null, 'Live data', /^5 ticked$/);
  },
  'pr-every-day': async () => {
    await aiSearch('gyms in Austin, Texas');
    /* The Connect to AI Autopilot wizard, at the step that shows the linked search and its criteria. */
    await page.getByRole('button', { name: /Connect to AI Autopilot/ }).first().click();
    await page.waitForTimeout(900);
    const dlg = page.getByRole('dialog', { name: 'Connect to AI Autopilot' });
    await dlg.getByRole('radio', { name: /Legacy Fitness/ }).click().catch(() => {});
    await dlg.getByTestId('connect-next').click().catch(() => {});
    await dlg.getByTestId('source-criteria').waitFor({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
    await onScreen('/prospecting', null, 'Live data', /How should this prospect search work/);
  },

  /* ── Contacts ── */
  'contacts-list': async () => {
    await go('/contacts');
    /* By value, highest first: the people the business deals with, rather
       than today's found prospects, which are the newest activity. */
    const value = page.locator('th', { hasText: /^Value/ }).first();
    await value.click();
    await page.waitForTimeout(300);
    await value.click();
    await page.waitForTimeout(800);
    /* Pressing a header scrolls the wide table sideways on a phone. */
    await page.evaluate(() => { for (const el of document.querySelectorAll<HTMLElement>('*')) if (el.scrollLeft) el.scrollLeft = 0; window.scrollTo(0, 0); });
    await page.waitForTimeout(300);
    /* The heading alone: the lists beside the table are being redrawn, and
       the check must not depend on their wording. */
    await onScreen('/contacts', 'Contacts', /^Value/i);
  },
  'contacts-profile': async () => {
    await profileOf(PERSON);
    await onScreen('/contacts', PERSON, 'Next best action', 'Contact Information');
  },
  'contacts-deals': async () => {
    await profileOf(PERSON);
    await page.getByRole('button', { name: /^Deals \(/ }).first().click();
    await page.waitForTimeout(900);
    await onScreen('/contacts', PERSON, /retainer|growth plan|website \+ booking|annual plan|lead generation|reviews package/);
  },

  /* ── Funnels and websites ── */
  'funnels-list': async () => {
    await go('/funnels');
    /* Not the funnel's name: at 390px the cards overflow and their titles
       collapse to nothing (an app layout bug, not the recipe's). */
    await onScreen('/funnels', 'Funnels & Sites', 'New Funnel');
  },
  'funnels-builder': async () => {
    await go('/funnels');
    await page.getByRole('button', { name: /Open Builder/ }).first().click();
    await page.waitForTimeout(2000);
    /* Into the first step's page itself: the step list alone is a few
       numbers, the page is what a funnel is. */
    await page.getByRole('button', { name: /Open Page Editor/ }).first().click();
    await page.waitForTimeout(2500);
    await onScreen('/funnels', null, 'Free audit offer', 'Lead Form');
  },
  'sites-list': async () => {
    await go('/websites');
    await onScreen('/websites', 'Websites', 'riverastudio.com');
  },
  'sites-builder': async () => {
    await go('/websites');
    await page.getByRole('button', { name: /Open Builder/ }).first().click();
    await page.waitForTimeout(2500);
    /* The builder is full-window and has no page heading of its own. */
    await onScreen('/websites', null, 'Live preview', 'Hero Banner');
  },

  /* ── Social and blog ── */
  'social-gallery': async () => {
    await go('/social-creator', 2400);
    await onScreen('/social-creator', 'What will you design today?', 'Total Designs');
  },
  'social-editor': async () => {
    await go('/social-creator/editor/sp-reel-1', 2600);
    const here = new URL(page.url()).pathname;
    if (here !== '/social-creator/editor/sp-reel-1') throw new Error(`landed on ${here}, not the post editor`);
    await page.getByText('Export PNG').locator('visible=true').first().waitFor({ timeout: 12_000 });
    await page.getByText('Three homes listed this week in Richmond').locator('visible=true').first().waitFor({ timeout: 12_000 });
    proved = 'post editor';
  },
  'blog-projects': async () => {
    await go('/blog-automation');
    await onScreen('/blog-automation', 'Blogs that make the site rank', 'Rivera Studio — organic');
  },
  'blog-strategy': async () => {
    await go('/blog-automation');
    await page.getByRole('button', { name: /^Strategy/ }).first().click();
    await page.waitForTimeout(2000);
    await onScreen('/blog-automation', 'Blog & SEO', 'Topic clusters', 'Pages that have to rank');
  },

  /* ── Pipelines ── */
  'pipe-board': async () => {
    await go('/pipelines');
    await onScreen('/pipelines', 'Deals', 'Weighted Value');
  },
  'pipe-deal': async () => {
    await go('/pipelines');
    await page.getByText((w.pipelines[0].stages[0].deals[0] as { title: string }).title).first().click();
    await page.waitForTimeout(1500);
    await onScreen('/pipelines', (w.pipelines[0].stages[0].deals[0] as { title: string }).title, 'Send the proposal');
  },
  'pipe-table': async () => {
    await go('/pipelines');
    await page.getByRole('button', { name: /^Table$/ }).first().click().catch(() => page.getByText('Table').first().click());
    await page.waitForTimeout(1000);
    await onScreen('/pipelines', 'Deals', /^Probability$/i);
  },

  /* ── Email & sequences ── */
  'mkt-campaigns': async () => {
    await go('/marketing?tab=campaigns');
    /* The set-up banner, if any is still offered, dismissed as an owner would. */
    await page.getByRole('button', { name: '✕' }).first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(300);
    await onScreen('/marketing', 'Email campaigns', 'North Texas outreach', 'Create Campaign');
  },
  'mkt-sequences': async () => {
    await go('/marketing?tab=sequences');
    await onScreen('/marketing', 'Email campaigns', 'Create sequence', 'New business — outreach');
  },

  /* ── Forms and tickets ── */
  'eng-forms': async () => {
    await go('/engagement?tab=forms');
    /* Newest first: "Get a quote", saved last with every field filled in. */
    await page.getByRole('button', { name: /^Edit$/ }).first().click();
    await page.waitForTimeout(1500);
    await phoneUnder(/^Forms$/);
    await onScreen('/engagement', 'Customer Engagement', 'The questions', 'Add a question');
  },
  'eng-tickets': async () => {
    await go('/engagement?tab=tickets');
    await page.getByText('Booking link shows the wrong clinic hours').first().click();
    await page.waitForTimeout(1000);
    await onScreen('/engagement', 'Customer Engagement', 'Internal note', 'Waiting on customer');
  },

  /* ── Calendar and the booking page ── */
  'cal-week': async () => {
    await go('/calendar');
    await onScreen('/calendar', 'Calendar', 'Quick Connects');
  },
  'cal-booking': async () => {
    await go('/scheduling');
    await page.getByRole('button', { name: /^Booking page$/ }).first().click();
    await page.waitForTimeout(2500);
    await phoneUnder('Your booking page');
    await onScreen('/scheduling', 'Booking pages', 'Your booking page', 'Select a Date & Time');
  },

  /* ── Agency, white-label and reports ── */
  'agency': async () => {
    await go('/agency');
    await onScreen('/agency', 'Agency', 'Monthly recurring revenue');
  },
  'agency-brand': async () => {
    await go('/settings?tab=branding');
    /* Typed, not saved: the preview beside the form shows the name as the
       owner types it, which is the point of the screen. */
    await page.locator('#brand-name').fill('Rivera Growth');
    await page.locator('#brand-headline').fill('Sign in to Rivera Growth');
    await page.waitForTimeout(600);
    await phoneUnder('White-label this workspace');
    await onScreen('/settings', 'White-label this workspace', 'Sign in to Rivera Growth');
  },
  'analytics': async () => {
    await go('/analytics');
    await onScreen('/analytics', 'Reports', 'Revenue won', 'Where contacts came from');
  },
  'analytics-revenue': async () => {
    await go('/analytics?section=revenue', 3000);
    await onScreen('/analytics', 'Revenue by business workspace', REALTY.name);
  },

  /* ── The agents: their own tab, and one drawn as a workflow ── */
  'agent-list': async () => {
    await projectTab(REALTY.id, 'AI Agents');
    await onScreen('/autopilot', 'AI Autopilot', 'Agents on a schedule', 'Write a post from the portfolio');
  },
  'agent-flow': async () => {
    await workflowsOf(REALTY.id);
    await under('Daily Social Content Automation', 168);
    await onScreen('/autopilot', 'AI Autopilot', 'Daily Social Content Automation', 'Write a post from the portfolio');
  },

  /* ── "Yours, not ours" ── */
  'own-mailbox': async () => {
    await go('/settings', 2500);
    await phoneUnder(/^Mailboxes$/);
    /* Collapsed, each mailbox is its name and its Send / Receive checks. */
    await onScreen('/settings', 'Mailboxes', /^Campaigns$/, /^Support$/, 'Primary');
  },
  'own-domain': async () => {
    await go('/settings?tab=deliverability', 2500);
    await phoneUnder('Reputation & authentication');
    await onScreen('/settings', 'Settings', 'Authentication (SPF, DKIM, DMARC)', 'Records to publish');
  },
  'own-data': async () => {
    await go('/settings?tab=security', 2500);
    await phoneUnder('Protected Workspace');
    await onScreen('/settings', 'Settings', 'Protected Workspace', 'Signed-in devices');
  },
};

const missing = (REEL_FILES as string[]).filter(f => !RECIPES[f]);
if (missing.length) throw new Error(`no capture recipe for: ${missing.join(', ')}`);

const only = process.argv.slice(2);
const taken: string[] = [];
/*
 * The whole page, not the window: ShotReel shows the window first and then
 * reads down the page, so each picture is the page from where the recipe
 * left it scrolled, down to its end — at most two and a half windows on a
 * desktop and three on a phone, so a page that goes on for ever is not a
 * twenty-second slide. Panes that scroll on their own (the AI Prospecting
 * table, a pipeline column) are let out to their full height first, or the
 * picture would end where the pane does.
 */
const MAX_H = { desk: 3000, phone: 2160 };
const crops: Record<string, { y: number; h: number }> = {};
async function photograph(suffix: string) {
  for (const file of REEL_FILES as string[]) {
    if (only.length && !only.includes(file)) continue;
    const attempt = async () => {
      proved = '';
      await RECIPES[file]();
      if (!proved) throw new Error('the recipe never checked which screen it reached');
    };
    try {
      /* Once more if the Worker dropped (it is restarted above) — never
         for a wrong screen, which is the recipe's to fix. */
      await attempt().catch(async e => {
        if (!/ERR_CONNECTION|ECONNREFUSED|ERR_EMPTY_RESPONSE|socket hang up|page\.goto: Timeout/.test(String(e))) throw e;
        await ready();
        await attempt();
      });
    } catch (e) {
      console.log(`FAILED  ${file}${suffix}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
      process.exitCode = 1;
      continue;
    }
    const broken = await page.evaluate(() => /ran into a problem|something went wrong/i.test(document.body.innerText));
    if (broken) { console.log(`REFUSED ${file}${suffix} — the screen is showing an error`); process.exitCode = 1; continue; }
    /* A dialog, or a drawer pinned over the page (a contact's profile is a
       fixed panel with no dialog role), is fixed to the window: below it the
       page would run on without it, so such a screen is the window alone, and
       its own scrolling pane is left as it is — let out, the profile drawer
       came apart over the list behind it on a phone. */
    const fixedOver = await page.evaluate(() => {
      let found = false;
      for (const el of document.querySelectorAll<HTMLElement>('[role="dialog"], body *')) {
        const r = el.getBoundingClientRect();
        const pinned = el.getAttribute('role') === 'dialog' ? r.height > 200
          : getComputedStyle(el).position === 'fixed' && getComputedStyle(el).visibility !== 'hidden'
            /* Not a backdrop: the dark theme paints a fixed full-window layer
               behind everything, and taking it for a drawer turned every dark
               picture into the window alone (2026-11-18). A drawer has words
               in it and takes the pointer. */
            && getComputedStyle(el).pointerEvents !== 'none' && el.getAttribute('aria-hidden') !== 'true'
            && (el.innerText || '').trim().length > 0
            /* On screen across its middle — not a drawer slid away to the side. */
            && r.height > innerHeight * 0.6 && r.width > innerWidth * 0.4 && r.left < innerWidth / 2 && r.right > innerWidth / 2;
        if (pinned) { el.setAttribute('data-reel-overlay', ''); found = true; }
      }
      return found;
    });
    const at = await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('body *')) {
        const cs = getComputedStyle(el);
        if (!/(auto|scroll)/.test(cs.overflowY) || el.closest('[data-reel-overlay]')) continue;
        if (el.clientHeight < 280 || el.scrollHeight <= el.clientHeight + 40) continue;
        el.style.maxHeight = 'none'; el.style.height = 'auto'; el.style.overflowY = 'visible';
        /* …and whatever holds it to the window's height (AI Prospecting's shell). */
        for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
          const us = getComputedStyle(up);
          if (/(hidden|clip)/.test(us.overflowY)) { up.style.overflowY = 'visible'; up.style.height = 'auto'; up.style.maxHeight = 'none'; }
        }
      }
      return { y: Math.round(window.scrollY), h: document.documentElement.scrollHeight };
    });
    await page.waitForTimeout(400);
    /* On a phone the app's top bar is a third of the window and the same on
       every screen, so every phone picture opened on the same thing. It is
       left out: the picture starts at the page's own heading. Not over a
       dialog, which is pinned to the window and would lose its top. */
    const navEnd = suffix && !fixedOver ? await page.evaluate(() => {
      /* Anything else stuck to the top (Settings' menu, on a phone) is drawn
         where the window was in a whole-page capture — over the panel below
         it. Left in its place in the page instead. */
      for (const el of document.querySelectorAll<HTMLElement>('body *')) if (getComputedStyle(el).position === 'sticky') el.style.position = 'static';
      const bar = document.querySelector<HTMLElement>('header.app-header');
      if (!bar) return 0;
      bar.style.position = 'static';
      return Math.round(bar.getBoundingClientRect().bottom + window.scrollY);
    }) : 0;
    if (navEnd > at.y) at.y = navEnd;
    const docH = await page.evaluate(() => document.documentElement.scrollHeight);
    const max = fixedOver ? page.viewportSize()!.height : suffix ? MAX_H.phone : MAX_H.desk;
    const h = Math.max(1, Math.min(max, docH - at.y));
    /* Clipped as it is taken: a whole page at 3× can pass the 16,384-pixel
       limit Chromium can capture in one go. */
    crops[`${file}${suffix}`] = { y: 0, h };
    const width = page.viewportSize()!.width;
    /* Over a pinned panel the window itself: a whole-page capture of a page
       scrolled under a fixed drawer cut the drawer short. */
    if (fixedOver) await page.screenshot({ path: `${RAW}/${file}${suffix}.png` });
    else await page.screenshot({ path: `${RAW}/${file}${suffix}.png`, fullPage: true, clip: { x: 0, y: at.y, width, height: h } });
    taken.push(`${file}${suffix}`);
  }
}
/* PHONE_ONLY=1 retakes just the phone pictures (the desktop ones are kept);
   DESKTOP_ONLY=1 the other way round. */
if (!process.env.PHONE_ONLY) await photograph('');
if (!process.env.DESKTOP_ONLY) {
  page = await phoneCtx.newPage();
  page.on('pageerror', e => errs.push(`phone ${page.url()}: ${e.message}`));
  await photograph('-m');
}

/* PNG → WebP in the browser that took them: Chromium encodes WebP natively,
   so there is no second tool to install or forget. */
const conv = await ctx.newPage();
await conv.goto('about:blank');
/** The PNG cropped to `crop` (in CSS pixels; the PNG is `scale` times that), at `wide` pixels across. */
const encode = async (raw: string, wide: number, quality: number, crop: { y: number; h: number }, scale: number) => {
  const b64 = fs.readFileSync(raw).toString('base64');
  return conv.evaluate(async ([src, w, qq, y, h, k]: [string, number, number, number, number, number]) => {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = `data:image/png;base64,${src}`; });
    const sy = Math.min(img.naturalHeight - 1, Math.round(y * k));
    const sh = Math.min(img.naturalHeight - sy, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = Math.min(w, img.naturalWidth);
    c.height = Math.round(sh * (c.width / img.naturalWidth));
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, sy, img.naturalWidth, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', qq).split(',')[1];
  }, [b64, wide, quality, crop.y, crop.h, scale] as [string, number, number, number, number, number]);
};
const write = (name: string, data: string) => {
  fs.writeFileSync(`${OUT}/${name}.webp`, Buffer.from(data, 'base64'));
  console.log(`wrote   ${name}.webp  ${(fs.statSync(`${OUT}/${name}.webp`).size / 1024).toFixed(0)}kB`);
};
for (const name of taken) {
  const raw = `${RAW}/${name}.png`;
  if (name.endsWith('-m')) { write(name, await encode(raw, 1000, 0.78, crops[name], 3)); continue; }
  write(name, await encode(raw, 2000, 0.8, crops[name], SCALE));
  write(`${name}-sm`, await encode(raw, 1200, 0.8, crops[name], SCALE));
}

console.log(errs.length ? `PAGE ERRORS:\n  ${errs.join('\n  ')}` : 'no page errors');
await browser.close();
stop();
process.exit(process.exitCode ?? 0);
