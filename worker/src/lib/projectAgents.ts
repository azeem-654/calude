/**
 * Workflows that run on a clock rather than on a person.
 *
 * ── What this is for ──
 *
 * "Attach our portfolio and post something about us every morning." "Watch this
 * news feed and turn anything new into a blog post." "Every time that channel
 * puts a video up, write it up and publish it." None of those sentences has a
 * contact in it, and the contact engine — `automationEngine.ts` — cannot run
 * them: every one of its runs is one person standing at one node, and the whole
 * table is built around that.
 *
 * Rather than inventing a stand-in person to walk through the graph (which
 * would leave every send step in the workflow cheerfully emailing a fake
 * address), a trigger may say `event: 'schedule'`, and a graph triggered that
 * way is run here instead. The two passes cannot collide: `triggerMatches()`
 * only ever sees contact events, and no contact event has kind `schedule`.
 *
 * ── What it produces, and where it lands ──
 *
 * Content, as drafts, in the module that already owns that kind of thing:
 * social posts in the Social Creator, articles in Blog, emails in Campaigns.
 * Each run records where its output went, so the project can link straight to
 * it rather than telling somebody to go and find it — the failure this codebase
 * has already had once, when Autopilot said it had written a post and the Blog
 * screen was empty.
 *
 * ── What it refuses to pretend ──
 *
 * A feed that could not be fetched is a failure and says the status code. A
 * feed with nothing new since last time is `skipped`, which is the ordinary
 * case on most mornings and is not the same as having run. Neither is reported
 * as an achievement, because "3 things done today" that were all "the feed was
 * empty" is exactly the kind of number that makes a customer stop believing the
 * rest of the screen.
 */
import { loadFinder, stepFinder } from '../prospectFinderTick';
import { dataGet, dataPut, nowIso, type Env } from './db';
import { aiBudget, aiRefund, loadAiKey, researchWeb } from './ai';
import { monthThemeOf } from './marketingYear';
import { record, roomFor } from './allowanceStore';
import { readSite, urlProblem } from './readSite';
import { drawSocial, paletteOf } from './designLayouts';
import { designForPost } from './design/forPost';
import { logoAddress } from './brandLogo';
import {
  writeBlogPost, writeImagePosts, writeSequenceBatch,
  type Brand, type SourceItem,
} from './autopilotWrite';
import { illustratePost, picturesDetail } from './blogPictures';

const SOCIAL_KEY = 'crm_social_posts';
const BLOG_KEY = 'crm_blog_posts';
const SEQ_KEY = 'crm_sequences';
const ONBOARDING_KEY = 'crm_onboarding';

/** One workspace's agents may not run away with the whole tick. */
const MAX_AGENTS_PER_TICK = 8;
/** A long campaign is written a batch at a time; see `writeSequenceBatch`. */
const BATCH = 13;

function parse<T>(raw: string | null | undefined, fallback: T): T {
  try { return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
}

export interface AgentReport {
  ran: number;
  produced: number;
  skipped: number;
  failed: number;
}

interface GraphNode {
  id: string;
  type: string;
  label?: string;
  config?: Record<string, string>;
  nextId?: string | null;
}

interface WorkflowRow {
  id: string;
  account_id: string;
  project_id: string;
  name: string;
  nodes: string;
  last_run_at: string | null;
}

interface ProjectRow {
  id: string;
  name: string;
  portfolio_id: string;
  objective: string;
}

export interface RunLink { kind: string; id: string; label: string; route: string }

/* ── Is it due? ──────────────────────────────────────────────────────────── */

/**
 * How long a cadence waits, in hours.
 *
 * Hours rather than "the same time each day" on purpose: the cron fires every
 * five minutes and a wall-clock target would either need a timezone the
 * customer never gave us or would drift an hour twice a year. Twenty hours for
 * "daily" rather than twenty-four for the reason the content plays use the same
 * number — a tick that lands four minutes early must not push tomorrow's post
 * to the day after, and then the day after that.
 */
const CADENCE_HOURS: Record<string, number> = {
  hourly: 1,
  daily: 20,
  /* Daily on the days it may run; `allowedDays` does the rest. */
  weekdays: 20,
  weekly: 24 * 6.5,
  monthly: 24 * 29,
};

/**
 * The days of the week a cadence may run on, Sunday = 0.
 *
 * `weekdays` is its own cadence because it is the single most common answer to
 * "how often?" for a business account — nobody wants their Saturday feed to be
 * a post about office hours. `days` narrows a daily cadence further ("mon,wed,
 * fri" is three a week), and is what the wizard writes for "3 times a week".
 *
 * Read in UTC. The customer's own timezone is not something this table knows,
 * and the difference only matters within a few hours of midnight — where the
 * worst case is a Friday post landing early on Saturday for somebody far east.
 */
const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function allowedDays(cadence: string, days?: string): Set<number> | null {
  if (days && days.trim()) {
    const set = new Set(days.toLowerCase().split(/[\s,]+/).map(d => DAY_NAMES.indexOf(d.slice(0, 3))).filter(i => i >= 0));
    if (set.size) return set;
  }
  if (cadence === 'weekdays') return new Set([1, 2, 3, 4, 5]);
  return null;
}

export function cadenceDue(cadence: string, lastRunAt: string | null, now = Date.now(), days?: string): boolean {
  /* Never run: due. Anything else would mean switching an agent on and being
     told nothing happened, with no way to tell whether it was broken. That holds
     on a Saturday too — the first one is the proof it works. */
  if (!lastRunAt) return true;
  const then = Date.parse(lastRunAt);
  if (!Number.isFinite(then)) return true;
  const allowed = allowedDays(cadence, days);
  if (allowed && !allowed.has(new Date(now).getUTCDay())) return false;
  const hours = CADENCE_HOURS[cadence] ?? CADENCE_HOURS.daily;
  return now - then >= hours * 3_600_000;
}

/* ── Reading a source ────────────────────────────────────────────────────── */

/**
 * A YouTube channel, as a feed address.
 *
 * YouTube publishes an Atom feed per channel and always has, which means
 * watching a channel needs no API key, no quota and no OAuth — three things
 * that would each be a reason this feature could not ship. It is keyed on the
 * channel *id*, though, and what somebody pastes is usually a handle
 * (`youtube.com/@name`) or a video they happened to be watching.
 *
 * A handle cannot be turned into an id without asking YouTube, and this runs on
 * a cron with no browser to ask in. So a handle is refused *by name*, with the
 * one instruction that fixes it, rather than being accepted and then silently
 * producing nothing every morning.
 */
export function youtubeFeed(raw: string): { url: string; problem: string } {
  const s = raw.trim();
  if (!s) return { url: '', problem: 'No channel is set.' };
  if (/^UC[\w-]{20,24}$/.test(s)) return { url: `https://www.youtube.com/feeds/videos.xml?channel_id=${s}`, problem: '' };
  if (/youtube\.com\/feeds\/videos\.xml/.test(s)) return { url: s, problem: '' };

  const byId = s.match(/youtube\.com\/channel\/(UC[\w-]{20,24})/i);
  if (byId) return { url: `https://www.youtube.com/feeds/videos.xml?channel_id=${byId[1]}`, problem: '' };

  if (/youtube\.com\/@|youtu\.be\/|youtube\.com\/watch/i.test(s)) {
    return {
      url: '',
      problem: 'That is a handle or a video link, and the channel feed needs the channel ID. Open the channel, click any video, then "…more" under the description — the ID starts with UC.',
    };
  }
  return { url: '', problem: 'That does not look like a YouTube channel. Paste the channel ID, which starts with UC.' };
}

/**
 * Pull the items out of a feed, RSS or Atom.
 *
 * A regex rather than a parser because a Worker has no DOM and pulling in an
 * XML library to read four fields is a lot of bundle for a job this small. It
 * is deliberately forgiving: a feed missing a summary is an item with no
 * summary, not a feed that failed. The one thing it will not do is return an
 * item with no title and no link, because that is indistinguishable from
 * having misread the document entirely.
 */
export function parseFeed(xml: string): SourceItem[] {
  const out: SourceItem[] = [];
  const strip = (s: string) => s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    /* A tag becomes a space so `<b>a</b><i>b</i>` does not read as "ab" — which
       then leaves "March ." wherever the markup sat against punctuation. The
       space is taken back rather than not put there, because the alternative
       loses word boundaries everywhere to fix a full stop. */
    .replace(/ ([,.;:!?)\]])/g, '$1')
    .replace(/([(\[]) /g, '$1')
    .trim();
  const pick = (block: string, tag: string) => {
    const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
    return m ? strip(m[1]) : '';
  };

  const blocks = xml.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi) ?? [];
  for (const block of blocks.slice(0, 20)) {
    const title = pick(block, 'title');
    /* Atom puts the address in an attribute, RSS in the element. */
    const href = block.match(/<link[^>]*\shref=["']([^"']+)["']/i)?.[1] ?? '';
    const link = pick(block, 'link') || href;
    if (!title && !link) continue;
    out.push({
      title: title || link,
      link,
      summary: pick(block, 'description') || pick(block, 'summary')
        || pick(block, 'content') || pick(block, 'media:description'),
      published: pick(block, 'pubDate') || pick(block, 'published') || pick(block, 'updated'),
    });
  }
  return out;
}

/** Fetch a feed, with the same address rules as reading a site. */
async function fetchFeed(raw: string): Promise<{ items: SourceItem[]; problem: string }> {
  const problem = urlProblem(raw);
  if (problem) return { items: [], problem };
  let res: Response;
  try {
    res = await fetch(raw.trim(), {
      redirect: 'follow',
      headers: {
        'User-Agent': 'ProtectedCentral-FeedReader/1.0 (+https://protectedcentral.com)',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
      },
    });
  } catch (e) {
    return { items: [], problem: `That feed could not be reached: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!res.ok) return { items: [], problem: `That feed answered ${res.status}, so there was nothing to read.` };

  const text = (await res.text()).slice(0, 400_000);
  const items = parseFeed(text);
  if (!items.length) {
    return {
      items: [],
      problem: 'That address was reached but holds no feed items — check it is the feed address rather than the page it is on.',
    };
  }
  return { items, problem: '' };
}

/**
 * Only what is new.
 *
 * Without this, a daily agent rewrites the same top story every morning for a
 * week. Dates in feeds are unreliable enough that a missing or unparseable one
 * is treated as new rather than dropped — writing about something twice is a
 * nuisance, and silently never writing about anything is the failure.
 */
function sinceLast(items: SourceItem[], lastRunAt: string | null): SourceItem[] {
  if (!lastRunAt) return items;
  const cut = Date.parse(lastRunAt);
  if (!Number.isFinite(cut)) return items;
  return items.filter(it => {
    const at = Date.parse(it.published);
    return !Number.isFinite(at) || at > cut;
  });
}

/* ── The brand this agent writes as ──────────────────────────────────────── */

async function brandFor(env: Env, accountId: string, project: ProjectRow): Promise<Brand> {
  let ob: Record<string, string> = {};
  if (project.portfolio_id) {
    const row = await env.DB.prepare('SELECT profile FROM crm_portfolios WHERE id = ? AND account_id = ?')
      .bind(project.portfolio_id, accountId).first<{ profile: string }>();
    ob = parse<Record<string, string>>(row?.profile ?? '', {});
  }
  if (!ob.companyName) {
    ob = { ...parse<Record<string, string>>(await dataGet(env.DB, accountId, ONBOARDING_KEY), {}), ...ob };
  }
  return {
    companyName: ob.companyName ?? ob.businessName ?? '',
    industry: ob.industry ?? '',
    description: ob.description ?? ob.whatYouDo ?? '',
    products: ob.products ?? ob.services ?? '',
    audience: ob.audience ?? ob.idealCustomer ?? '',
    tone: ob.brandVoice ?? ob.tone ?? '',
    website: ob.website ?? '',
    objective: project.objective ?? '',
  };
}

/** Is there enough in the portfolio to write from at all? */
function portfolioThin(b: Brand): boolean {
  return !(b.companyName || b.description || b.products).trim();
}

/* ── Composing a post that is actually an image ──────────────────────────── */

/**
 * A headline and a caption, as a design the Social Creator can open.
 *
 * ── Why this is composed here rather than left as text ──
 *
 * A thin record — platform, caption, nothing else — normalises into a design
 * with no elements, which is a blank white square. Somebody who asked for daily
 * image posts and finds a gallery of empty squares has been given nothing,
 * however good the caption underneath is.
 *
 * So the headline is set on a gradient in the client's brand colour and the
 * whole thing is a real, editable canvas: every element unlocked, so the first
 * thing somebody does can be to drag it about.
 *
 * It composes rather than generates: no image model is involved and none is
 * claimed. What this makes is type on a colour, which is what most of these
 * posts are anyway — and unlike a generated photograph it never shows a
 * six-fingered plumber.
 */
export function designFromPost(
  post: { platform: string; headline: string; body: string; hashtags: string[]; badge?: string; cta?: string },
  opts: {
    id: string; brandColor: string; company: string; source: unknown; now: string;
    /**
     * Whether the customer said a finished post needs no further review.
     *
     * It is still a draft either way — nothing here publishes, and the Social
     * Creator has no connection to post through. The tag is what lets that
     * screen say "ready to publish" rather than "draft", which is the handoff
     * the customer agreed to: Autopilot makes it, they post it.
     */
    ready?: boolean;
    /**
     * The layout and colours the customer chose in the wizard, as the step's
     * config holds them. Absent for steps written before layouts existed,
     * which then draw exactly what they always drew. See lib/designLayouts.ts.
     */
    design?: Record<string, string>;
    /** A signed address for the client's logo, or '' to set the name instead. */
    logoSrc?: string;
    /** What the business does, so the design's photo is of its own trade. */
    industry?: string;
    description?: string;
  },
): Record<string, unknown> {
  const platform = ['instagram', 'facebook', 'linkedin', 'twitter', 'tiktok', 'youtube']
    .includes(post.platform) ? post.platform : 'instagram';
  const square = platform === 'instagram' || platform === 'facebook';
  const W = square ? 1080 : 1200;
  const H = square ? 1080 : 675;
  const cfg = opts.design ?? {};
  const c = (k: string) => String(cfg[k] ?? '').trim();
  const palette = paletteOf(c, opts.brandColor);
  const drawn = drawSocial(c('layout') || 'bold', W, H, palette, {
    headline: post.headline, company: opts.company, badge: (post.badge ?? '').trim().slice(0, 14), cta: (post.cta ?? '').trim().slice(0, 22),
  }, opts.logoSrc ?? '', opts.id);

  /* The design itself: a template, filled — what the Graphics Designer shows
     and exports. `elements` above stay as the plain fallback for any screen
     that predates templates. */
  const design = designForPost(post, {
    company: opts.company, primary: palette.bg, accent: palette.accent, secondary: palette.bg2, logo: opts.logoSrc ?? '',
    industry: opts.industry, description: opts.description,
  }, c('layout') || 'bold');

  return {
    id: opts.id,
    design,
    name: post.headline.slice(0, 60) || 'Untitled post',
    platform,
    aspectRatio: square ? '1:1' : '16:9',
    canvasWidth: W,
    canvasHeight: H,
    background: drawn.background,
    elements: drawn.elements,
    status: 'draft',
    /* The caption travels with the design rather than only on the image, so
       whatever posts it has the words to post. */
    caption: [post.body, (post.hashtags ?? []).join(' ')].filter(Boolean).join('\n\n'),
    content: post.body,
    hashtags: post.hashtags ?? [],
    tags: opts.ready ? ['autopilot', 'ready-to-publish'] : ['autopilot'],
    source: opts.source,
    createdAt: opts.now,
    updatedAt: opts.now,
  };
}

/**
 * The client's logo, as an address a saved post can carry.
 *
 * Not the data URL itself: a post is saved into the workspace's list of posts,
 * which keeps five hundred of them, and a logo copied into each would make that
 * list megabytes for one small picture.
 */
async function logoSrcFor(env: Env, accountId: string, project: ProjectRow): Promise<string> {
  if (!project.portfolio_id) return '';
  const row = await env.DB.prepare('SELECT profile FROM crm_portfolios WHERE id = ? AND account_id = ?')
    .bind(project.portfolio_id, accountId).first<{ profile: string }>().catch(() => null);
  const logo = String(parse<Record<string, unknown>>(row?.profile ?? '', {}).logoUrl ?? '');
  return logo ? logoAddress(env, project.portfolio_id, logo).catch(() => '') : '';
}

/* ── Carrying out one agent step ─────────────────────────────────────────── */

interface Produced {
  outcome: 'ok' | 'skipped' | 'failed';
  detail: string;
  link?: RunLink;
  /** What was read, hashed, for sources with no dates to compare. */
  hash?: string;
}

/** A short fingerprint of what a source said, whitespace-insensitive. */
async function fingerprint(text: string): Promise<string> {
  const norm = text.replace(/\s+/g, ' ').trim().toLowerCase();
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(norm));
  return [...new Uint8Array(buf)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** What this step read the last time it produced or skipped anything. */
async function lastHash(env: Env, workflowId: string, nodeId: string): Promise<string> {
  const row = await env.DB.prepare(
    `SELECT source_hash AS h FROM crm_agent_runs
     WHERE workflow_id = ? AND node_id = ? AND source_hash != '' AND outcome IN ('ok', 'skipped')
     ORDER BY created_at DESC LIMIT 1`,
  ).bind(workflowId, nodeId).first<{ h: string }>().catch(() => null);
  return row?.h ?? '';
}

async function push(env: Env, accountId: string, key: string, row: Record<string, unknown>): Promise<void> {
  const list = parse<Record<string, unknown>[]>(await dataGet(env.DB, accountId, key), []);
  list.unshift(row);
  await dataPut(env.DB, accountId, key, JSON.stringify(list.slice(0, 500)));
}

/**
 * One agent step, and the AI request it took given back when nothing came of
 * it (lib/ai.ts aiRefund): a writer that failed or a search no key could run
 * was not a request served, and a step retried on every tick of an outage
 * would otherwise spend the customer's month on nothing.
 */
async function runAgentNode(
  env: Env, accountId: string, project: ProjectRow, node: GraphNode, lastRunAt: string | null,
  workflowId: string, force = false,
): Promise<Produced> {
  const charge = { taken: false };
  const r = await runAgentNodeOnce(env, accountId, project, node, lastRunAt, workflowId, force, charge);
  if (charge.taken && r.outcome !== 'ok') await aiRefund(env, accountId);
  return r;
}

async function runAgentNodeOnce(
  env: Env, accountId: string, project: ProjectRow, node: GraphNode, lastRunAt: string | null,
  workflowId: string, force: boolean, charge: { taken: boolean },
): Promise<Produced> {
  const cfg = node.config ?? {};
  const c = (k: string) => String(cfg[k] ?? '').trim();

  /* The daily prospect finder is a step like this one on the board, but its
     work happens on every tick through the day (prospectFinderTick.ts), not
     once at the scheduled hour. Run now takes one real step; the schedule
     only reports how today is going. It needs no AI key. */
  if (c('produces') === 'prospects') return finderStepFor(env, accountId, project.id, workflowId, force);

  /* AI Video Studio's step runs when a recording is uploaded into the
     project (lib/video/pipeline.ts), never on a clock — "Run now" has nothing
     to run, and must not fall through to writing posts from the portfolio. */
  if (c('produces') === 'video_package' || c('source') === 'video') {
    return { outcome: 'skipped', detail: 'This step runs when a recording is uploaded to the business workspace in AI Video Studio — upload one there or from the Assets tab.' };
  }

  /* The plan's monthly allowance for what this step makes, asked before a
     source is read or the AI is: a month that is used up is a skipped step
     with the reason on it, not a failure and not a silent nothing. A step
     that makes several makes what still fits (lib/allowanceStore.ts). */
  const making = c('produces') || 'social';
  const meter = making === 'social' ? 'social_posts' as const : making === 'blog' ? 'blog_articles' as const : making === 'email_campaign' ? 'ai_emails' as const : null;
  let room = Infinity;
  if (meter) {
    const r = await roomFor(env, accountId, meter);
    if (r.refused) return { outcome: 'skipped', detail: `Nothing was written. ${r.refused.message}` };
    room = r.left;
  }

  /* The workspace's AI budget too (F-3): caps and the monthly AI requests,
     the same gate every browser-started AI call passes. */
  const aiNo = await aiBudget(env, accountId, meter ? { inside: 'made' } : {});
  if (aiNo) return { outcome: 'skipped', detail: `Nothing was written. ${aiNo}` };
  charge.taken = true;

  const apiKey = await loadAiKey(env, accountId);
  /* The workspace's key, the operator's, then the deployment's. None of the
     three is an operator problem, not something the customer can fix, so it is
     reported as one rather than as homework. */
  if (!apiKey) {
    return { outcome: 'failed', detail: 'Writing is unavailable on this installation at the moment, so nothing was written. This is on our side, not yours — it runs again on its schedule.' };
  }

  const brand = await brandFor(env, accountId, project);
  const now = nowIso();
  const source = {
    origin: 'autopilot', title: 'AI Autopilot', route: '/autopilot',
    projectId: project.id, projectName: project.name, at: now,
  };

  /* ── What it is writing from ── */
  let items: SourceItem[] = [];
  let hash = '';
  const kind = c('source') || 'portfolio';
  /* Said after what was made, when it was made some other way than asked. */
  let fallbackNote = '';
  let topicOverride = '';
  /* The project's 12-month plan, when it has one: this month's theme steers
     what is written from the portfolio (lib/marketingYear.ts). */
  const month = monthThemeOf(c('monthPlan'));

  if (kind === 'portfolio') {
    if (portfolioThin(brand)) {
      return {
        outcome: 'failed',
        detail: 'The client’s portfolio has nothing in it yet, so there was nothing to write from. Fill in what they do and who buys it, and this runs on the next tick.',
      };
    }
  } else if (kind === 'website') {
    /*
     * A page, read as it stands today.
     *
     * No dates to go on, so "new" means "changed since last time", decided by
     * a fingerprint of the words. The same page two mornings running is
     * skipped, not rewritten — the alternative is a daily post saying the
     * same thing about an "About us" page for as long as anybody lets it run.
     */
    const url = c('sourceUrl');
    if (!url) return { outcome: 'failed', detail: 'No web address is set.' };
    const page = await readSite(url);
    if (!page.ok) return { outcome: 'failed', detail: page.error || 'That page could not be read.' };
    if (page.text.trim().length < 80) {
      return { outcome: 'failed', detail: 'That page had almost no readable words on it — it may be built in a way that needs a browser to show anything.' };
    }
    hash = await fingerprint(page.text);
    if (!force && hash === await lastHash(env, workflowId, node.id)) {
      return { outcome: 'skipped', detail: 'The page has not changed since it last ran, so there was nothing new to write about.', hash };
    }
    items = [{ title: page.title || url, link: page.url || url, summary: page.text.slice(0, 3000), published: '' }];
  } else if (kind === 'web') {
    /*
     * A question, researched with Google Search.
     *
     * Grounded, so the answer comes from pages found today rather than from
     * what the model remembers — and a search that returns no sources is
     * treated as a failure, because that is the model answering from memory.
     * The same results as last time are skipped, like an unchanged page.
     */
    const question = c('sourcePrompt');
    if (question.length < 6) return { outcome: 'failed', detail: 'No question is set for the search.' };
    const found = await researchWeb(apiKey, question, 5, { module: 'autopilot-research', accountId });
    /*
     * Research that gave nothing to write from. Only `busy` (every key spent)
     * used to fall back, so a search answered with no sources — the model
     * not grounding, or the provider refusing the search tool for its own
     * reason — failed the step outright, and the wizard's "first article" on
     * included AI read "Not made yet" (AppSumo review, 2026-11). A customer
     * on the included AI is owed the article: written from the business
     * profile around the same question, and said to be that, so nobody takes
     * it for this week's research. The next run searches again.
     *
     * A scheduled run whose search worked and found nothing new still skips:
     * a weekly article restating the profile because the news was quiet is
     * not what was asked for. "Run now" and the wizard's first article
     * (`force`) write it anyway — the button is for seeing it work.
     */
    const nothingFound = found.ok && !found.findings.length;
    if ((!found.ok || (nothingFound && force)) && !portfolioThin(brand)) {
      fallbackNote = found.busy
        ? ' Web research was not available this time, so it was written from the business profile around your topic instead — the next run searches again.'
        : nothingFound
          ? ' The web search found nothing recent on your topic, so it was written from the business profile around it instead — the next run searches again.'
          : ' The web search did not return pages it could be checked against this time, so it was written from the business profile around your topic instead — the next run searches again.';
      topicOverride = question;
    } else if (!found.ok) return { outcome: 'failed', detail: found.error };
    else {
      if (!found.findings.length) {
        return { outcome: 'skipped', detail: 'The search found nothing new worth writing about.' };
      }
      hash = await fingerprint(found.findings.map(f => f.title).sort().join('|'));
      if (!force && hash === await lastHash(env, workflowId, node.id)) {
        return { outcome: 'skipped', detail: `Nothing new since last time \u2014 the same ${found.findings.length} results came back.`, hash };
      }
      items = found.findings.map(f => ({
        title: f.title, summary: f.summary,
        /* The model's link when it gave one, otherwise the first page Google
           says it used — so every post can be traced to a source. */
        link: f.link || found.sources[0]?.uri || '',
        published: '',
      }));
    }
  } else if (kind === 'rss' || kind === 'youtube') {
    const raw = c('sourceUrl');
    const resolved = kind === 'youtube' ? youtubeFeed(raw) : { url: raw, problem: raw ? '' : 'No feed address is set.' };
    if (resolved.problem) return { outcome: 'failed', detail: resolved.problem };

    const fed = await fetchFeed(resolved.url);
    if (fed.problem) return { outcome: 'failed', detail: fed.problem };

    items = sinceLast(fed.items, lastRunAt);
    if (!items.length) {
      /* Not a failure and not an achievement. Most mornings a feed has nothing
         new, and saying "done" would put a tick against having read an empty
         page. */
      return { outcome: 'skipped', detail: `Nothing new in that feed since it last ran — ${fed.items.length} item${fed.items.length === 1 ? '' : 's'} there, all seen before.` };
    }
  } else {
    return { outcome: 'failed', detail: `"${kind}" is not a source this version can read.` };
  }

  /* ── What it is producing ── */
  const produces = c('produces') || 'social';

  if (produces === 'social') {
    const asked = Math.min(Math.max(Number(c('count')) || 1, 1), 6);
    const count = Math.min(asked, room);
    const layout = c('layout');
    const r = await writeImagePosts(apiKey, brand, {
      count, platform: c('platform') || 'instagram', items, style: c('style'),
      /* Research that fell back writes around the question asked (above). */
      theme: !items.length ? (topicOverride || (month ? `${month.theme} — ${month.focus}` : undefined)) : undefined,
      /* Only the offer layout has a badge and a button to fill. */
      offer: layout === 'offer',
    });
    const posts = (r.value?.posts ?? []).filter(p => (p.headline ?? '').trim());
    if (!r.ok || !posts.length) {
      return { outcome: 'failed', detail: r.error || 'Nothing usable came back from the writer.' };
    }
    const brandColor = c('brandColor') || '#5b7cfa';
    const logoSrc = c('logo') === 'on' ? await logoSrcFor(env, accountId, project) : '';
    let first = '';
    for (const p of posts.slice(0, count)) {
      const id = `sp-${crypto.randomUUID()}`;
      if (!first) first = id;
      await push(env, accountId, SOCIAL_KEY, designFromPost(p, {
        id, brandColor, company: brand.companyName, source, now, ready: c('handoff') === 'ready',
        design: cfg as Record<string, string>, logoSrc, industry: brand.industry, description: brand.description,
      }));
      await record(env, accountId, 'social_posts', id);
    }
    const made = Math.min(posts.length, count);
    return {
      outcome: 'ok',
      detail: `Made ${made} post${made === 1 ? '' : 's'}${items.length ? ` from ${items.length} new item${items.length === 1 ? '' : 's'}` : month && !topicOverride ? ` for this month's theme, “${month.theme}”` : ''}. Every one is a draft — nothing is scheduled until you say so.${count < asked ? ` ${asked} were asked for; this month’s allowance had room for ${count}.` : ''}${fallbackNote}`,
      link: { kind: 'social-post', id: first, label: posts[0].headline.slice(0, 60), route: '/social-creator' },
      hash,
    };
  }

  if (produces === 'blog') {
    const topic = items.length ? `${items[0].title}. ${items[0].summary.slice(0, 400)}`
      : topicOverride || [c('topic'), month ? `This month's theme: ${month.theme} — ${month.focus}` : ''].filter(Boolean).join('. ');
    const r = await writeBlogPost(apiKey, brand, topic, c('format'));
    if (!r.ok || !r.value?.title) return { outcome: 'failed', detail: r.error || 'Nothing usable came back from the writer.' };
    const v = r.value;
    const id = `bp-${crypto.randomUUID()}`;
    /* Pictures never fail the post: illustratePost returns the body untouched
       and says why when Openverse is down or finds nothing. */
    const pics = await illustratePost(env, v);
    await push(env, accountId, BLOG_KEY, {
      id, title: v.title, slug: v.slug, excerpt: v.excerpt, body: pics.body,
      metaDescription: String(v.metaDescription ?? '').trim().slice(0, 170), images: pics.images,
      keywords: v.keywords ?? [], status: 'draft', source, createdAt: now,
    });
    await record(env, accountId, 'blog_articles', id);
    return {
      outcome: 'ok',
      detail: `Drafted "${v.title}". Read it before it goes anywhere.${picturesDetail(pics)}${fallbackNote}`,
      link: { kind: 'blog-post', id, label: v.title.slice(0, 60), route: '/blog-automation' },
      hash,
    };
  }

  if (produces === 'email_campaign') {
    const asked = Math.min(Math.max(Number(c('campaignSteps')) || 7, 2), 52);
    /* What the month's allowance still has room for. A campaign is at least
       two emails; with room for fewer it is skipped, by name. */
    const total = Math.min(asked, room);
    if (total < 2) return { outcome: 'skipped', detail: `Nothing was written: a campaign needs at least two emails and this month’s allowance of emails written by AI Autopilot has room for ${total}. It starts again on the 1st, or a larger plan raises it.` };
    const everyDays = Math.min(Math.max(Number(c('everyDays')) || 7, 1), 30);
    const theme = c('topic') || (items.length ? items[0].title : '') || topicOverride || (month ? `${month.theme} — ${month.focus}` : '');

    /* Written a batch at a time. A model asked for fifty-two in one reply
       returns a dozen good ones and then repeats itself, and often enough JSON
       that does not close — so a failed batch leaves the ones before it
       standing rather than losing the lot. */
    const steps: { day: number; subject: string; body: string }[] = [];
    let name = '';
    let stopped = '';
    for (let from = 0; from < total; from += BATCH) {
      const count = Math.min(BATCH, total - from);
      const r = await writeSequenceBatch(apiKey, brand, { from, count, total, everyDays, theme, items });
      if (!r.ok || !r.value?.steps?.length) { stopped = r.error || 'the writer returned nothing usable'; break; }
      if (!name) name = r.value.name || '';
      for (const [i, st] of r.value.steps.entries()) {
        if (!String(st.subject ?? '').trim() || !String(st.body ?? '').trim()) continue;
        steps.push({ day: (from + i) * everyDays, subject: String(st.subject), body: String(st.body) });
      }
    }
    if (!steps.length) return { outcome: 'failed', detail: stopped || 'Nothing usable came back from the writer.' };
    /* A batch can come back longer than asked; what is kept is what is counted. */
    steps.splice(total);

    const id = `seq-${crypto.randomUUID()}`;
    await push(env, accountId, SEQ_KEY, {
      id,
      name: (name || `${total}-email campaign`).slice(0, 90),
      /* A draft, unlike Autopilot's own first follow-up. That one is filed
         active because an enrolment play needs somewhere to put people and the
         play itself asks before it sends. This is a campaign somebody asked an
         agent to write, nobody has read it, and it may be fifty-two emails
         long — it waits. */
      status: 'draft',
      source,
      createdAt: now,
      steps: steps.map(st => ({
        id: `st-${crypto.randomUUID()}`,
        day: Math.min(st.day, 400),
        waitUnit: 'days',
        subject: st.subject.slice(0, 200),
        body: st.body.slice(0, 8000),
        channel: 'email',
      })),
    });
    await record(env, accountId, 'ai_emails', id, steps.length);
    return {
      outcome: 'ok',
      detail: (steps.length < total
        ? `Wrote ${steps.length} of the ${total} emails${stopped ? ` — it stopped because ${stopped}` : ''}. The ones it did write are there and readable; run it again to finish the rest.`
        : `Wrote all ${steps.length} emails, one every ${everyDays} days. Nobody is enrolled — read them first.`)
        + (total < asked ? ` ${asked} were asked for; this month’s allowance of emails written by AI Autopilot had room for ${total}.` : '') + fallbackNote,
      link: { kind: 'sequence', id, label: (name || 'Campaign').slice(0, 60), route: '/marketing?tab=sequences' },
      hash,
    };
  }

  return { outcome: 'failed', detail: `"${produces}" is not something this version can produce.` };
}

/* ── The pass ────────────────────────────────────────────────────────────── */

/**
 * Run every scheduled workflow that is due.
 *
 * Only `active` ones, and only the agent steps in them. A scheduled graph may
 * well contain send steps somebody dragged in — those belong to the contact
 * engine and there is no contact here, so they are stepped over and named in
 * the run detail rather than being run against nobody.
 */
export async function runProjectAgents(env: Env): Promise<AgentReport> {
  const report: AgentReport = { ran: 0, produced: 0, skipped: 0, failed: 0 };

  /*
   * Only the rows that could possibly be due.
   *
   * Without the date test this read every active workflow in the install on
   * every one of the 288 daily ticks, parsed each graph, and threw almost all
   * of them away because `cadenceDue` said no. The shortest cadence is hourly,
   * so anything that ran within the hour cannot be due and the database can
   * skip it against the same index it already keeps. `cadenceDue` is still the
   * decision — this only avoids reading rows it is certain to refuse.
   */
  const earliest = new Date(Date.now() - CADENCE_HOURS.hourly * 3_600_000).toISOString();
  /*
   * Scheduled workflows only, chosen in SQL (F-2), and paged.
   *
   * Every active workflow used to be read and the non-schedule ones skipped
   * here — without a stamp, so 200 "tag added" workflows (never run by this
   * loop, so never stamped) filled the LIMIT on every tick and a due schedule
   * behind them never ran. And a page of schedules not yet due (weekly ones
   * that ran yesterday) could crowd out a due one the same way, so the loop
   * reads further pages until its budget is spent.
   */
  const page = (offset: number) => env.DB.prepare(
    `SELECT id, account_id, project_id, name, nodes, last_run_at
     FROM crm_project_workflows
     WHERE status = 'active' AND (last_run_at IS NULL OR last_run_at < ?)
       AND json_valid(nodes) AND EXISTS (
         SELECT 1 FROM json_each(nodes) n
          WHERE json_extract(n.value, '$.type') = 'trigger' AND json_extract(n.value, '$.config.event') = 'schedule')
     ORDER BY last_run_at IS NOT NULL, last_run_at, id LIMIT 200 OFFSET ?`,
  ).bind(earliest, offset).all<WorkflowRow>();

  let budget = MAX_AGENTS_PER_TICK;
  const rows: WorkflowRow[] = [];
  for (let p = 0; p < 5; p++) {
    const { results } = await page(p * 200);
    rows.push(...(results ?? []));
    /* Enough candidates that are actually due, or nothing more to read. */
    const due = rows.filter(wf => {
      const t = parse<GraphNode[]>(wf.nodes, []).find(n => n.type === 'trigger');
      return cadenceDue(String(t?.config?.cadence ?? 'daily'), wf.last_run_at, Date.now(), String(t?.config?.days ?? ''));
    }).length;
    if ((results ?? []).length < 200 || due >= budget) break;
  }

  for (const wf of rows) {
    if (budget <= 0) break;
    const nodes = parse<GraphNode[]>(wf.nodes, []);
    const trigger = nodes.find(n => n.type === 'trigger');
    if (String(trigger?.config?.event ?? '') !== 'schedule') continue;

    const cadence = String(trigger?.config?.cadence ?? 'daily');
    if (!cadenceDue(cadence, wf.last_run_at, Date.now(), String(trigger?.config?.days ?? ''))) continue;

    const agents = nodes.filter(n => n.type === 'ai');
    if (!agents.length) {
      /* Stamped anyway, so a graph with nothing to do is not reconsidered every
         five minutes for the rest of its life. */
      await env.DB.prepare('UPDATE crm_project_workflows SET last_run_at = ? WHERE id = ?')
        .bind(nowIso(), wf.id).run();
      continue;
    }

    const project = await env.DB.prepare(
      'SELECT id, name, portfolio_id, objective FROM crm_projects WHERE id = ? AND account_id = ?',
    ).bind(wf.project_id, wf.account_id).first<ProjectRow>();
    if (!project) continue;

    budget -= 1;
    report.ran += 1;

    for (const node of agents) {
      let outcome: Produced;
      try {
        outcome = await runAgentNode(env, wf.account_id, project, node, wf.last_run_at, wf.id);
      } catch (e) {
        /* A thrown agent must not take the tick down with it — the next
           workspace's agents have nothing to do with this one's feed. */
        outcome = { outcome: 'failed', detail: e instanceof Error ? e.message : String(e) };
      }
      await recordAgentRun(env, {
        accountId: wf.account_id, projectId: wf.project_id, workflowId: wf.id,
        nodeId: node.id, produces: String(node.config?.produces ?? ''), ...outcome,
      });
      if (outcome.outcome === 'ok') report.produced += 1;
      else if (outcome.outcome === 'skipped') report.skipped += 1;
      else report.failed += 1;
    }

    await env.DB.prepare('UPDATE crm_project_workflows SET last_run_at = ? WHERE id = ?')
      .bind(nowIso(), wf.id).run();
  }

  return report;
}

/** One line of history, and the link to what it made. */
export async function recordAgentRun(env: Env, r: {
  accountId: string; projectId: string; workflowId: string; nodeId: string;
  produces: string; outcome: string; detail: string; link?: RunLink; hash?: string;
}): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO crm_agent_runs (id, account_id, project_id, workflow_id, node_id, produces, outcome, detail, link, source_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      `ar-${crypto.randomUUID()}`, r.accountId, r.projectId, r.workflowId, r.nodeId,
      r.produces, r.outcome, r.detail.slice(0, 1000),
      r.link ? JSON.stringify(r.link) : null, r.hash ?? '', nowIso(),
    ).run();
  } catch { /* history only: losing a line must not lose the work it describes */ }
}

/** Keep the history readable rather than unbounded. */
export async function pruneAgentRuns(env: Env): Promise<void> {
  try {
    await env.DB.prepare(
      `DELETE FROM crm_agent_runs WHERE id NOT IN (
         SELECT id FROM crm_agent_runs ORDER BY created_at DESC LIMIT 5000)`,
    ).run();
  } catch { /* housekeeping only */ }
}

async function finderStepFor(env: Env, accountId: string, projectId: string, workflowId: string, force: boolean): Promise<Produced> {
  const row = await env.DB.prepare('SELECT id FROM crm_prospect_finders WHERE account_id = ? AND project_id = ? AND workflow_id = ?')
    .bind(accountId, projectId, workflowId).first<{ id: string }>().catch(() => null);
  const f = row ? await loadFinder(env, row.id, accountId) : null;
  if (!f) return { outcome: 'failed', detail: 'This workflow has no prospect finder behind it — set one up on the business workspace\'s Prospects tab.' };
  if (!force) {
    return { outcome: 'ok', detail: `Finds through the day: ${f.day_added} added today of ${f.per_day}.`, link: { kind: 'prospects', id: f.id, label: 'Prospects', route: `/autopilot?project=${encodeURIComponent(projectId)}&tab=prospects` } };
  }
  const r = await stepFinder(env, f);
  return {
    outcome: r.ran ? 'ok' : 'skipped', detail: r.detail || 'Nothing to do right now.',
    link: { kind: 'prospects', id: f.id, label: 'Prospects', route: `/autopilot?project=${encodeURIComponent(projectId)}&tab=prospects` },
  };
}

/** One agent step, run now because somebody pressed the button. */
export async function runAgentOnce(
  env: Env, accountId: string, projectId: string, workflowId: string, nodeId: string,
): Promise<Produced & { ok: boolean }> {
  const wf = await env.DB.prepare(
    `SELECT id, account_id, project_id, name, nodes, last_run_at FROM crm_project_workflows
     WHERE id = ? AND account_id = ? AND project_id = ?`,
  ).bind(workflowId, accountId, projectId).first<WorkflowRow>();
  if (!wf) return { ok: false, outcome: 'failed', detail: 'That workflow could not be found.' };

  const node = parse<GraphNode[]>(wf.nodes, []).find(n => n.id === nodeId && n.type === 'ai');
  if (!node) return { ok: false, outcome: 'failed', detail: 'That step is not an AI agent.' };

  const project = await env.DB.prepare(
    'SELECT id, name, portfolio_id, objective FROM crm_projects WHERE id = ? AND account_id = ?',
  ).bind(projectId, accountId).first<ProjectRow>();
  if (!project) return { ok: false, outcome: 'failed', detail: 'That business workspace could not be found.' };

  let out: Produced;
  try {
    /* `null` rather than the workflow's stamp: somebody pressing Run now wants
       to see it work, and filtering a feed to "since the last run" would
       usually hand them "nothing new" — true, and not what the button is for. */
    out = await runAgentNode(env, accountId, project, node, null, workflowId, true);
  } catch (e) {
    out = { outcome: 'failed', detail: e instanceof Error ? e.message : String(e) };
  }
  await recordAgentRun(env, {
    accountId, projectId, workflowId, nodeId,
    produces: String(node.config?.produces ?? ''), ...out,
  });
  return { ok: out.outcome === 'ok', ...out };
}

/* ── A recording, written up for the other channels ──────────────────────── */

export interface RepurposeWant { posts: number; blog: boolean; email: boolean; platform?: string }
export interface RepurposeResult { links: RunLink[]; notes: string[] }

/**
 * AI Video Studio's "Repurpose": the recording's own words become drafts in
 * the modules that publish them — image posts in Social Creator, an article
 * in the Blog, a short email campaign in Campaigns — through the same writers
 * the scheduled agents use, so they read and behave like everything else
 * there. Everything is a draft; nothing is scheduled or sent.
 */
export async function repurposeRecording(
  env: Env, accountId: string,
  rec: { title: string; text: string; videoProjectId: string; autopilotProjectId?: string | null },
  want: RepurposeWant,
): Promise<RepurposeResult> {
  const aiNo = await aiBudget(env, accountId, { inside: 'made' });
  if (aiNo) return { links: [], notes: [`Nothing was written. ${aiNo}`] };
  const apiKey = await loadAiKey(env, accountId);
  if (!apiKey) return { links: [], notes: ['Writing is unavailable on this installation at the moment, so nothing was written.'] };
  let project: ProjectRow = { id: '', name: '', portfolio_id: '', objective: '' };
  if (rec.autopilotProjectId) {
    const row = await env.DB.prepare('SELECT id, name, portfolio_id, objective FROM crm_projects WHERE id = ? AND account_id = ?')
      .bind(rec.autopilotProjectId, accountId).first<ProjectRow>();
    if (row) project = row;
  }
  if (!project.portfolio_id) {
    const pf = await env.DB.prepare('SELECT id FROM crm_portfolios WHERE account_id = ? ORDER BY created_at LIMIT 1').bind(accountId).first<{ id: string }>();
    if (pf) project = { ...project, portfolio_id: pf.id };
  }
  const brand = await brandFor(env, accountId, project);
  const now = nowIso();
  const source = { origin: 'video-studio', title: 'AI Video Studio', route: `/video-studio/${rec.videoProjectId}`, projectId: project.id, projectName: project.name, at: now };
  const items: SourceItem[] = [{ title: rec.title, link: '', summary: rec.text.slice(0, 6000), published: now }];
  const links: RunLink[] = [];
  const notes: string[] = [];

  /* Each kind of draft draws on the plan's monthly allowance for it, and is
     written only while there is room (lib/allowanceStore.ts). */
  const postRoom = want.posts > 0 ? await roomFor(env, accountId, 'social_posts') : null;
  if (postRoom?.refused) notes.push(`Posts: ${postRoom.refused.message}`);
  else if (want.posts > 0) {
    const n = Math.min(6, want.posts, postRoom?.left ?? Infinity);
    const r = await writeImagePosts(apiKey, brand, { count: n, platform: want.platform || 'instagram', items });
    const posts = (r.value?.posts ?? []).filter(p => (p.headline ?? '').trim()).slice(0, n);
    if (posts.length) {
      let first = '';
      for (const p of posts) {
        const id = `sp-${crypto.randomUUID()}`;
        if (!first) first = id;
        await push(env, accountId, SOCIAL_KEY, designFromPost(p, { id, brandColor: '#5b46e5', company: brand.companyName, source, now, ready: false, design: {}, logoSrc: '', industry: brand.industry, description: brand.description }));
        await record(env, accountId, 'social_posts', id);
      }
      links.push({ kind: 'social-post', id: first, label: `${posts.length} post${posts.length === 1 ? '' : 's'} from “${rec.title.slice(0, 40)}”`, route: '/social-creator' });
      if (n < want.posts) notes.push(`Posts: ${want.posts} were asked for; this month’s allowance had room for ${n}.`);
    } else notes.push(`Posts: ${r.error || 'nothing usable came back from the writer'}.`);
  }
  const blogRoom = want.blog ? await roomFor(env, accountId, 'blog_articles') : null;
  if (blogRoom?.refused) notes.push(`Blog: ${blogRoom.refused.message}`);
  else if (want.blog) {
    const r = await writeBlogPost(apiKey, brand, `${rec.title}. ${rec.text.slice(0, 2500)}`, '');
    if (r.ok && r.value?.title) {
      const v = r.value;
      const id = `bp-${crypto.randomUUID()}`;
      const pics = await illustratePost(env, v);
      await push(env, accountId, BLOG_KEY, {
        id, title: v.title, slug: v.slug, excerpt: v.excerpt, body: pics.body,
        metaDescription: String(v.metaDescription ?? '').trim().slice(0, 170), images: pics.images,
        keywords: v.keywords ?? [], status: 'draft', source, createdAt: now,
      });
      await record(env, accountId, 'blog_articles', id);
      links.push({ kind: 'blog-post', id, label: v.title.slice(0, 60), route: '/blog-automation' });
      if (pics.note) notes.push(`Blog: ${pics.note}`);
    } else notes.push(`Blog: ${r.error || 'nothing usable came back from the writer'}.`);
  }
  const mailRoom = want.email ? await roomFor(env, accountId, 'ai_emails') : null;
  if (mailRoom && !mailRoom.refused && mailRoom.left < 2) notes.push('Emails: a campaign needs at least two emails and this month’s allowance has room for fewer.');
  else if (mailRoom?.refused) notes.push(`Emails: ${mailRoom.refused.message}`);
  else if (want.email) {
    const n = Math.min(3, mailRoom?.left ?? Infinity);
    const r = await writeSequenceBatch(apiKey, brand, { from: 0, count: n, total: n, everyDays: 3, theme: rec.title, items });
    const steps = (r.value?.steps ?? []).filter(st => String(st.subject ?? '').trim() && String(st.body ?? '').trim()).slice(0, n);
    if (steps.length) {
      const id = `seq-${crypto.randomUUID()}`;
      await push(env, accountId, SEQ_KEY, {
        id, name: (r.value?.name || `Emails from “${rec.title}”`).slice(0, 90), status: 'draft', source, createdAt: now,
        steps: steps.map((st, i) => ({ id: `st-${crypto.randomUUID()}`, day: i * 3, waitUnit: 'days', subject: String(st.subject).slice(0, 200), body: String(st.body).slice(0, 8000), channel: 'email' })),
      });
      await record(env, accountId, 'ai_emails', id, steps.length);
      links.push({ kind: 'sequence', id, label: (r.value?.name || 'Emails').slice(0, 60), route: '/marketing?tab=sequences' });
    } else notes.push(`Emails: ${r.error || 'nothing usable came back from the writer'}.`);
  }
  return { links, notes };
}
