/**
 * Blog Automation — the shapes.
 *
 * The module exists for one measurable thing: getting the customer's own site
 * ranking. Everything here is arranged around that, which is why the profile a
 * portfolio produces is not just "how do they write" but "what do they sell, to
 * whom, which pages have to rank, and what would someone type into Google to
 * find them". A blog that sounds right and ranks for nothing has failed.
 */

/* ── What the user gives us ── */

export type PortfolioKind = 'text' | 'file' | 'url' | 'site-page';

export interface PortfolioItem {
  id: string;
  kind: PortfolioKind;
  /** What to call it in the UI — a filename, a page name, a URL, or a snippet label. */
  label: string;
  /** The readable text this item contributed. */
  text: string;
  /** For `url` and `site-page`: where it lives, so a post can link to it. */
  url?: string;
  /** For `site-page`: the Website record it came from. */
  websiteId?: string;
  addedAt: string;
}

/* ── What we distil ── */

export type SearchIntent =
  /** "how do I…", "what is…" — the top of the funnel, where blogs win. */
  | 'informational'
  /** "best…", "X vs Y", "review" — comparing before buying. */
  | 'commercial'
  /** "buy", "pricing", "near me" — ready to act; usually a money page, not a post. */
  | 'transactional'
  /** The brand's own name. */
  | 'navigational';

export interface Keyword {
  term: string;
  intent: SearchIntent;
  /**
   * 0–100, how hard this looks to rank for *from what we can see* — length,
   * specificity and how commercial it is. It is a heuristic, not a search-volume
   * figure, and the UI says so rather than implying we queried Google.
   */
  difficulty: number;
  /** How often the portfolio itself talks about this. Evidence it is really theirs. */
  weight: number;
}

/**
 * A pillar plus the long-tail terms that support it.
 *
 * Clusters are the unit the planner will schedule against: one authoritative
 * pillar post and several supporting posts that link up to it, which is what
 * actually builds topical authority rather than a scatter of unrelated articles.
 */
export interface TopicCluster {
  id: string;
  pillar: string;
  keywords: Keyword[];
  /** The money page this cluster should send its link equity to. */
  targetPageId?: string;
}

/** A page that has to rank — a service, a product, the thing that earns. */
export interface MoneyPage {
  id: string;
  title: string;
  url: string;
  /** What it is for, in the user's words, so posts link to it in context. */
  purpose: string;
  /** The one term this page itself is trying to own. */
  primaryKeyword: string;
  websiteId?: string;
}

export interface VoiceProfile {
  /** Two or three words: "plain, direct, warm". */
  tone: string;
  /** Rough reading age, so posts match the audience rather than the writer. */
  readingLevel: 'plain' | 'standard' | 'technical';
  averageSentenceWords: number;
  /** Phrases the business actually uses, kept so posts sound like them. */
  signaturePhrases: string[];
  /** Words to keep out — jargon they avoid, or competitor names. */
  avoid: string[];
  /** First person plural, second person, and so on. */
  person: 'we' | 'i' | 'neutral';
}

export interface SeoProfile {
  /** What the business sells, in one sentence. */
  offering: string;
  /** Who it sells to. */
  audience: string;
  /** Where it sells — blank when it is not a local business. */
  location: string;
  /** Terms a competitor owns that are worth going after. */
  competitorTerms: string[];
}

export type ProfileSource = 'ai' | 'heuristic';

/**
 * One project's brain: everything later parts read from.
 *
 * `edited` records that a human has corrected it, so a regeneration never
 * silently overwrites their judgement.
 */
export interface BlogProject {
  id: string;
  name: string;
  /** The site whose ranking this project exists to improve. */
  websiteId?: string;
  domain: string;
  portfolio: PortfolioItem[];
  voice: VoiceProfile;
  seo: SeoProfile;
  clusters: TopicCluster[];
  moneyPages: MoneyPage[];
  /** Whether the profile came from the model or from reading the text. */
  profileSource: ProfileSource;
  /** Set when the AI was tried and failed, so the UI can say what happened. */
  profileNote?: string;
  edited: boolean;
  createdAt: string;
  updatedAt: string;
}

/** How complete a project is — shown as a checklist, not a percentage alone. */
export interface Readiness {
  hasPortfolio: boolean;
  hasOffering: boolean;
  hasMoneyPage: boolean;
  hasClusters: boolean;
  hasDomain: boolean;
  percent: number;
  /** The single next thing worth doing. */
  next: string;
}

/* ── The month plan ── */

export type PostStatus = 'planned' | 'written' | 'published' | 'skipped';

/** Pillars anchor a cluster; supporting posts link up to the pillar. */
export type PostRole = 'pillar' | 'supporting';

export interface PlannedPost {
  id: string;
  clusterId: string;
  /**
   * The one term this post is trying to own.
   *
   * Never shared with another post in the plan. Two posts chasing the same
   * phrase compete with each other in the index — Google picks one and the
   * other's links are wasted — which is the single most common way a content
   * plan quietly fails.
   */
  primaryKeyword: string;
  secondaryKeywords: string[];
  title: string;
  /** The line the post argues, so the writer in Part 3 has a point of view. */
  angle: string;
  outline: string[];
  role: PostRole;
  targetWords: number;
  /** The page this post should send its link equity to. */
  moneyPageId?: string;
  /** Owner-timezone calendar date, YYYY-MM-DD. */
  date: string;
  /** Owner-timezone wall-clock time, 24h HH:MM. */
  time: string;
  status: PostStatus;
  /** Set when a human changed it, so a regenerate cannot silently overwrite. */
  edited?: boolean;
  /** Written in Part 3. Absent until then. */
  article?: Article;
  /** Keyed by target id. Written in Part 5. */
  published?: PublishRecordMap;
}

export interface PlanOptions {
  /** YYYY-MM. */
  month: string;
  /** Posts per week. */
  cadence: number;
  /** Days of the week to publish on, 0 = Sunday. */
  weekdays: number[];
  /** 24h HH:MM. */
  time: string;
}

export interface MonthPlan {
  id: string;
  projectId: string;
  options: PlanOptions;
  posts: PlannedPost[];
  status: 'draft' | 'approved';
  approvedAt?: string;
  approvedBy?: string;
  /** Set when the AI was tried and failed, so the UI can explain the downgrade. */
  note?: string;
  planSource: ProfileSource;
  createdAt: string;
  updatedAt: string;
}

/** What a plan is worth, checked rather than asserted. */
export interface PlanAudit {
  posts: number;
  /** Distinct primary keywords — must equal `posts`, or something is cannibalising. */
  distinctKeywords: number;
  cannibalised: string[];
  /** Clusters whose pillar is scheduled after one of its supporting posts. */
  pillarsOutOfOrder: string[];
  /** Posts with nowhere to send a link. */
  withoutMoneyPage: number;
  /** How winnable the plan is overall — the mean estimated difficulty. */
  averageDifficulty: number;
  clustersCovered: number;
}

/* ── The written article ── */

export interface SeoCheck {
  id: string;
  label: string;
  ok: boolean;
  /** What was actually found — the number, the string, the count. */
  detail: string;
  /** Why it matters, so a failing check teaches rather than nags. */
  why: string;
}

export interface ArticleSeo {
  /** ≤ 60 characters or Google truncates it in the result. */
  metaTitle: string;
  /** ≤ 155 characters, same reason. */
  metaDescription: string;
  slug: string;
  words: number;
  readingMinutes: number;
  /** Percent of body words that are the primary keyword. */
  density: number;
  internalLinks: number;
  headings: number;
  checks: SeoCheck[];
}

/* ── Images ── */

export type ImageRole = 'cover' | 'inline';
export type ImageSource = 'generated' | 'uploaded';

export interface ArticleImage {
  id: string;
  role: ImageRole;
  /** A JPEG data URL. Sized for storage — these sit in localStorage. */
  dataUrl: string;
  /**
   * Never optional and never empty.
   *
   * An image with no alt text is invisible to a screen reader and worth nothing
   * to a search engine, and this module exists to make pages rank. It is
   * generated with the image and editable afterwards, but it always exists.
   */
  alt: string;
  width: number;
  height: number;
  bytes: number;
  /** Which card design produced it. Absent for an upload. */
  template?: string;
  source: ImageSource;
  /** For an inline image: the heading it was placed under. */
  anchor?: string;
  createdAt: string;
}

export interface Article {
  /** Sanitised body HTML. Never contains script, style, iframe or event handlers. */
  html: string;
  seo: ArticleSeo;
  writtenAt: string;
  source: ProfileSource;
  /** Set when the AI was tried and failed, so the UI can explain the downgrade. */
  note?: string;
  /** Set when a human edited the article, so a rewrite cannot silently discard it. */
  edited?: boolean;
  /** When the Humanize pass last edited it (blogWriter `humanizeWithAI`). */
  humanizedAt?: string;
  /** The cover and any images placed in the body. Added in Part 4. */
  images?: ArticleImage[];
}

/** Where a post stands on each target it has been sent to. */
export type PublishRecordMap = Record<string, PublishRecord>;

/* ── The writing job ── */

export interface WriteFailure {
  postId: string;
  title: string;
  error: string;
}

/**
 * Writing a month is long. The job is a record on disk rather than a promise in
 * memory, so closing the tab halfway through loses nothing and reopening picks
 * up at the next unwritten post.
 */
export interface WriteJob {
  id: string;
  projectId: string;
  planId: string;
  /** Post ids still to write, in publishing order. */
  queue: string[];
  done: string[];
  failed: WriteFailure[];
  status: 'running' | 'done' | 'cancelled';
  startedAt: string;
  finishedAt?: string;
}

/* ── Publishing ── */

/**
 * Where a project's posts go.
 *
 * `wordpress` writes to a real site over its REST API; `export` produces a
 * bundle to upload anywhere. There is deliberately no "publish to nowhere"
 * option — a target either reaches a real destination or produces files a
 * person can carry to one.
 */
export type PublishKind = 'wordpress' | 'export';

export interface PublishTarget {
  id: string;
  projectId: string;
  kind: PublishKind;
  /** What to call it in the UI. */
  name: string;
  /** The site root, e.g. https://example.com — no trailing slash. */
  siteUrl: string;
  /** Where posts live under it, e.g. /blog. */
  basePath: string;
  /** WordPress only: the login the application password belongs to. */
  username?: string;
  /**
   * Whether a credential is stored *on the server*.
   *
   * The password itself never reaches the browser and is never in this object.
   * WordPress application passwords can create and delete content on a live
   * site, so they live in the server-side store like the Stripe secret does.
   */
  hasCredential?: boolean;
  /** What the last connection check found. */
  verifiedAt?: string;
  verifyNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type PublishState = 'draft' | 'scheduled' | 'live' | 'failed' | 'withdrawn';

/** What happened to one post on one target. Kept even after withdrawal. */
export interface PublishRecord {
  postId: string;
  targetId: string;
  state: PublishState;
  /** The id the remote system gave it, so we can update or withdraw it later. */
  remoteId?: string;
  /** The public address, once there is one. */
  url?: string;
  /** ISO instant it went live, or is due to. */
  at?: string;
  /** The last error, verbatim, so a failure can actually be diagnosed. */
  error?: string;
  updatedAt: string;
}

export interface PublishFailure {
  postId: string;
  title: string;
  error: string;
}

/**
 * Publishing a month, one post per pass.
 *
 * Same shape as the writing job and for the same reason: each post is a network
 * call to somebody else's server, and a run interrupted halfway must not leave
 * the plan disagreeing with the live site about what exists.
 */
export interface PublishJob {
  id: string;
  projectId: string;
  planId: string;
  targetId: string;
  queue: string[];
  done: string[];
  failed: PublishFailure[];
  status: 'running' | 'done' | 'cancelled';
  /** Whether future-dated posts were scheduled or pushed live immediately. */
  mode: 'schedule' | 'now';
  startedAt: string;
  finishedAt?: string;
}
