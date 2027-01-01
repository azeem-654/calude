/**
 * Every module in the product, in one list.
 *
 * There used to be two lists: ten names on the bar and six more hidden behind a
 * "More" button — and three modules (Websites, Billing, Agency) that were in
 * neither and could only be reached by typing the address. A module nobody can
 * find is a module nobody paid for.
 *
 * So: seven groups named after the job you are doing, every module inside one of
 * them, and nothing in a leftover bin. The top bar shows the groups; a group
 * opens on hover, so the whole product is one pointer-move away rather than a
 * click into a drawer. The command palette and the icon rail read this same
 * list, which is why it lives here rather than inside the bar.
 *
 * The labels are the ones a customer would use. "Scheduling" and "Calendar"
 * side by side told nobody which was which; "Booking pages" and "Calendar" do.
 */
import { loadSubAccounts } from '../../services/tenancy';
import { featureReady } from '../../services/features';
import { clientFinder } from '../../services/clientFinder';
import { canJoinAffiliate } from '../../services/nativeApp';
import { saidAgency } from '../../services/businessSetup';
import {
  MessageSquare,
  BarChart3, Building2, Calendar, CalendarClock, CreditCard,
  Globe, Inbox, LayoutDashboard, LayoutTemplate, Newspaper, Palette, Rocket,
  Send, Settings as SettingsIcon, ShieldAlert, Star, TrendingUp, Users,
  type LucideIcon, Package, UserPlus, BadgePercent, Crosshair, BookUser, Clapperboard, Receipt, Handshake, Layers, Stethoscope, Calculator, ClipboardCheck, FileSignature, HardHat, Briefcase, Store, MailCheck, Network } from 'lucide-react';

/* The incubator (docs/INCUBATOR.md): AI Video Studio's editing and Shorts are on the testing site only. */
const VIDEO_STUDIO = featureReady('video-studio');

/* Also incubated (2026-11-18): Reviews, Jobs & revenue, the shop, the trade
   growth service and medical billing. A module that is not open is not in the
   menu, the palette or the rail — its address says "coming soon" (App.tsx). */
const HELD: Record<string, boolean> = {
  '/reputation': !featureReady('reviews'),
  '/jobs': !featureReady('jobs-revenue'),
  '/sell': !featureReady('online-shop'),
  '/marketplaces': !featureReady('marketplace-monitor'),
  '/growth': !featureReady('trade-services'),
  '/snapshots': !featureReady('trade-services'),
  '/rcm': !featureReady('medical-billing'),
  '/estimating': !featureReady('construction'),
  '/design-reviews': !featureReady('construction'),
  '/quotations': !featureReady('construction'),
  '/project-tracker': !featureReady('construction'),
  /* The sun dashboard replaces the office as the main view (docs/protron-sun):
     the office stays built, only its menu entry goes while the sun is on. */
  '/office': !featureReady('office-mode') || featureReady('protron-sun'),
  '/reports': !featureReady('protron-sun'),
  /* Not incubated: cash commissions are kept out of the phone apps so their
     age rating stays general (services/nativeApp.ts). The address goes home. */
  '/affiliate': !canJoinAffiliate(),
};

export interface NavItem {
  path: string;
  label: string;
  /** One line saying what the module is for. Shown in the menu and the palette. */
  desc: string;
  icon: LucideIcon;
  /** Words somebody might search for that are not in the label. */
  aka?: string[];
  /** Kept out of a client login, which must not see the agency's own screens. */
  agencyOnly?: boolean;
  /**
   * The install owner only — not "an agency", which every customer of this
   * product is. Moderating other people's content is the operator's job, and a
   * sub-account must not even see that the screen exists.
   */
  ownerOnly?: boolean;
  /**
   * For somebody who runs other businesses' accounts. Kept out of the menus of
   * a single business until it has a client of its own (audit E6-1: a plumber
   * met "Agency & clients" and "Affiliate program" on day one). Still found by
   * search, which is how a single business that wants it gets there.
   */
  forAgencies?: boolean;
}

/** Whether the agency screens belong in this account's menus: the install
    owner always; anybody else once they run a workspace besides their own. */
export function runsClients(isOwner: boolean, ownAccountId: string | null | undefined): boolean {
  if (isOwner) return true;
  /* Said "Agency" at sign-up (services/businessSetup.ts): they came to run
     clients, so the screens for it are there before the first client is. */
  if (saidAgency()) return true;
  /* The caller passes its own id: this file is loaded by Protron's action
     registry and its tests, which must not pull the session module in. */
  const own = ownAccountId ?? '';
  try { return loadSubAccounts().some(a => a.id && a.id !== own); } catch { return false; }
}

export interface NavGroup {
  id: string;
  label: string;
  /** A group of one is a plain link — no menu, no hover, straight there. */
  path?: string;
  items: NavItem[];
}

const ALL_GROUPS: NavGroup[] = [
  {
    id: 'home',
    label: 'Dashboard',
    path: '/',
    items: [{ path: '/', label: 'Dashboard', desc: 'The week so far, today, and what to do next', icon: LayoutDashboard, aka: ['home', 'overview'] }],
  },
  /* First after the dashboard, because it is the thing that does the work.
     Everything below it is where to go and look at, or override, what it did.
     The bar renders this one differently — see TopNav's `hero` group. */
  {
    id: 'autopilot',
    label: 'AI Autopilot',
    path: '/autopilot',
    items: [{
      path: '/autopilot', label: 'AI Autopilot',
      desc: 'AI Autopilot Business Workspaces — one per business; each finds the work and does it',
      icon: Rocket,
      /* 'sales agent' is here on purpose: that module was folded into this one,
         and somebody who learnt the old name must still find where it went. */
      aka: ['auto', 'brain', 'automation', 'ai', 'run', 'hands off', 'projects', 'project', 'business workspaces', 'business workspace', 'board', 'sales agent', 'agent'],
    }],
  },
  {
    id: 'customers',
    label: 'Customers',
    items: [
      { path: '/contacts', label: 'Contacts', desc: 'Everyone you know, with their whole history — and your lists, one folder per AI Autopilot business workspace', icon: Users, aka: ['people', 'leads', 'crm', 'customers', 'lists', 'contact lists', 'lead lists', 'my leads', 'folders', 'export leads', 'lead directory', 'segments'] },
      { path: '/conversations', label: 'Unified Inbox', desc: 'Every mailbox, plus SMS and chat, in one shared thread', icon: Inbox, aka: ['conversations', 'messages', 'chat', 'email', 'inbox', 'unified'] },
      { path: '/reputation', label: 'Reviews', desc: 'Watch what people say and answer it', icon: Star, aka: ['reputation', 'ratings', 'google reviews'] },
      /* Beside the inbox on purpose: this is where the conversations in that
         inbox come from, and somebody looking for "chat widget" or "support"
         is looking for the same thing from the other end. */
      { path: '/engagement', label: 'Customer Support', desc: 'AI chat, forms, tickets and a widget for any website', icon: MessageSquare, aka: ['customer engagement', 'chat', 'chatbot', 'widget', 'support', 'helpdesk', 'tickets', 'forms', 'knowledge base', 'live chat', 'ai agent'] },
    ],
  },
  {
    id: 'sales',
    label: 'Sales',
    items: [
      { path: '/pipelines', label: 'Deals', desc: 'Move opportunities through to won', icon: TrendingUp, aka: ['pipeline', 'pipelines', 'opportunities', 'kanban'] },
      /* The server ledger behind the growth service's performance fee, and a
         lead-to-revenue tracker for any contractor without one. */
      /* Construction (docs/CONSTRUCTION-PLAN.md): steel estimates from the workspace's own rate library. */
      { path: '/estimating', label: 'Estimating', desc: 'Steel estimates and BOQs for buildings, sheds and tanks, priced from your own rate library', icon: Calculator, aka: ['estimate', 'estimates', 'estimating', 'boq', 'bill of quantities', 'steel', 'tonnage', 'peb', 'shed', 'tank', 'rates', 'rate library', 'construction'] },
      { path: '/design-reviews', label: 'Design reviews', desc: 'The engineer checks drawings and signs each design, with name and PEC number, before it is quoted', icon: ClipboardCheck, aka: ['design', 'design review', 'engineer', 'sign-off', 'approval', 'drawing', 'drawings', 'pec', 'tonnage', 'construction'] },
      { path: '/quotations', label: 'Quotations', desc: 'Branded PDF quotes from approved designs, with your approval limits and online acceptance', icon: FileSignature, aka: ['quote', 'quotes', 'quotation', 'quotations', 'proposal', 'tender', 'acceptance', 'construction'] },
      { path: '/project-tracker', label: 'Project tracker', desc: 'Stages and site photos for each job, the client’s project page, and milestone invoices matched to bank payments', icon: HardHat, aka: ['project', 'projects', 'tracker', 'site', 'supervisor', 'photos', 'stage', 'milestone', 'invoice', 'invoices', 'payment', 'raast', 'bank statement', 'handover', 'construction'] },
      { path: '/jobs', label: 'Jobs & revenue', desc: 'Every inquiry followed to the job and the money collected — quotes, payments and fee statements', icon: Receipt, aka: ['jobs', 'revenue', 'quotes', 'estimates', 'invoices', 'payments', 'performance fee', 'lead to revenue', 'attribution', 'do not call', 'call log'] },
      /* The medical billing service's workbench. Owner-only in the menu (the
         owner's call, 2026-11-07): it is a service run for practices, not a
         self-serve feature, and every other customer — AppSumo's reviewers
         included — met a "synthetic test data only" banner over an empty page,
         which reads as unfinished. /rcm still works for a practice given the
         link; the server, not this menu, decides who sees what. */
      { path: '/rcm', label: 'Medical billing', desc: 'Claims, remittances, denials and appeals, A/R aging and prior authorizations — for practices whose billing we run', icon: Stethoscope, aka: ['rcm', 'revenue cycle', 'claims', 'medical billing', 'remittance', '835', 'era', 'denials', 'appeals', 'a/r', 'accounts receivable', 'aging', 'prior authorization', 'coding', 'clearinghouse', 'practice portal'], ownerOnly: true },
      { path: '/calendar', label: 'Calendar', desc: 'Meetings, bookings and your own time on one grid', icon: Calendar, aka: ['diary', 'schedule', 'appointments'] },
      { path: '/scheduling', label: 'Booking pages', desc: 'Let people book you without the email chain', icon: CalendarClock, aka: ['scheduling', 'calendly', 'availability', 'event types'] },
      /* ── Why the shop sits under Sales ──
         It was called "Sell" and lived in Marketing, where it was next to
         Funnels, Websites and Blog — four things that all build a web page, one
         of which takes money. Nobody could tell from the name what it was, and
         the one word most likely to find it, "shop", was only in the search
         aliases. Under Sales it is beside Deals: the two places money arrives. */
      { path: '/sell', label: 'Online shop', desc: 'Products, collections, orders, discounts, delivery and your storefront', icon: Package, aka: ['sell', 'products', 'orders', 'shop', 'store', 'ecommerce', 'commerce', 'checkout', 'discounts', 'shipping', 'tax', 'storefront', 'ideas', 'dropshipping'] },
      { path: '/marketplaces', label: 'Marketplace monitor', desc: 'Your Amazon, eBay, Etsy, Daraz and other listings, read daily: live, price, in stock', icon: Store, aka: ['marketplace', 'marketplaces', 'amazon', 'ebay', 'etsy', 'daraz', 'autotrader', 'listings', 'buy box', 'price watch', 'channels'] },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    items: [
      { path: '/marketing', label: 'Email campaigns', desc: 'Campaigns, sequences, automations and deliverability', icon: Send, aka: ['marketing', 'newsletter', 'broadcast', 'sequences', 'smtp'] },
      { path: '/funnels', label: 'Funnels', desc: 'Landing pages built to capture a lead', icon: LayoutTemplate, aka: ['landing pages', 'opt-in'] },
      { path: '/websites', label: 'Websites', desc: 'Full sites, built and published from here', icon: Globe, aka: ['site', 'pages', 'web'] },
      { path: '/blog-automation', label: 'Blog & SEO', desc: 'A planned blog that ranks your own pages', icon: Newspaper, aka: ['seo', 'articles', 'content', 'ranking'] },
    ],
  },
  {
    id: 'content',
    label: 'Content',
    items: [
      /* The incubator (`video-studio`): on live this is the Media Library alone — editing and Shorts are held back. */
      VIDEO_STUDIO
        ? { path: '/video-studio', label: 'AI Video Studio', desc: 'Edit and clean a recording, make Shorts, captions, music, posts and quizzes — AI Shorts and Repurposing included', icon: Clapperboard, aka: ['video', 'video editor', 'shorts', 'ai shorts', 'reels', 'tiktok', 'clips', 'podcast', 'webinar', 'captions', 'subtitles', 'thumbnails', 'transcript', 'repurpose', 'repurposing', 'social automation', 'noise', 'music', 'quiz'] }
        : { path: '/video-studio', label: 'Media Library', desc: 'Your pictures, kept for posts, pages and emails', icon: Clapperboard, aka: ['media', 'media center', 'pictures', 'images', 'uploads', 'photos'] },
      { path: '/social-creator', label: 'Graphics Designer & Editor', desc: 'Design and edit social posts, graphics and video thumbnails', icon: Palette, aka: ['post designer', 'social creator', 'graphics', 'graphic designer', 'image editor', 'thumbnail editor', 'canva'] },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    path: '/analytics',
    items: [
      { path: '/analytics', label: 'Reports', desc: 'How every module is performing', icon: BarChart3, aka: ['analytics', 'stats', 'metrics', 'performance'] },
      /* Only while the sun is the home screen (HELD above): the dashboard it replaced. */
      { path: '/reports', label: 'Classic dashboard', desc: 'The dashboard as it was before Protron’s sun: cards, charts and today’s work', icon: BarChart3, aka: ['old dashboard', 'classic dashboard', 'home cards', 'overview'] },
    ],
  },
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      /* Office mode (docs/claude/office.md, incubated as `office-mode`). */
      { path: '/office', label: 'AI office', desc: 'Hire AI staff — a manager, designers, marketers, a receptionist — and walk your 3D office', icon: Briefcase, aka: ['office', 'office mode', '3d office', 'ai staff', 'staff', 'team', 'hire', 'employees', 'manager', 'designer', 'receptionist', 'salary', 'caller'] },
      { path: '/settings', label: 'Settings', desc: 'Your email and SMS, profile, AI engine, integrations and branding', icon: SettingsIcon, aka: ['preferences', 'config', 'account', 'your email', 'email setup', 'smtp', 'sending', 'mailbox', 'twilio', 'sms setup'] },
      { path: '/billing', label: 'Plan & billing', desc: 'Your subscription, invoices and usage', icon: CreditCard, aka: ['invoice', 'subscription', 'payment'] },
      { path: '/affiliate', label: 'Affiliate program', desc: 'Earn 40% of every payment from customers you refer, for as long as they pay', icon: BadgePercent, aka: ['affiliate', 'referral', 'commission', 'partner', 'earn', 'refer'], forAgencies: true },
      { path: '/agency', label: 'Agency & clients', desc: 'Every sub-account you run, in one place', icon: Building2, aka: ['sub-accounts', 'white label', 'clients'], agencyOnly: true, forAgencies: true },
      { path: '/snapshots', label: 'Industry snapshots', desc: 'Choose and install the ready-made setup for each customer’s industry — HVAC, roofing, medical billing, e-commerce, construction — without touching what they already have', icon: Layers, aka: ['snapshot', 'snapshots', 'industry', 'template', 'hvac', 'roofing', 'medical billing', 'ecommerce', 'construction', 'setup', 'provisioning'], ownerOnly: true },
      { path: '/growth', label: 'Growth service', desc: 'Agreements, each customer’s lead-to-revenue ledger and performance-fee statements', icon: Handshake, aka: ['growth service', 'agreements', 'performance fee', 'statements', 'hvac', 'roofing', 'commercial terms'], ownerOnly: true },
      { path: '/signups', label: 'Sign-ups & trials', desc: 'Who signed up, how far they got, and a message or a kickoff call for them', icon: UserPlus, aka: ['signups', 'trial', 'customers', 'onboarding', 'kickoff', 'new users'], ownerOnly: true },
      /* The owner's own lead files. Searched by the owner alone (the server
         refuses anybody else); customers meet them only as "Licensed business
         data" on what their projects' daily prospecting adds. */
      { path: '/lead-directory', label: 'Lead library', desc: 'Your own lead files — search them, and choose whether customers\' business workspaces may draw on them', icon: BookUser, aka: ['lead directory', 'lead library', 'leads database', 'people search', 'licensed data', 'lead files'], ownerOnly: true },
      { path: '/moderation', label: 'Content review', desc: 'Anything held before it went out, and what became of the account', icon: ShieldAlert, aka: ['moderation', 'review', 'held', 'approve', 'suspend', 'abuse', 'policy'], ownerOnly: true },
    ],
  },
].map(g => ({ ...g, items: g.items.filter(i => !HELD[i.path]) })).filter(g => g.items.length > 0);

/**
 * The client finder's menu (services/clientFinder.ts): the screens that find
 * customers and answer them, and nothing else. Picked out of the full list by
 * address, so a screen left out here is off the left menu, the phone's Menu,
 * search and Settings → Features at once, while its address still opens it.
 */
function finderGroups(): NavGroup[] {
  const all = ALL_GROUPS.flatMap(g => g.items);
  const pick = (path: string, over: Partial<NavItem> = {}): NavItem[] => {
    const i = all.find(x => x.path === path);
    return i ? [{ ...i, ...over }] : [];
  };
  return [
    { id: 'home', label: 'Dashboard', path: '/', items: pick('/', { desc: 'People found, emails sent, replies and meetings' }) },
    { id: 'autopilot', label: 'Campaigns', path: '/campaigns', items: [
      { path: '/campaigns', label: 'Campaigns', desc: 'Who each campaign looks for, and who it found', icon: Send, aka: ['campaign', 'outreach', 'cold email', 'import', 'csv', 'targeting'] },
      { path: '/approvals', label: 'Approvals', desc: 'People and emails waiting for your yes', icon: ClipboardCheck, aka: ['approve', 'waiting', 'yes'] },
      { path: '/sent', label: 'Sent', desc: 'Every email that went out', icon: MailCheck, aka: ['sent', 'emails', 'bounced'] },
    ] },
    { id: 'customers', label: 'Replies', items: [
      { path: '/replies', label: 'Inbox', desc: 'Who answered your campaigns, with an answer drafted for each', icon: Inbox, aka: ['replies', 'answers', 'inbox', 'hot leads', 'interested', 'facts', 'auto reply'] },
      ...pick('/conversations', { icon: MailCheck, label: 'My own mailboxes', desc: 'Mail, texts and chat of the mailboxes you connected yourself' }), ...pick('/contacts'), ...pick('/calendar'), ...pick('/scheduling')] },
    { id: 'workspace', label: 'Account', items: [...pick('/settings'), ...pick('/billing'), ...pick('/agency')] },
    /* The operator's own desk. Customer Support is a hidden module for customers; the owner answers them on it. */
    { id: 'owner', label: 'Owner', items: [
      { path: '/sending-network', label: 'Sending network', desc: 'The domains and mailboxes that send every customer’s emails, and their warm-up', icon: Network, aka: ['warm-up', 'warmup', 'mailboxes', 'domains', 'smtp', 'deliverability'], ownerOnly: true },
      ...pick('/engagement', { label: 'Support desk', ownerOnly: true }), ...pick('/signups'), ...pick('/lead-directory'), ...pick('/moderation')] },
  ].filter(g => g.items.length > 0);
}

export const NAV_GROUPS: NavGroup[] = clientFinder() ? finderGroups() : ALL_GROUPS;

/**
 * Modules with their own button on the top bar rather than a row in a menu.
 * AI Prospecting was in both — its lit button beside AI Autopilot and a row
 * under Customers — and the owner asked on 2026-11-18 for the duplicate to go.
 * Still listed here so the command palette finds it by any of its names.
 */
const BAR_ONLY: NavItem[] = [
  { path: '/prospecting', label: 'AI Prospecting', desc: 'Say who to sell to — find businesses, their published emails, checked', icon: Crosshair, aka: ['prospecting', 'find customers', 'prospects', 'leads', 'lead generation', 'find businesses', 'google maps', 'directory', 'lists', 'email finder', 'verify email', 'email verification', 'apollo', 'linkedin'] },
  /* Off the client finder's menu until its own campaigns replace it, but a customer may have a sequence running: search finds it. */
  ...(clientFinder() ? ALL_GROUPS.flatMap(g => g.items).filter(i => i.path === '/marketing' || i.path === '/autopilot') : []),
];

/** The path with any query string taken off, for matching against the router. */
function basePath(path: string): string {
  const q = path.indexOf('?');
  return q === -1 ? path : path.slice(0, q);
}

/**
 * Every module a given login is allowed to see, in menu order.
 *
 * `isOwner` defaults to false, so an owner-only module is hidden unless a
 * caller has actually established that it should not be. That is the right way
 * round for a default: forgetting to pass it hides a screen, rather than
 * showing every customer the one that moderates them.
 */
export function allModules(isClient: boolean, isOwner = false): NavItem[] {
  return [...NAV_GROUPS.flatMap(g => g.items), ...BAR_ONLY]
    .filter(i => !(i.agencyOnly && isClient))
    .filter(i => !(i.ownerOnly && !isOwner));
}

/** Which group the current address belongs to, so its pill can look chosen. */
export function activeGroupId(pathname: string): string | null {
  let best: { id: string; length: number } | null = null;
  for (const g of NAV_GROUPS) {
    for (const item of g.items) {
      const p = basePath(item.path);
      const hit = p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(`${p}/`);
      /* Longest match wins: /settings and /settings?tab=… share a base, and
         /social-creator must not lose to a shorter neighbour. */
      if (hit && (!best || p.length > best.length)) best = { id: g.id, length: p.length };
    }
  }
  return best?.id ?? null;
}

/** True when this menu row should read as the page you are on. */
export function isItemActive(pathname: string, item: NavItem): boolean {
  const p = basePath(item.path);
  return p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(`${p}/`);
}

/**
 * Rank modules against what somebody typed.
 *
 * Label first, then the description, then the words people use that are not on
 * the label — searching "calendly" has to find Booking pages or the palette is
 * only useful to somebody who already knows where everything is.
 */
export function searchModules(query: string, isClient: boolean, isOwner = false): NavItem[] {
  const q = query.trim().toLowerCase();
  const all = allModules(isClient, isOwner);
  if (!q) return all;

  const scored: { item: NavItem; score: number }[] = [];
  for (const item of all) {
    const label = item.label.toLowerCase();
    let score = 0;
    if (label === q) score = 100;
    else if (label.startsWith(q)) score = 80;
    else if (label.includes(q)) score = 60;
    else if ((item.aka ?? []).some(a => a.startsWith(q))) score = 45;
    else if ((item.aka ?? []).some(a => a.includes(q))) score = 35;
    else if (item.desc.toLowerCase().includes(q)) score = 20;
    if (score > 0) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score).map(s => s.item);
}
