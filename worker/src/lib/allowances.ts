/**
 * What each plan allows, and how much of it has been used — the rules.
 *
 * Pure, no imports: the Worker enforces these numbers (lib/allowanceStore.ts)
 * and the browser draws them (src/services/allowances.ts re-exports this
 * file) — the public site's pricing, Plan & billing's Usage card, the meter
 * strip on the AI Autopilot board. One table, so the site cannot promise a
 * number the server does not hold somebody to. `npm run test:allowances`.
 *
 * ── Whose allowance ──
 *
 * The subscriber's: the person who pays, i.e. the owner of the workspace
 * (`crm_workspaces.owner_email`). Every workspace they own — their own and
 * each client sub-account — draws on the one allowance. Per workspace would
 * have multiplied it by the sub-account count, and on a plan with unlimited
 * sub-accounts that is an unlimited bill for the operator.
 *
 * ── Kinds of meter ──
 *
 *   count      how many exist now (projects, workflows in a project). Deleting
 *              one frees its place.
 *   monthly    how many were made this calendar month, UTC. Counted once per
 *              thing made, keyed by the thing (a retry cannot count twice), and
 *              never given back by deleting it — the cost was already paid.
 *   standing   how much is held now (video storage).
 *
 * `UNLIMITED` (-1) is how "no limit" is written everywhere, as `resell_limit`
 * already was. The install owner is never limited: every meter reads -1.
 *
 * ── What is not metered, and why ──
 *
 * Contacts: they live in the browser's synced records, and the server sees a
 * whole list at a time — there is no single moment a contact is "created"
 * that it could refuse. Email sends from the customer's own mailbox or
 * provider: they cost the operator nothing. Sends from an address *hosted
 * here* are the exception (`hosted_emails`, a daily meter): they go out on the
 * platform's own sending key, so one workspace blasting a list would spend the
 * reputation every other hosted customer sends on. The install owner is never
 * capped, so the install's sign-in codes are never stopped by it.
 * Social posts and articles written *in the browser* (Social Creator, Blog)
 * reach the server only as AI requests, so they count there, not as posts.
 */

export const UNLIMITED = -1;

export type MeterId =
  | 'autopilot_projects' | 'workflows_per_project' | 'sub_accounts'
  | 'ai_requests' | 'social_posts' | 'blog_articles' | 'ai_emails'
  | 'prospects_found'
  | 'long_videos' | 'ai_shorts' | 'video_minutes' | 'render_minutes' | 'video_storage_gb'
  | 'login_addresses'
  | 'hosted_emails'
  | 'voice_minutes'
  | 'agent_steps';

/*   daily      like monthly, per UTC day — only for a cap that protects
 *              something shared (the platform's sending key), where a month's
 *              allowance spent in one afternoon is exactly the harm. */
export type MeterKind = 'count' | 'monthly' | 'standing' | 'daily';

export interface Meter {
  id: MeterId;
  /** What a person reads: "AI Shorts". */
  label: string;
  /** One of them, for sentences: "AI Short". */
  one: string;
  kind: MeterKind;
  group: 'AI Autopilot' | 'AI writing' | 'Prospecting' | 'Video' | 'Workspace' | 'Email' | 'Phone';
  /** Where it is counted — said on the Usage card, so nobody has to guess. */
  counted: string;
  /** Unit after the number, when it is not a count of things. */
  unit?: string;
}

export const METERS: Meter[] = [
  { id: 'autopilot_projects', label: 'AI Autopilot business workspaces', one: 'AI Autopilot business workspace', kind: 'count', group: 'AI Autopilot',
    counted: 'Business workspaces in AI Autopilot, counted across every account you own. Deleting one frees its place.' },
  { id: 'workflows_per_project', label: 'Workflows per business workspace', one: 'workflow', kind: 'count', group: 'AI Autopilot',
    counted: 'Workflows in one business workspace, counted per business workspace.' },
  { id: 'sub_accounts', label: 'Client sub-accounts', one: 'sub-account', kind: 'count', group: 'Workspace',
    counted: 'Workspaces you run beyond your own.' },
  /* Called "AI credits" to customers (the owner's word, 2026-11-11); the id
     stays ai_requests, since it is stored on every usage row and plan override. */
  { id: 'ai_requests', label: 'AI credits', one: 'AI credit', kind: 'monthly', group: 'AI writing',
    counted: 'One AI credit is used each time the AI writes or reads something for you — a step of the setup wizard, a 12-month plan, or one run of an AI Autopilot agent. Nothing is used when the AI fails.' },
  { id: 'social_posts', label: 'Social posts by AI Autopilot', one: 'social post', kind: 'monthly', group: 'AI writing',
    counted: 'Each post a business workspace’s agent writes into the Graphics Designer & Editor.' },
  { id: 'blog_articles', label: 'Blog articles by AI Autopilot', one: 'blog article', kind: 'monthly', group: 'AI writing',
    counted: 'Each article a business workspace’s agent drafts into Blog.' },
  { id: 'ai_emails', label: 'Emails written by AI Autopilot', one: 'email', kind: 'monthly', group: 'AI writing',
    counted: 'Each email in a campaign a business workspace’s agent writes.' },
  { id: 'prospects_found', label: 'Prospects found by daily prospecting', one: 'prospect', kind: 'monthly', group: 'Prospecting',
    counted: 'Each business a business workspace’s daily prospecting adds to its audience.' },
  { id: 'long_videos', label: 'Recordings processed', one: 'recording', kind: 'monthly', group: 'Video',
    counted: 'Each recording uploaded to AI Video Studio and processed.' },
  { id: 'ai_shorts', label: 'AI Shorts', one: 'AI Short', kind: 'monthly', group: 'Video',
    counted: 'Each Short the first time it is rendered. Rendering it again is free.' },
  { id: 'video_minutes', label: 'Video minutes uploaded', one: 'minute', kind: 'monthly', group: 'Video', unit: 'min',
    counted: 'The length of each recording processed.' },
  { id: 'render_minutes', label: 'Render minutes', one: 'minute', kind: 'monthly', group: 'Video', unit: 'min',
    counted: 'The length of every video rendered, re-renders included.' },
  { id: 'video_storage_gb', label: 'Video storage', one: 'GB', kind: 'standing', group: 'Video', unit: 'GB',
    counted: 'Recordings and rendered files kept. Deleting a video project frees it.' },
  { id: 'login_addresses', label: 'Branded login addresses', one: 'login address', kind: 'count', group: 'Workspace',
    counted: 'Addresses your clients sign in at under your brand — a free subdomain or your own domain. Removing one frees its place.' },
  { id: 'hosted_emails', label: 'Emails a day from your own domain hosted here', one: 'email', kind: 'daily', group: 'Email',
    counted: 'Each email sent from an address on your domain hosted by Protected Central, per day (UTC). Mail through your own mailbox or provider is not counted.' },
  /* The AI half of a phone call: Gemini Live audio on the operator's keys,
     about 1–3 US cents a minute (docs/claude/platform.md, Telephony). The
     carrier's half is on the customer's own Twilio bill and is not counted
     here. Whole minutes started, per call, after it ends (routes/voiceCalls.ts);
     a call is refused before it rings when none are left, and cut short at
     the minutes that remain. */
  { id: 'voice_minutes', label: 'AI phone call minutes', one: 'minute', kind: 'monthly', group: 'Phone', unit: 'min',
    counted: 'The length of every call your AI voice agent answers or makes, rounded up to the minute. Your phone carrier (Twilio) bills its own charges separately.' },
  /* Protron for Chrome (routes/extension.ts): each action it carries out on
     another website — a box filled, a button pressed, a tab opened. Each one
     follows an AI reading of the page (counted as an AI credit too), and a
     page with nothing readable is sent as a screenshot, so a step costs the
     operator about 0.5–3 US cents. Checked before a turn, recorded after the
     step ran. Numbers per plan are the docs/PROTRON-ROADMAP.md proposal,
     pending the owner's approval. */
  { id: 'agent_steps', label: 'Protron for Chrome steps', one: 'step', kind: 'monthly', group: 'AI writing',
    counted: 'Each action Protron for Chrome carries out for you on another website — a box filled, a button pressed, a tab opened.' },
];

export const meterOf = (id: string): Meter | undefined => METERS.find(m => m.id === id);
export const METER_IDS = METERS.map(m => m.id);

export type Limits = Record<MeterId, number>;

/*
 * ── The packages ──
 *
 * Two priced, self-serve plans and Custom, which has no price: it is agreed
 * with the customer, and the install owner gives it to them by hand (Sign-ups
 * & trials → Plans & allowances → Give a customer a plan). docs/PRICING.md has
 * the market comparison and the cost per unit these were set against.
 *
 * Since 2026-10-28 (the owner's specification) new customers are offered
 * exactly Advanced (id `growth`) at $97 a month, Scale at $297 a month, and
 * Custom, in US dollars. Since 2026-10-29 yearly billing is back at the
 * discount it always had — ten months' price, two free: Advanced $970 (the
 * yearly price Growth was sold at until 2026-10-28) and Scale $2,970.
 * `annualCents: 0` still means no yearly price, and checkout refuses a yearly
 * request for such a plan.
 *
 * "Growth" was renamed "Advanced" on every customer screen (2026-10-29) so it
 * is not confused with the HVAC/roofing "growth service"; the id stays
 * `growth`, because crm_plans rows, checkout metadata and processor
 * subscriptions already carry it.
 *
 * Plan ids are the ones `crm_plans` already holds, and none is ever reused for
 * a different product. A plan no longer sold becomes `legacy`: never on a
 * card, never at checkout, still enforced with the allowance its subscribers
 * bought, and still renewed at the price they pay (LEGACY_CENTS) — nobody is
 * repriced or has an allowance taken away by a change here:
 *   - `starter` — Starter, $49 / $490 (2026-10-14 to 2026-10-28);
 *   - `pro` — Pro, $197 / $1,970 (2026-10-14 to 2026-10-28), and before that
 *     "Agency" at $97;
 *   - `agency` — "Network" ($149), then briefly "Agency" ($297).
 * Growth keeps its id, price and allowance, so its subscribers see no change
 * except that yearly is no longer offered to new buyers; a yearly Growth
 * subscription still renews (LEGACY_CENTS).
 */
export type PlanKey = 'starter' | 'growth' | 'scale' | 'pro' | 'custom' | 'agency' | 'appsumo_1' | 'appsumo_2' | 'appsumo_3' | 'payg';
export const PLAN_KEYS: PlanKey[] = ['starter', 'growth', 'scale', 'pro', 'custom', 'agency', 'appsumo_1', 'appsumo_2', 'appsumo_3', 'payg'];

/**
 * `self` is bought at checkout; `custom` is agreed and given by hand; `legacy`
 * is kept for who has it; `deal` is reached only by redeeming codes bought on
 * a marketplace (AppSumo, routes/appsumo.ts) — never on a card or at checkout.
 * `usage` has no monthly price: its work is paid for from credit (CREDIT
 * below), and it exists only where the Worker's PAYG variable is "on".
 */
export type PlanKind = 'self' | 'custom' | 'legacy' | 'deal' | 'usage';

export interface PlanDef {
  id: PlanKey;
  name: string;
  kind: PlanKind;
  /** Who it is for, one line. */
  tagline: string;
  /** 0 for Custom: there is no list price. */
  monthlyCents: number;
  /** Billed once a year — ten months' price, two free. 0: no yearly price is sold. */
  annualCents: number;
  /** Drawn as the recommended one. */
  featured?: boolean;
  color: string;
  limits: Limits;
  /** How we help on this plan — service, not software, and said as such. */
  support: string;
}

export const PLAN_DEFS: PlanDef[] = [
  {
    /* Not sold since 2026-10-28. Its subscribers keep what they bought, at their price.
       First in the list: an unknown plan id is held to it (limitsFor). */
    id: 'starter', name: 'Starter', kind: 'legacy', color: '#3e63dd',
    tagline: 'No longer offered — kept for the subscribers who have it.',
    monthlyCents: 4_900, annualCents: 49_000,
    support: 'In-app help: chat and tickets',
    limits: {
      autopilot_projects: 3, workflows_per_project: 6, sub_accounts: 2,
      ai_requests: 1_500, social_posts: 60, blog_articles: 8, ai_emails: 300,
      prospects_found: 500,
      long_videos: 5, ai_shorts: 30, video_minutes: 300, render_minutes: 400, video_storage_gb: 25,
      login_addresses: 1,
      hosted_emails: 300,
      voice_minutes: 60,
      agent_steps: 300,
    },
  },
  {
    id: 'growth', name: 'Advanced', kind: 'self', color: '#8b5cf6', featured: true,
    tagline: 'One business running its CRM, follow-up and marketing automation in one place.',
    monthlyCents: 9_700, annualCents: 97_000,
    support: 'In-app help: chat and tickets',
    limits: {
      autopilot_projects: 10, workflows_per_project: 12, sub_accounts: 5,
      ai_requests: 5_000, social_posts: 200, blog_articles: 30, ai_emails: 1_500,
      prospects_found: 2_000,
      long_videos: 15, ai_shorts: 100, video_minutes: 900, render_minutes: 1_200, video_storage_gb: 100,
      login_addresses: 5,
      hosted_emails: 500,
      voice_minutes: 200,
      agent_steps: 1_000,
    },
  },
  {
    /* Sold from 2026-10-28. Until 2026-10-29 its allowance was Pro's, which
       left a Pro subscriber with exactly what Scale sells for $100 more. Now
       every meter is about 1.5× Pro's — Scale is 1.5× Pro's price ($297 vs
       $197), so the operator's cost per dollar stays where Pro was sized
       (docs/PRICING.md) — and every one stays at or under where Custom
       starts. These numbers wait on the owner's approval
       (docs/OWNER-CHECKLIST.md item 31); any of them can be changed on Plans
       & allowances without a release. */
    id: 'scale', name: 'Scale', kind: 'self', color: '#0f766e',
    tagline: 'A bigger operation or an agency: more business workspaces, campaigns, clients and AI.',
    monthlyCents: 29_700, annualCents: 297_000,
    support: 'In-app help, answered first',
    limits: {
      autopilot_projects: 60, workflows_per_project: 35, sub_accounts: 40,
      ai_requests: 30_000, social_posts: 1_200, blog_articles: 180, ai_emails: 9_000,
      prospects_found: 12_000,
      long_videos: 75, ai_shorts: 600, video_minutes: 4_500, render_minutes: 6_000, video_storage_gb: 450,
      login_addresses: 40,
      hosted_emails: 2_000,
      voice_minutes: 900,
      agent_steps: 6_000,
    },
  },
  {
    /* Not sold since 2026-10-28. Its subscribers keep what they bought, at their price. */
    id: 'pro', name: 'Pro', kind: 'legacy', color: '#0f766e',
    tagline: 'No longer offered — kept for the subscribers who have it.',
    monthlyCents: 19_700, annualCents: 197_000,
    support: 'In-app help, answered first',
    limits: {
      autopilot_projects: 40, workflows_per_project: 25, sub_accounts: 25,
      ai_requests: 20_000, social_posts: 800, blog_articles: 120, ai_emails: 6_000,
      prospects_found: 8_000,
      long_videos: 50, ai_shorts: 400, video_minutes: 3_000, render_minutes: 4_000, video_storage_gb: 300,
      login_addresses: 25,
      hosted_emails: 1_000,
      voice_minutes: 600,
      agent_steps: 3_000,
    },
  },
  {
    /* The numbers are where a Custom plan starts; the owner changes them on
       Plans & allowances. Never sold at checkout. */
    id: 'custom', name: 'Custom', kind: 'custom', color: '#17191c',
    tagline: 'More than Scale, or something Scale does not do — agreed with you.',
    monthlyCents: 0, annualCents: 0,
    support: 'An onboarding call, done-for-you setup and a named contact',
    limits: {
      autopilot_projects: UNLIMITED, workflows_per_project: 40, sub_accounts: UNLIMITED,
      ai_requests: 40_000, social_posts: 2_000, blog_articles: 300, ai_emails: 15_000,
      prospects_found: 20_000,
      long_videos: 100, ai_shorts: 1_000, video_minutes: 6_000, render_minutes: 8_000, video_storage_gb: 750,
      login_addresses: 100,
      hosted_emails: 2_000,
      voice_minutes: 1_500,
      agent_steps: 10_000,
    },
  },
  {
    /* Not sold. Its subscribers keep what they bought. */
    id: 'agency', name: 'Agency', kind: 'legacy', color: '#17191c',
    tagline: 'No longer offered — kept for the subscribers who have it.',
    monthlyCents: 29_700, annualCents: 297_000,
    support: 'In-app help, answered first',
    limits: {
      autopilot_projects: UNLIMITED, workflows_per_project: 40, sub_accounts: UNLIMITED,
      ai_requests: 40_000, social_posts: 2_000, blog_articles: 300, ai_emails: 15_000,
      prospects_found: 20_000,
      long_videos: 100, ai_shorts: 1_000, video_minutes: 6_000, render_minutes: 8_000, video_storage_gb: 750,
      login_addresses: UNLIMITED,
      hosted_emails: 2_000,
      voice_minutes: 1_500,
      agent_steps: 10_000,
    },
  },
  /*
   * ── AppSumo lifetime deal (from 2026-11-04) ──
   *
   * One code is tier 1; stacking a second or third code moves the subscriber
   * up (routes/appsumo.ts). The buyer pays AppSumo once and the operator keeps
   * a share of that once, while every metered unit below is paid by the
   * operator every month for good (docs/PRICING.md, "What a unit costs") — so
   * the AI, prospect and video meters sit well under the monthly plans'.
   * These are the numbers proposed to the owner on 2026-11-04. AI credits were
   * briefly raised on 2026-11-11 and put back the next day by the owner: the
   * live counts showed AppSumo's reviewer used 8 credits in a full test, so
   * 1,000 is plenty (the outage was the free Google key's models, not the
   * allowance — lib/aiUsage.ts freeFirst). They must match
   * the AppSumo listing's Pricing tab, and the owner can change any of them on
   * Plans & allowances without a release. `monthlyCents: 0`: nothing here is
   * ever charged by this app.
   */
  {
    id: 'appsumo_1', name: 'AppSumo Tier 1', kind: 'deal', color: '#f59e0b',
    tagline: 'Lifetime deal from AppSumo — one code.',
    monthlyCents: 0, annualCents: 0,
    support: 'In-app help: chat and tickets',
    limits: {
      autopilot_projects: 3, workflows_per_project: 12, sub_accounts: 1,
      ai_requests: 1_000, social_posts: 100, blog_articles: 10, ai_emails: 300,
      prospects_found: 300,
      long_videos: 3, ai_shorts: 20, video_minutes: 120, render_minutes: 150, video_storage_gb: 10,
      login_addresses: 1,
      hosted_emails: 150,
      voice_minutes: 30,
      agent_steps: 150,
    },
  },
  {
    id: 'appsumo_2', name: 'AppSumo Tier 2', kind: 'deal', color: '#f59e0b',
    tagline: 'Lifetime deal from AppSumo — two codes stacked.',
    monthlyCents: 0, annualCents: 0,
    support: 'In-app help: chat and tickets',
    limits: {
      autopilot_projects: 10, workflows_per_project: 20, sub_accounts: 5,
      ai_requests: 2_500, social_posts: 250, blog_articles: 25, ai_emails: 750,
      prospects_found: 750,
      long_videos: 6, ai_shorts: 50, video_minutes: 300, render_minutes: 400, video_storage_gb: 25,
      login_addresses: 5,
      hosted_emails: 300,
      voice_minutes: 60,
      agent_steps: 300,
    },
  },
  {
    id: 'appsumo_3', name: 'AppSumo Tier 3', kind: 'deal', color: '#f59e0b',
    tagline: 'Lifetime deal from AppSumo — three codes stacked.',
    monthlyCents: 0, annualCents: 0,
    support: 'In-app help: chat and tickets, and an onboarding call',
    limits: {
      autopilot_projects: 25, workflows_per_project: 35, sub_accounts: 15,
      ai_requests: 5_000, social_posts: 500, blog_articles: 50, ai_emails: 1_500,
      prospects_found: 1_500,
      long_videos: 12, ai_shorts: 100, video_minutes: 600, render_minutes: 800, video_storage_gb: 50,
      login_addresses: 15,
      hosted_emails: 500,
      voice_minutes: 120,
      agent_steps: 600,
    },
  },
  {
    /* Pay as you go (owner, 2026-12-26: "follow the payment plans like
       eXplee"; testing only). No monthly price. A meter with a price in
       CREDIT.price reads unlimited here because credit is what limits it
       (lib/allowanceStore.ts). The rest are free with the plan and cost the
       operator, so they are capped. No clients and no login address: that is
       what the two monthly plans are for. Phone minutes, Chrome steps and
       video are 0, because none is released to customers. */
    id: 'payg', name: 'Pay as you go', kind: 'usage', color: '#0e7490',
    tagline: 'One business that wants customers. No monthly fee: you pay for each AI email sent.',
    monthlyCents: 0, annualCents: 0,
    support: 'In-app help: chat and tickets',
    limits: {
      autopilot_projects: 1, workflows_per_project: 12, sub_accounts: 0,
      ai_requests: UNLIMITED, social_posts: UNLIMITED, blog_articles: UNLIMITED, ai_emails: 300,
      prospects_found: 2_000,
      long_videos: 0, ai_shorts: 0, video_minutes: 0, render_minutes: 0, video_storage_gb: 5,
      login_addresses: 0,
      hosted_emails: 50,
      voice_minutes: 0,
      agent_steps: 0,
    },
  },
];

/* ── Credit ──────────────────────────────────────────────────────────────────
 *
 * One credit is one US cent. Pay as you go spends it on everything the AI
 * makes; the two monthly plans on sale spend it only on AI-written emails past
 * the month's allowance. Bought first, never charged after: nobody can send
 * and then fail to pay (docs/PRICING.md, "Pay as you go").
 *
 * What an email costs on each, exactly:
 *   pay as you go   an AI-written campaign email, when it is SENT to a person.
 *                   Writing the campaign and the line researched from each
 *                   person's website are inside that price. A campaign the
 *                   customer wrote themselves costs nothing to send: it goes
 *                   from their own mailbox.
 *   monthly plans   an email WRITTEN past the month's allowance, which is what
 *                   the allowance has always counted. Sending stays free.
 */
export const CREDIT = {
  /** Credits for one sent AI email (pay as you go), or one written past a monthly plan's allowance. */
  email: 4,
  /** What each other meter costs on pay as you go. */
  price: { ai_requests: 1, social_posts: 1, blog_articles: 10 } as Partial<Record<MeterId, number>>,
  /** What can be bought, in US cents, which is also the number of credits. Under $10, card fees take too much of it. */
  packs: [1_000, 3_000, 5_000, 10_000],
  /** The daily budget a new customer starts with ($5) and what they may set ($1 to $500). */
  dailyBudget: 500, minBudget: 100, maxBudget: 50_000,
  /** Reply drafts a month at no charge; past it a draft is one credit, like any AI request. */
  freeReplies: 300,
} as const;

/**
 * The free start: $30 of credit, once per person or business (owner,
 * 2026-12-26). It is real money to the operator — an email costs $0.003 to
 * $0.024 — so until a first purchase the account is held to these. Together
 * they keep an account that never pays to about $11 when it spends the credit
 * on emails, and under $18 at the very worst (docs/PRICING.md has the sum).
 */
export const FREE_START = {
  credits: 3_000,
  /** Days the free credit can be spent for. */
  days: 30,
  /** Credits a day before a first purchase, whatever budget is set: 50 emails, which is also a safe pace for a new mailbox. */
  perDay: 200,
  /** Businesses found in all, before a first purchase: enough for 750 emails at two or three each. */
  prospects: 300,
  /** Free starts the whole install gives in a UTC day. A flood of new accounts stops here. */
  installPerDay: 20,
  /** Free starts one network address may claim in 30 days. */
  perAddress: 2,
} as const;

/** May this plan spend credit on AI emails past its month? The two on sale. */
export const extraEmailsOnCredit = (planId: string): boolean => planDef(planId)?.kind === 'self';

/** Credits as money: 4 → "$0.04", 3000 → "$30". */
export const creditMoney = (credits: number): string => `${credits < 0 ? '−' : ''}$${dollars(Math.abs(credits))}`;

/**
 * The plans as they are sold where pay as you go is on: Advanced and Scale are
 * offered to agencies, under names that say so, and pay as you go joins them.
 * Where it is off, the table is exactly what it was and pay as you go is not in it.
 * Ids, prices and allowances never change here. (The legacy plan `agency` was
 * also called "Agency"; it is on no card and nobody is on it.)
 */
export function plansOnSale(plans: PlanDef[], payg: boolean): PlanDef[] {
  if (!payg) return plans.filter(p => p.kind !== 'usage');
  return plans.map(p => p.id === 'growth' ? { ...p, name: 'Agency', tagline: 'An agency with up to five clients: your brand, your price, every client in a workspace of their own.' }
    : p.id === 'scale' ? { ...p, name: 'Agency Plus', tagline: 'A bigger agency: up to 40 clients, and six times the emails and AI.' }
      : p.id === 'custom' ? { ...p, tagline: 'More than Agency Plus, or something it does not do. Agreed with you.' }
        : p);
}

/** The deal plan a number of stacked AppSumo codes reaches: 1 → tier 1 … 3 or more → tier 3. */
export const APPSUMO_MAX_CODES = 3;
export const appsumoPlanFor = (codes: number): PlanKey | null =>
  codes <= 0 ? null : (`appsumo_${Math.min(codes, APPSUMO_MAX_CODES)}` as PlanKey);

/** The plans a card shows: the priced ones, then Custom. Never a legacy or deal plan. */
export const CARD_PLANS = (plans: PlanDef[] = PLAN_DEFS) => plans.filter(p => p.kind === 'self' || p.kind === 'custom');
/** The plans checkout sells. */
export const SOLD_PLANS = (plans: PlanDef[] = PLAN_DEFS) => plans.filter(p => p.kind === 'self');

/**
 * What every plan includes. Nothing here is gated by plan in the product, so
 * no card may list one of these as what a higher plan adds — a customer would
 * pay more for something they already had.
 */
export const INCLUDED: string[] = [
  'CRM, pipelines and one inbox',
  'Funnels, websites, forms and a shop',
  'Booking page in your visitors’ time zones',
  'White-label: your name, logo and colours on every workspace',
  'Business directory search and free email checks',
  'Sends from your own mailbox — nothing goes until you approve it',
];

/**
 * What Custom offers beyond numbers: service the owner gives by hand, listed
 * only on Custom, which has no checkout and starts with a conversation.
 */
export const CUSTOM_OFFER: string[] = [
  'Any allowance raised to fit — business workspaces, Shorts, prospects, sub-accounts',
  'Done-for-you setup of your first business workspaces and workflows',
  'An onboarding call and a named contact',
  'Integrations scoped and quoted for you',
  'Invoiced billing on request',
];

/**
 * The 7-day trial's allowance: enough to build a real project and see it
 * work, small enough that a trial costs the operator about two dollars.
 * Sub-accounts match Starter, which is what a trial has always had.
 */
export const TRIAL_LIMITS: Limits = {
  autopilot_projects: 2, workflows_per_project: 6, sub_accounts: 2,
  ai_requests: 300, social_posts: 20, blog_articles: 3, ai_emails: 50,
  prospects_found: 100,
  long_videos: 2, ai_shorts: 10, video_minutes: 90, render_minutes: 120, video_storage_gb: 5,
  login_addresses: 1,
  /* A trial is a stranger with no card on the platform's sending key: enough
     to try a sequence, too few to be worth abusing. */
  hosted_emails: 50,
  /* Enough to ring yourself and hear it work a few times. */
  voice_minutes: 10,
  agent_steps: 50,
};
export const TRIAL_NAME = 'Free trial';

export const OWNER_LIMITS: Limits = Object.fromEntries(METER_IDS.map(id => [id, UNLIMITED])) as Limits;

/**
 * Prices a plan was sold at before, by plan id — so a renewal at an old price
 * stays on the plan it bought: Starter's $49 / $490; Growth's yearly $970
 * (on sale again as Advanced's since 2026-10-29, kept here regardless);
 * Pro's $197 / $1,970, and $97 when it was called "Agency"; $149 was
 * "Network" and $297 a month or $2,970 a year "Agency" (`agency`).
 *
 * $297 a month is now also Scale's price. A renewal is matched to the plan the
 * subscriber is already on first (billing.ts `planFromEvent`), so an old
 * Agency subscriber renewing at $297 stays on `agency`; a new payment of $297
 * with no plan on record is Scale, because `planByAmount` (current prices)
 * is asked before this list.
 */
/**
 * The currency every plan price in this file is in. A price is a number and a
 * currency together: the checkout once took its currency from the request, so
 * Scale's 29,700 cents could be bought as 29,700 VND (about $1.20), and the
 * webhook, matching on the amount alone, gave that payment Scale. Checkout
 * refuses any other currency and the webhook maps an amount to a plan only in
 * this one (routes/billing.ts).
 */
export const PLAN_CURRENCY = 'USD';

export const LEGACY_CENTS: Partial<Record<PlanKey, number[]>> = {
  starter: [4_900, 49_000],
  growth: [97_000],
  pro: [9_700, 19_700, 197_000],
  agency: [14_900, 29_700, 297_000],
};

export const planDef = (id: string): PlanDef | undefined => PLAN_DEFS.find(p => p.id === id);
export const isPlanKey = (id: string): id is PlanKey => (PLAN_KEYS as string[]).includes(id);

/* ── Limits ──────────────────────────────────────────────────────────────── */

export type Overrides = Partial<Record<PlanKey | 'trial', Partial<Limits>>>;

/** A limit as the owner may set it: a whole number from 0, or -1. Anything else is null. */
export function cleanLimit(v: unknown): number | null {
  if (v === '' || v === null || v === undefined || typeof v === 'boolean') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (n === UNLIMITED) return UNLIMITED;
  if (n < 0 || n > 10_000_000) return null;
  return n;
}

export function applyOverrides(base: Limits, over: Partial<Limits> | undefined): Limits {
  const out = { ...base };
  for (const id of METER_IDS) {
    const v = cleanLimit(over?.[id]);
    if (v !== null) out[id] = v;
  }
  return out;
}

/** Every plan with the owner's changes applied — what the site shows and the server holds. */
export function effectivePlans(over: Overrides = {}): PlanDef[] {
  return PLAN_DEFS.map(p => ({ ...p, limits: applyOverrides(p.limits, over[p.id]) }));
}

export type StandingKind = 'owner' | 'trial' | 'ended' | 'plan';

/** The limits for a standing. An unknown plan id is held to Starter — refusing, not giving away. */
export function limitsFor(kind: StandingKind, planId: string, over: Overrides = {}): Limits {
  if (kind === 'owner') return OWNER_LIMITS;
  if (kind === 'trial' || kind === 'ended') return applyOverrides(TRIAL_LIMITS, over.trial);
  const p = planDef(planId) ?? planDef('starter')!;
  return applyOverrides(p.limits, over[p.id]);
}

export const isUnlimited = (n: number) => n < 0;

/** May `need` more be used? */
export function verdict(used: number, limit: number, need = 1): { ok: boolean; left: number } {
  if (isUnlimited(limit)) return { ok: true, left: UNLIMITED };
  const left = Math.max(0, limit - used);
  return { ok: need <= left, left };
}

/** The first plan above this one that allows more of this meter. */
export function upgradeFor(meter: MeterId, current: { kind: StandingKind; planId: string }, plans: PlanDef[] = PLAN_DEFS): PlanDef | null {
  if (current.kind === 'owner') return null;
  const have = limitsFor(current.kind, current.planId, Object.fromEntries(plans.map(p => [p.id, p.limits])) as Overrides)[meter];
  if (isUnlimited(have)) return null;
  const ladder = CARD_PLANS(plans);
  const at = ladder.findIndex(p => p.id === current.planId);
  /* A legacy plan may sit below what is sold (Starter) or above it (Agency):
     search the whole ladder for the first plan that allows more. */
  const from = current.kind !== 'plan' ? -1 : at;
  for (const p of ladder.slice(from + 1)) {
    if (isUnlimited(p.limits[meter]) || p.limits[meter] > have) return p;
  }
  return null;
}

/* ── Periods ─────────────────────────────────────────────────────────────── */

/** The calendar month in UTC, written as `crm_video_usage` already writes it. */
export const periodOf = (d = new Date()): string => `m:${d.toISOString().slice(0, 7)}`;

/** The UTC day, for a `daily` meter: `d:2026-11-11`. */
export const dayOf = (d = new Date()): string => `d:${d.toISOString().slice(0, 10)}`;

/** The period a meter counts in right now. */
export const periodFor = (m: Pick<Meter, 'kind'> | undefined, d = new Date()): string => m?.kind === 'daily' ? dayOf(d) : periodOf(d);

/** When a month's allowance starts again: the first instant of the next month, UTC. */
export function periodEnd(period: string): string {
  const day = /^d:(\d{4})-(\d{2})-(\d{2})$/.exec(period);
  if (day) return new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]) + 1)).toISOString();
  const m = /^m:(\d{4})-(\d{2})$/.exec(period);
  if (!m) return '';
  return new Date(Date.UTC(Number(m[1]), Number(m[2]), 1)).toISOString();
}

/* ── Words ───────────────────────────────────────────────────────────────── */

const num = (n: number) => n.toLocaleString('en-US');

export function formatLimit(n: number, meter?: Meter): string {
  if (isUnlimited(n)) return 'Unlimited';
  return meter?.unit ? `${num(n)} ${meter.unit}` : num(n);
}

const plural = (n: number, one: string) => {
  if (n === 1 || one === 'GB' || one === 'min') return one;
  return one.endsWith('y') && !/[aeiou]y$/.test(one) ? `${one.slice(0, -1)}ies` : `${one}s`;
};

/** "This month's 30 AI Shorts are used (30 of 30) — they start again on 1 November. Advanced includes 100." */
export function refusalText(m: Meter, used: number, limit: number, planName: string, upgrade: { name: string; limit: number } | null, resetsAt = ''): string {
  const what = m.kind === 'daily'
    ? `Today’s ${num(limit)} ${plural(limit, m.one)} from your hosted domain on ${planName} ${limit === 1 ? 'is' : 'are'} used (${num(Math.round(used))} of ${num(limit)})`
    : m.kind === 'monthly'
    ? `This month’s ${num(limit)} ${plural(limit, m.one)} on ${planName} ${limit === 1 ? 'is' : 'are'} used (${num(Math.round(used))} of ${num(limit)})`
    : m.id === 'workflows_per_project'
      ? `This business workspace already has ${num(used)} of the ${num(limit)} ${plural(limit, m.one)} ${planName} allows in one business workspace`
      : m.kind === 'standing'
        ? `${planName} includes ${num(limit)} ${m.unit ?? ''} of ${m.label.toLowerCase()} and ${num(Math.round(used * 10) / 10)} ${m.unit ?? ''} ${used === 1 ? 'is' : 'are'} in use`.replace(/\s+/g, ' ')
        : `${planName} includes ${num(limit)} ${plural(limit, m.one)} and ${num(used)} ${used === 1 ? 'exists' : 'exist'}`;
  const when = m.kind === 'monthly' && resetsAt
    ? ` — ${limit === 1 ? 'it starts' : 'they start'} again on ${new Date(resetsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`
    : m.kind === 'daily' ? ' — sending starts again at midnight UTC; mail through your own mailbox or provider is not limited by this'
    : m.kind === 'count' ? ' — delete one you no longer need, or choose a larger plan' : '';
  const up = upgrade
    ? ` ${upgrade.name} includes ${isUnlimited(upgrade.limit) ? 'unlimited' : num(upgrade.limit)}${m.kind === 'monthly' ? ' a month' : m.kind === 'daily' ? ' a day' : ''}.`
    : '';
  return `${what}${when}.${up}`;
}

/**
 * The plan's numbers as lines for a price card — generated from the limits,
 * so a card cannot say a number the server does not hold.
 */
export function featureLines(p: Pick<PlanDef, 'limits'>): string[] {
  const L = p.limits;
  const n = (v: number, one: string, many: string) => isUnlimited(v) ? `Unlimited ${many}` : `${num(v)} ${v === 1 ? one : many}`;
  return [
    n(L.autopilot_projects, 'AI Autopilot business workspace', 'AI Autopilot business workspaces'),
    `${isUnlimited(L.workflows_per_project) ? 'Unlimited' : `Up to ${num(L.workflows_per_project)}`} workflows per business workspace`,
    `${n(L.ai_shorts, 'AI Short', 'AI Shorts')} and ${n(L.long_videos, 'recording', 'recordings')} processed a month`,
    `${n(L.social_posts, 'social post', 'social posts')} and ${n(L.blog_articles, 'blog article', 'blog articles')} written a month`,
    `${n(L.ai_emails, 'AI-written email', 'AI-written emails')} a month`,
    `${n(L.prospects_found, 'prospect', 'prospects')} found for you a month`,
    `${n(L.ai_requests, 'AI credit', 'AI credits')} a month`,
    isUnlimited(L.sub_accounts) ? 'Unlimited client sub-accounts' : `${num(L.sub_accounts)} client sub-account${L.sub_accounts === 1 ? '' : 's'}`,
    `White-label, with ${n(L.login_addresses, 'branded login address', 'branded login addresses')}`,
  ];
}

/**
 * What an AI credit is, in a customer's words — one text, used by the site's
 * FAQ, the help assistant (lib/houseKnowledge.ts) and anywhere else that
 * explains it, so they cannot drift apart. The examples follow the code:
 * one credit per /api/ai.php answer, per aiBudget() on the server (one agent
 * run, however many posts or emails it writes), a second for a reply spoken
 * aloud (routes/protron.ts), none for a call that failed (aiRefund).
 */
export const AI_CREDITS_GUIDE = [
  'An AI credit is one piece of work done by the AI for you. One credit is used each time the AI writes or reads something:',
  '• each step of the AI Autopilot setup that reads your business, asks you a question or suggests answers, and writing your 12-month marketing plan;',
  '• one run of an AI Autopilot agent — a batch of up to six social posts, one blog article, or a whole email campaign;',
  '• rewriting or improving text in an editor, drafting a reply in your inbox, reading a website or document into your business profile.',
  'To give you a feel: setting up a business workspace uses about 10–20 credits, and a business workspace that posts every weekday, writes a weekly article and a monthly email campaign uses about 30 a month.',
  'Not counted: anything where the AI failed, and everything that is not the AI writing — browsing, contacts, sending email you approved, reports. Posts, articles and AI-written emails also have their own monthly counts on your plan.',
  'Credits start again at the beginning of each calendar month (UTC); unused ones do not carry over. If they run out while something is being made, that piece of work is finished first and you are told afterwards. Your current use is on Plan & billing → Usage.',
].join('\n');

/* ── The full comparison ─────────────────────────────────────────────────── */

/** A cell: a number or words, `true` (included) or `false` (not included). */
export type Cell = string | boolean;
export interface CompareRow { label: string; note?: string; values: Record<string, Cell> }
export interface CompareGroup { name: string; rows: CompareRow[] }

/** Said once under the table, where a row carries its number. */
export const COMPARE_NOTES: string[] = [
  'Monthly allowances start again on the 1st (UTC) and are shared by every workspace you run.',
  'Custom’s numbers are agreed with you; the ones shown on the plan are where they start.',
  'Your own domain for client logins needs one DNS record and is offered once it is switched on for this platform; the free yourname.protectedcentral.com address works from the first day.',
];

/**
 * Every allowance and feature, plan by plan — generated from the plan table,
 * so the comparison on the site cannot say a number the server does not hold.
 * Features listed as included on every plan are ones the product does not
 * gate by plan.
 */
export function comparison(plans: PlanDef[] = CARD_PLANS()): CompareGroup[] {
  const meter = (id: MeterId, label?: string): CompareRow => {
    const m = meterOf(id)!;
    return {
      label: label ?? m.label, note: m.counted,
      values: Object.fromEntries(plans.map(p => [p.id,
        p.kind === 'custom' && !isUnlimited(p.limits[id]) ? 'Set to fit'
          : isUnlimited(p.limits[id]) ? 'Unlimited'
            : `${formatLimit(p.limits[id], m)}${m.kind === 'monthly' ? ' / mo' : m.kind === 'daily' ? ' / day' : ''}`])),
    };
  };
  const all = (label: string, note?: string): CompareRow => ({ label, ...(note ? { note } : {}), values: Object.fromEntries(plans.map(p => [p.id, true])) });
  const each = (label: string, f: (p: PlanDef) => Cell, note?: string): CompareRow => ({ label, ...(note ? { note } : {}), values: Object.fromEntries(plans.map(p => [p.id, f(p)])) });
  return [
    { name: 'AI Autopilot', rows: [
      meter('autopilot_projects', 'Business workspaces at once'),
      meter('workflows_per_project'),
      meter('ai_requests'),
      meter('social_posts', 'Social posts written for you'),
      meter('blog_articles', 'Blog articles written for you'),
      meter('ai_emails', 'Campaign emails written for you'),
      all('Emails researched from each prospect’s own website'),
      all('Nothing sends until you approve it'),
    ] },
    { name: 'AI Prospecting', rows: [
      meter('prospects_found', 'Prospects found for you daily'),
      all('Live business-directory search'),
      all('Free email checks (format, domain, mail server)'),
      all('A tested search connected to a business workspace'),
    ] },
    { name: 'AI Video Studio', rows: [
      meter('long_videos'),
      meter('ai_shorts'),
      meter('video_minutes'),
      meter('render_minutes'),
      meter('video_storage_gb'),
      all('Captions, thumbnails, chapters and licensed music'),
    ] },
    { name: 'Sell, book and send', rows: [
      all('CRM, pipelines and one inbox'),
      all('Websites and funnels'),
      all('A shop, paid into your own Stripe or Creem'),
      all('Booking page in your visitors’ time zones'),
      all('Email from your own mailbox or provider'),
      meter('hosted_emails', 'Emails a day from your domain hosted here'),
      meter('voice_minutes', 'AI phone call minutes, on your own Twilio number'),
      meter('agent_steps', 'Protron for Chrome steps on other websites'),
    ] },
    { name: 'White-label and reselling', rows: [
      all('Your name, logo and colours on every workspace'),
      meter('login_addresses'),
      all('A free yourname.protectedcentral.com login address'),
      all('Your own domain for client logins', 'Needs one DNS record; offered once switched on for this platform.'),
      meter('sub_accounts', 'Client sub-accounts'),
      all('Charge clients on your own Stripe or Creem, at your price'),
      all('Client report links without your prices or contacts'),
    ] },
    { name: 'Help', rows: [
      each('Support', p => p.support),
      each('Done-for-you setup', p => p.kind === 'custom'),
      each('Integrations built for you', p => p.kind === 'custom' ? 'Scoped and quoted' : false),
    ] },
  ];
}

/** Dollars, for display: 4900 → "49", 197000 → "1,970". */
export const dollars = (cents: number) => (cents % 100
  ? (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  : (cents / 100).toLocaleString('en-US'));

/** What paying yearly saves, in cents. */
export const annualSaving = (p: Pick<PlanDef, 'monthlyCents' | 'annualCents'>) => p.monthlyCents * 12 - p.annualCents;

export type Interval = 'month' | 'year';

/** The plan a payment of this amount is, when it is exactly one plan's price. */
export function planByAmount(cents: number | undefined, plans: PlanDef[] = PLAN_DEFS): { id: PlanKey; interval: Interval } | null {
  if (!cents) return null;
  for (const p of SOLD_PLANS(plans)) {
    if (p.monthlyCents === cents) return { id: p.id, interval: 'month' };
    if (p.annualCents > 0 && p.annualCents === cents) return { id: p.id, interval: 'year' };
  }
  return null;
}

/** Has this plan ever been sold at this amount? */
export const soldAt = (id: string, cents: number | undefined): boolean => {
  const p = planDef(id);
  return !!p && !!cents && ((p.kind === 'self' && (p.monthlyCents === cents || (p.annualCents > 0 && p.annualCents === cents))) || (LEGACY_CENTS[p.id] ?? []).includes(cents));
};

/* ── The read the screens draw ───────────────────────────────────────────── */

export interface MeterReading {
  id: MeterId;
  used: number;
  limit: number;
  /** For workflows_per_project: the project with the most, by name. */
  note?: string;
}

/** How full a meter is, 0..1; unlimited is 0 (nothing to fill). */
export function fill(r: Pick<MeterReading, 'used' | 'limit'>): number {
  if (isUnlimited(r.limit)) return 0;
  if (r.limit === 0) return r.used > 0 ? 1 : 0;
  return Math.min(1, r.used / r.limit);
}

/* ── Office mode and AI staff: add-ons on any paid plan ──────────────────────
 *
 * docs/claude/office.md; the owner's prices of 2026-12-16 (docs/office-mode/
 * SPEC.md), "kept as low as the running cost allows". Three things, billed
 * together on one monthly bill per subscriber (lib/officeBill.ts) so card and
 * PayFast fees are paid once rather than per $5 employee:
 *
 *   OFFICE_PLANS   the 3D office, sold by how many workspaces (companies) it
 *                  holds. No rental is a one-workspace office, free.
 *   STAFF_ROLES    a monthly salary per AI employee, each with its own work
 *                  allowance a month (StaffRole.allowance).
 *   CALLER_PLANS   AI phone call minutes, its own plan; the carrier's half of
 *                  a call stays on the customer's own Twilio.
 *
 * Each price is in two currencies, both the owner's own figures: US cents for
 * card checkout on the operator's processor, whole rupees for PayFast (which
 * takes whole rupees). The rupee price is not a conversion of the dollar one
 * and must never be computed from it. Yearly is ten months' price, as the
 * plans above. Never write one of these numbers anywhere else.
 */
export type OfficeCurrency = 'USD' | 'PKR';
export const OFFICE_CURRENCIES: OfficeCurrency[] = ['USD', 'PKR'];

export interface AddOnPrice { usdCents: number; pkr: number }

export type OfficePlanId = 'small' | 'team' | 'hq';
export interface OfficePlan extends AddOnPrice { id: OfficePlanId; name: string; workspaces: number }
export const OFFICE_PLANS: OfficePlan[] = [
  { id: 'small', name: 'Small office', workspaces: 3, usdCents: 900, pkr: 1_999 },
  { id: 'team', name: 'Team floor', workspaces: 10, usdCents: 1_900, pkr: 4_999 },
  { id: 'hq', name: 'Headquarters', workspaces: 15, usdCents: 2_900, pkr: 6_999 },
];
/** No rental: one workspace's office, free — the customer pays only salaries. */
export const FREE_OFFICE = { name: 'One-workspace office', workspaces: 1 };

/**
 * What a staff member's work is counted in. The plan meter beside it, when
 * there is one, is where the same work also counts for the subscriber's plan
 * — only where the thing counted is what the staff member made. `designs` has
 * no plan meter: a design is drawn in the browser (Graphics Designer) and its
 * AI copy is already an AI credit, so a second plan meter would count one
 * thing twice (the spec's "a designs meter if none counts designs" is this
 * staff allowance).
 */
export type StaffUnit = 'replies' | 'emails' | 'posts' | 'invoices' | 'designs' | 'shorts' | 'render_min' | 'call_min';
export interface StaffAllowance { unit: StaffUnit; label: string; amount: number; meter: MeterId | null }

export type StaffRoleId = 'manager' | 'receptionist' | 'email_marketer' | 'social_manager' | 'accounts' | 'designer' | 'video_editor';
export interface StaffRole extends AddOnPrice {
  id: StaffRoleId;
  title: string;
  /** One line for the catalogue card. */
  does: string;
  /** The interview: one sample task, done in the workspace's own brand before paying. */
  interview: string;
  allowance: StaffAllowance[];
  /** Working hours a month included in the salary: the AI work this staff
   *  member does (tasks, goals, talk, weekly ideas) is measured against it in
   *  STAFF_WORK_MINUTES. Past it, the customer is asked to buy overtime. */
  hours: number;
  /** Managers only: how many staff one can oversee. */
  oversees?: number;
  /** Where its work is finished in the app, for "Open in …"; null when the
   *  drafts stay on the staff page (no general invoices module exists). */
  module: { path: string; label: string } | null;
}
export const STAFF_ROLES: StaffRole[] = [
  { id: 'manager', title: 'Manager', usdCents: 1_500, pkr: 2_999, oversees: 6, allowance: [], hours: 40,
    does: 'Turns your goals into tasks for the staff, sends a morning summary at 9 AM and raises problems early.',
    interview: 'Write a one-week plan for this business: three goals and the first task for each kind of staff member.',
    module: { path: '/autopilot', label: 'AI Autopilot' } },
  { id: 'receptionist', title: 'Receptionist', usdCents: 500, pkr: 999, hours: 50,
    allowance: [{ unit: 'replies', label: 'replies', amount: 500, meter: null }],
    does: 'Drafts replies to chat and inbox messages for you to approve.',
    interview: 'Draft a friendly reply to a new enquiry asking what this business offers and how to get started.',
    module: { path: '/conversations', label: 'Unified Inbox' } },
  { id: 'email_marketer', title: 'Email marketer', usdCents: 500, pkr: 999, hours: 40,
    allowance: [{ unit: 'emails', label: 'AI emails', amount: 1_000, meter: 'ai_emails' }],
    does: 'Writes follow-ups and campaign emails; nothing is sent until you approve it.',
    interview: 'Write a short follow-up email to someone who enquired last week and has not replied.',
    module: { path: '/marketing', label: 'Email campaigns' } },
  { id: 'social_manager', title: 'Social media manager', usdCents: 500, pkr: 999, hours: 20,
    allowance: [{ unit: 'posts', label: 'posts', amount: 60, meter: 'social_posts' }],
    does: 'Plans and writes social posts in your brand for you to approve.',
    interview: 'Write three social media posts for this business for the coming week.',
    module: { path: '/social-creator', label: 'Graphics Designer & Editor' } },
  { id: 'accounts', title: 'Accounts and invoicing', usdCents: 500, pkr: 999, hours: 30,
    allowance: [{ unit: 'invoices', label: 'invoices and reminders', amount: 200, meter: null }],
    does: 'Drafts invoices and polite payment reminders; nothing goes out without your OK.',
    interview: 'Write a polite reminder for an invoice that is seven days overdue.',
    module: null },
  { id: 'designer', title: 'Graphics designer', usdCents: 2_000, pkr: 3_999, hours: 40,
    allowance: [{ unit: 'designs', label: 'designs', amount: 100, meter: null }],
    does: 'Briefs and words designs (posters, ads, social graphics) in your brand, ready for the Graphics Designer.',
    interview: 'Write the brief and the words for one poster advertising this business’s main service.',
    module: { path: '/social-creator', label: 'Graphics Designer & Editor' } },
  { id: 'video_editor', title: 'Video editor', usdCents: 2_500, pkr: 4_999, hours: 40,
    allowance: [
      { unit: 'shorts', label: 'AI Shorts', amount: 30, meter: 'ai_shorts' },
      { unit: 'render_min', label: 'render minutes', amount: 120, meter: 'render_minutes' },
    ],
    does: 'Plans and scripts Shorts from your recordings in AI Video Studio.',
    interview: 'Write a 30-second script for a short video introducing this business.',
    module: { path: '/video-studio', label: 'AI Video Studio' } },
];

export type CallerPlanId = 'caller_100' | 'caller_300' | 'caller_1000';
export interface CallerPlan extends AddOnPrice { id: CallerPlanId; name: string; minutes: number }
export const CALLER_PLANS: CallerPlan[] = [
  { id: 'caller_100', name: 'Caller 100', minutes: 100, usdCents: 1_500, pkr: 2_999 },
  { id: 'caller_300', name: 'Caller 300', minutes: 300, usdCents: 3_500, pkr: 6_999 },
  { id: 'caller_1000', name: 'Caller 1,000', minutes: 1_000, usdCents: 9_900, pkr: 19_999 },
];

/**
 * Working hours: what each piece of a staff member's AI work takes from the
 * hours in their salary (StaffRole.hours). A fixed time per kind of work, not
 * a token count, so the customer can see in advance what a month holds ("a
 * task is 6 minutes"). Each is one AI call on the operator's key.
 *
 * Staff work is paid for by the salary, so it does not also spend the
 * workspace's AI credits (`ai_requests`) — the owner's decision of
 * 2026-12-16. The interview, before anyone is hired, still does.
 */
export type StaffWork = 'task' | 'goal' | 'talk' | 'ideas';
export const STAFF_WORK_MINUTES: Record<StaffWork, number> = { task: 6, goal: 6, talk: 1, ideas: 6 };

/**
 * Overtime: extra working hours for one staff member, bought when their
 * month's hours are used up. Good to the end of the calendar month they are
 * paid in (hours, like allowances, count per calendar month); a one-off
 * charge on its own bill, never recurring. The customer is asked — nothing
 * is bought for them.
 */
export type OvertimePackId = 'ot_10' | 'ot_25' | 'ot_60';
export interface OvertimePack extends AddOnPrice { id: OvertimePackId; hours: number }
export const OVERTIME_PACKS: OvertimePack[] = [
  { id: 'ot_10', hours: 10, usdCents: 200, pkr: 499 },
  { id: 'ot_25', hours: 25, usdCents: 400, pkr: 999 },
  { id: 'ot_60', hours: 60, usdCents: 800, pkr: 1_999 },
];
export const overtimePack = (id: string): OvertimePack | undefined => OVERTIME_PACKS.find(p => p.id === id);

/** The 7-day trial's office: a free small office with one manager and two other staff. */
export const OFFICE_TRIAL = { office: 'small' as OfficePlanId, managers: 1, staff: 2 };

export const officePlan = (id: string): OfficePlan | undefined => OFFICE_PLANS.find(p => p.id === id);
export const staffRole = (id: string): StaffRole | undefined => STAFF_ROLES.find(r => r.id === id);
export const callerPlan = (id: string): CallerPlan | undefined => CALLER_PLANS.find(p => p.id === id);

/** A price in one currency's own unit: US cents, or whole rupees. Yearly is ten months. */
export const addOnPrice = (p: AddOnPrice, currency: OfficeCurrency, interval: Interval = 'month'): number =>
  (currency === 'PKR' ? p.pkr : p.usdCents) * (interval === 'year' ? 10 : 1);

/** "$9" / "Rs 1,999" — from the unit addOnPrice returns. */
export const formatAddOn = (amount: number, currency: OfficeCurrency): string =>
  currency === 'PKR' ? `Rs ${Math.round(amount).toLocaleString('en-US')}` : `$${dollars(amount)}`;
