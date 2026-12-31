/**
 * The public site.
 *
 * It is the whole of protectedcentral.com. The product is a separate hostname,
 * app.protectedcentral.com, and every way in from here — sign in, sign up, the
 * hero buttons — is a link across to it. services/hosts.ts owns that decision
 * so the same bundle still runs as one site on localhost.
 *
 * The shape is the one a modern platform site has settled on, and it is that
 * shape for a reason: a visitor deciding between platforms is counting, and a
 * wall of tiles each containing a real screen answers "how much is in here"
 * faster than any paragraph. So the spine of the page is AI Autopilot, then
 * three chapters — get leads, close deals, scale — each a module per block,
 * each module shown being used: a short looping recording of the real app in
 * dark mode, a pointer clicking and typing (clips.ts, ClipPlayer; owner,
 * 2026-11-18, in place of the reels of stills).
 *
 * Every recording and screenshot is of the running application against a
 * seeded sample workspace (scripts/site-clips.mts, scripts/site-reels.mts).
 * Nothing here is a mock-up, and when a module changes it is re-recorded
 * rather than redrawn.
 *
 * What this page will not do is invent evidence. There are no customer counts,
 * no star ratings and no testimonials, because there is nothing yet to base
 * them on — and a page whose entire argument is "we show you our working"
 * cannot open with a number nobody counted. Where a site of this shape would
 * carry a wall of reviews, this one carries a wall of what the software
 * actually does, which is checkable.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FOUNDER, SUPPORT_EMAIL } from './company';
import { ArrowRight, ArrowUpRight, Check, Sparkles, Send, MousePointerClick, Users, BarChart3, Building2, Lock, Palette, ShieldCheck, Mail, MessageSquare, Image as ImageIcon, FileText, LayoutTemplate, Wand2, Globe, Search, Rss, PlaySquare, Mic, GitBranch, PenLine, ClipboardList, Calendar, KeyRound, Eye, Workflow, CalendarCheck, Thermometer, Home, Stethoscope, ShoppingBag, LayoutDashboard, Menu, X } from 'lucide-react';
import { ProtronMark, type IconLike } from '../Protron/ProtronAvatar';
import { LogoMark } from '../shared/Logo';
import { appHref, isCrossOrigin } from '../../services/hosts';
import { featureReady } from '../../services/features';
import { TEMPLATES } from '../Autopilot/workflowTemplates';
import { useReveal, useRevealGroup } from './useReveal';
import Starfield from './Starfield';
import ClipPlayer from './ClipPlayer';
import WorksWith from '../shared/WorksWith';
import { CLIPS, type ClipKey } from './clips';
import { serviceShown, anyServiceShown } from './siteFeatures';
import HelpLauncher from '../shared/HelpLauncher';
import LaunchFilm from './LaunchFilm';
import AutopilotDemo from './AutopilotDemo';
import PlatformDemo from './PlatformDemo';
import { ProtronSection, WhatsNew } from './ProtronSection';
import { UpcomingSection } from './UpcomingSection';
import ProspectingShowcase from './ProspectingShowcase';
import FeatureStage from './FeatureStage';
import CloudSection from './CloudSection';
import { useFilmStep } from './useFilmStep';
import SolutionsSection, { type FindRequest } from './SolutionsSection';
import FaqSection from './FaqSection';
import HomePricing from './HomePricing';
import ServiceOffers from './ServiceOffers';
import { rememberArrival, strategyCallHref } from '../../services/strategyCall';
import { track } from '../../services/funnel';
import { motionReduced } from '../../services/motion';
import { INDUSTRY_PAGES } from '../../../worker/src/lib/industryPages';
import './site.css';
import './industry.css';

/* ── The tiles ───────────────────────────────────────────────────────────── */

/**
 * One module, as it appears in a chapter grid.
 *
 * `tone` is the tile's colour and `span` its width in grid columns. Both are
 * data rather than taste: a grid where every tile is the same size and colour
 * reads as a table, and the eye needs somewhere to land first in each row.
 *
 * `clip` names the module's recording in clips.ts: the module being used,
 * not a photograph of its page.
 */
interface Tile {
  id: string;
  title: string;
  body: string;
  clip: ClipKey;
  tone: 'ink' | 'lime' | 'mint' | 'forest' | 'slate' | 'moss' | 'paper';
  span?: 2 | 3;
  icon: typeof Send;
}

interface Chapter {
  id: string;
  eyebrow: string;
  lead: string;
  /** The half of the heading that carries the gradient. */
  emph: string;
  body: string;
  pills: string[];
  tiles: Tile[];
}

const CHAPTERS: Chapter[] = [
  {
    id: 'leads',
    eyebrow: 'Find the work',
    lead: 'Get more',
    emph: 'leads.',
    body: 'Every place a lead can come from — sites, funnels, posts and forms — with the people '
      + 'they bring in kept in one list.',
    pills: ['Pages on your own domain', 'Posts drafted for you', 'Everyone in one list'],
    tiles: [
      {
        id: 'contacts', title: 'Contacts', tone: 'slate', icon: Users, clip: 'contacts',
        body: 'Everyone you have spoken to, with custom fields, notes, tasks and the full history on '
          + 'one page — and the next thing worth doing for each of them.',
      },
      {
        id: 'websites', title: 'Websites & funnels', tone: 'paper', icon: LayoutTemplate, clip: 'websites',
        body: 'Whole sites and multi-step funnels from templates, edited in place and published on your own domain.',
      },
      {
        id: 'social', title: 'Graphics Designer & Editor', tone: 'moss', icon: ImageIcon, clip: 'graphics',
        body: 'Posts on the right canvas for each platform, in your colours, editable before they go.',
      },
      {
        id: 'engagement', title: 'Customer Engagement', tone: 'lime', icon: ClipboardList, clip: 'engagement',
        body: 'Forms that file the contact, live help on your website, and a ticket for anybody who needs help.',
      },
    ],
  },
  {
    id: 'deals',
    eyebrow: 'Do the work',
    lead: 'Close more',
    emph: 'deals.',
    body: 'The pipeline, the follow-up, the calendar and every reply in one place — so the next step '
      + 'happens whether or not anybody remembers it.',
    pills: ['Stages you define', 'Replies end the cadence', 'Sends with nobody logged in'],
    tiles: [
      {
        id: 'pipelines', title: 'Pipelines', tone: 'ink', icon: BarChart3, clip: 'pipelines',
        body: 'Stages you define, dragged straight across. Open value and the same value weighted by '
          + 'probability, counted from your own records.',
      },
      {
        id: 'marketing', title: 'Email campaigns', tone: 'lime', icon: Mail, clip: 'campaigns',
        body: 'Campaigns and multi-step cadences on your own mailbox that stop the moment somebody answers. '
          + 'The server sends them, so a scheduled campaign goes out with every tab closed.',
      },
      {
        id: 'calendar', title: 'Booking pages', tone: 'mint', icon: Calendar, clip: 'booking',
        body: 'Your own booking page in your visitors’ time zones, edited beside the real thing, with every booking on the calendar.',
      },
      {
        id: 'inbox', title: 'Unified Inbox', tone: 'paper', icon: MessageSquare, clip: 'inbox',
        body: 'Every mailbox in one list, each message with its contact, answered without leaving it.',
      },
    ],
  },
  {
    id: 'scale',
    eyebrow: 'Sell the work',
    lead: 'Scale your business',
    emph: 'faster.',
    body: 'A workspace per client, your name on all of it, and a schedule that runs whether or not '
      + 'anyone is watching.',
    pills: ['A sub-account per client', 'White-label per client', 'Enforced on the server'],
    tiles: [
      {
        id: 'agency', title: 'Agency & white-label', tone: 'forest', icon: Building2, clip: 'agency',
        body: 'Its own contacts, pipelines, campaigns and calendar for every client, under your product name. '
          + 'A workspace you do not own is refused by the API, not merely hidden by the interface.',
      },
      {
        id: 'analytics', title: 'Reports', tone: 'slate', icon: BarChart3, clip: 'reports',
        body: 'Every figure read live from the module that owns it — leads, deliverability and where they came '
          + 'from. A rate over four sends is not shown as a rate.',
      },
    ],
  },
];

/* ── AI Autopilot, the part that is new ──────────────────────────────────── */

/**
 * What a visitor needs to know about Autopilot, one line each.
 *
 * Every line is something a customer can do today, on the live product. The
 * template count is read from the library so it cannot drift from it.
 */
const AUTOPILOT = [
  { icon: Mic, title: 'Say what you want', body: 'Type a sentence, say it out loud, or hand it your files and website. It asks only the questions it could not answer itself.' },
  { icon: Workflow, title: 'Approve the blueprint', body: 'You read exactly what it will build — every workflow, every step — and change it in a sentence before anything exists.' },
  { icon: GitBranch, title: 'See every branch', body: 'Workflows are drawn the way they run, each fork labelled Yes or No and every path joined up.' },
  { icon: PenLine, title: 'Edit any step in place', body: 'The pen on a step opens that step alone, with your real forms, tags and stages to pick from — or a new form made on the spot.' },
  { icon: LayoutTemplate, title: `${TEMPLATES.length} ready-made workflows`, body: 'Filed by the problem they solve — missed calls, quotes gone quiet, missed appointments, daily posts — each previewed in full first.' },
  { icon: ShieldCheck, title: 'Nothing sends unasked', body: 'Anything that emails or texts starts as a draft. What each business workspace may do on its own is a setting you can change.' },
];

/* What a project's board says as it works — the kind of line it writes, shown
   beside the screens on a wide window. Illustrations of the events, not figures:
   no counts, because a number here reads as somebody's result. (20 is the real
   size of an outreach batch, not a tally.) */
const AUTOPILOT_CHIPS = [
  { icon: Workflow, title: 'Workflows built', sub: 'From one sentence, waiting for your yes' },
  { icon: Mail, title: 'Follow-ups ready', sub: 'Each batch of 20 waits for approval' },
  { icon: CalendarCheck, title: 'Call booked', sub: 'A reply became a meeting' },
  { icon: ImageIcon, title: 'Posts drafted', sub: 'In your colours, for tomorrow' },
];

/* ── The chain, as a diagram ─────────────────────────────────────────────── */

/* What an Autopilot agent reads, and where what it makes lands. Both lists are
   the ones the server runs (worker/src/lib/projectAgents.ts) — a source or an
   output added here without one there would be a promise. */
const SOURCES = [
  { icon: Wand2, label: 'Your portfolio' },
  { icon: Globe, label: 'A web page' },
  { icon: Search, label: 'A web search' },
  { icon: Rss, label: 'A news feed' },
  { icon: PlaySquare, label: 'A YouTube channel' },
];

const CHAIN = [
  { icon: ImageIcon, label: 'Social posts', where: 'Graphics Designer & Editor' },
  { icon: FileText, label: 'Blog posts', where: 'Blog' },
  { icon: Mail, label: 'Email campaigns', where: 'Campaigns' },
  { icon: MessageSquare, label: 'Follow-ups', where: 'When a lead arrives' },
];

/* ── What it actually does, in place of testimonials ─────────────────────── */

const CAPABILITIES: { group: string; icon: IconLike; items: string[] }[] = [
  { group: 'Automate', icon: ProtronMark, items: ['AI Autopilot Business Workspaces', `${TEMPLATES.length} workflow templates`, 'Branching workflows', 'Scheduled AI agents', 'Voice messages, written out'] },
  {
    group: 'Reach', icon: Send,
    /* Prospect search is held back on the live site (services/features.ts). A
       wall of "what it does" cannot list what it does not do yet. */
    items: ['Email sequences', 'One-to-one email', 'SMS with consent and STOP', 'Deliverability & warm-up', 'Campaigns to saved lists'],
  },
  /* Prospect search is held back wherever `featureReady` says so; a wall of
     "what it does" cannot list what it does not do yet. */
  ...(featureReady('prospects') ? [{
    group: 'Prospect', icon: Search,
    items: ['AI Prospecting from one sentence', 'Open business directories', 'Contact emails, checked', 'Email verification', 'Daily prospecting on AI Autopilot'],
  }] : []),
  /* The online shop is in the incubator (docs/INCUBATOR.md): listed only where it is on. */
  { group: 'Convert', icon: MousePointerClick, items: ['Funnels', 'Websites', 'Forms & surveys', 'Booking pages', ...(featureReady('online-shop') ? ['Online shop & checkout'] : [])] },
  { group: 'Manage', icon: Users, items: ['Contacts', 'Pipelines', 'Conversations', 'Calendar', 'Support tickets'] },
  /* AI Shorts is in the incubator (`video-studio`): named only where it is switched on. */
  { group: 'Create', icon: Sparkles, items: ['Graphics Designer & Editor', 'Blog automation', ...(featureReady('video-studio') ? ['AI Shorts'] : []), 'Content library', 'Brand overlays'] },
  { group: 'Run it as an agency', icon: Building2, items: ['Sub-accounts', 'White-label branding', 'Per-client billing', 'Role-based access', 'Isolated data'] },
];

const OWNERSHIP: { icon: typeof Send; title: string; body: string; clip: ClipKey }[] = [
  { icon: Send, title: 'Your mailbox', clip: 'mailbox', body: 'Gmail, Microsoft 365, Brevo or anything that speaks SMTP. Stored encrypted on the server, used only to send your mail, never handed back to a browser.' },
  { icon: ShieldCheck, title: 'Your domain', clip: 'domain', body: 'SPF, DKIM and DMARC checked against your own domain — and written for you when Cloudflare is connected.' },
  { icon: Palette, title: 'Your name', clip: 'agency', body: 'White-label the product name, logo and colour per client, so what they log into looks like yours.' },
  { icon: Lock, title: 'Your data', clip: 'data', body: 'One workspace per client, isolated on the server. Naming somebody else’s workspace is refused, not hidden.' },
];

/* ── Security, on the home page ──────────────────────────────────────────
   Four things that are true of the running product, each backed by a section
   of the Trust Center (/security). No certifications, no "unhackable". */
const TRUST: { icon: typeof Send; title: string; body: string }[] = [
  { icon: Lock, title: 'Workspace protection', body: 'Business information is separated between workspaces, and every request is checked on the server against who is signed in.' },
  { icon: KeyRound, title: 'Secure access', body: 'Hashed passwords, optional 2-step sign-in, limits on password guessing, and a list of every device signed in to your account.' },
  { icon: Eye, title: 'Visibility & control', body: 'See sign-ins and account changes, sign devices out, manage who can open a workspace, and export or delete your data.' },
  { icon: Sparkles, title: 'Responsible AI processing', body: 'AI is given the material for the task you asked for, not your workspace — and the Security page lists exactly what goes where.' },
];

/* ── Small pieces ────────────────────────────────────────────────────────── */

/**
 * The extra attributes a link to the app needs.
 *
 * On the marketing host these go to another origin and want `rel="noopener"`;
 * on localhost the same bundle serves both, so the link is same-origin and the
 * attribute would be noise. hosts.ts decides, per href.
 */
const cross = (href: string) => (isCrossOrigin(href) ? { rel: 'noopener' as const } : {});

/**
 * The one primary call to action, worded the same everywhere: "Start free".
 * The audit found seven different labels for this one act; a visitor reading
 * "Create your account" after "Try it free" wonders whether they differ.
 */
export function StartFree({ size = '', where = '' }: { size?: '' | 'lg' | 'sm'; where?: 'hero' | '' }) {
  const href = appHref('/signup');
  return (
    <a className={`dc-btn dc-btn-primary${size ? ` dc-btn-${size}` : ''}`} href={href} {...cross(href)}
      onClick={() => { if (where === 'hero') track('hero_cta_clicked'); track('trial_cta_clicked'); }}>
      Start free <ArrowRight size={size === 'lg' ? 16 : 15} />
    </a>
  );
}

/** What starting costs, said beside every button that starts it. */
export const TrialNote = ({ light = false }: { light?: boolean }) => (
  <p className={`dc-trial-note${light ? ' light' : ''}`}>
    {['7 days free', 'No card required', 'Nothing sends until you approve it'].map(t => <span key={t}><Check size={13} /> {t}</span>)}
  </p>
);

/* A chapter is a feature stage: its modules' recordings in one wide player,
   one after another, and each module as a block under it that plays its own. */
function ChapterBlock({ c, onFind }: { c: Chapter; onFind: () => void }) {
  return (
    <FeatureStage
      id={c.id}
      className="dc-chapter-stage"
      eyebrow={c.eyebrow}
      title={<>{c.lead} <em>{c.emph}</em></>}
      body={c.body}
      label={`${c.lead} ${c.emph}`}
      clips={c.tiles.map(t => CLIPS[t.clip])}
      features={c.tiles.map(t => ({ icon: t.icon, title: t.title, body: t.body, module: CLIPS[t.clip].module }))}
    >
      <div className="dc-cta-pair">
        <StartFree />
        <button type="button" className="dc-btn dc-btn-outline" onClick={onFind}>Find my solution</button>
      </div>
      <div className="dc-pills">
        {c.pills.map(p => <span key={p} className="dc-pill"><Check size={11} /> {p}</span>)}
      </div>
    </FeatureStage>
  );
}

/* ── The page ────────────────────────────────────────────────────────────── */

export default function SiteHome() {
  /* Campaign tags this visit arrived with, for the strategy call's source. */
  useEffect(() => { rememberArrival(); }, []);
  /* The managed services are in the incubator (siteFeatures.ts): each card and
     link only where its switch is on. */
  const services = anyServiceShown();
  /* Protron on every screen is held back to the testing site (features.ts);
     the Protron, film and What's new sections say only what this host's app does. */
  const agent = featureReady('protron-hands');
  const [stuck, setStuck] = useState(false);
  const [tab, setTab] = useState(0);

  /* Find my solution lives open in the "What do you want to grow?" section
     (SolutionsSection.tsx). Every button for it scrolls there; a pick
     ("Build this", `#find=<solution>`) starts it again with that outcome
     chosen. `#find` (or `#find=<solution>`) does the same from a link. */
  const fromHash = (h: string): string | null => { const m = /^#find(?:=([a-z-]+))?$/.exec(h); return m ? m[1] ?? '' : null; };
  const [find, setFind] = useState<FindRequest>(() => {
    try {
      const pick = fromHash(location.hash);
      return pick === null ? { pick: '', n: 0, call: 0 } : { pick, n: pick ? 1 : 0, call: 1 };
    } catch { return { pick: '', n: 0, call: 0 }; }
  });
  const toWizard = useCallback((smooth: boolean) => {
    document.getElementById('find')?.scrollIntoView({ block: 'start', behavior: smooth && !motionReduced() ? 'smooth' : 'auto' });
  }, []);
  const openWizard = useCallback((pick = '', from = '') => {
    if (from === 'hero') track('hero_cta_clicked');
    setFind(f => (pick ? { pick, n: f.n + 1, call: f.call + 1 } : { ...f, call: f.call + 1 }));
    toWizard(true);
  }, [toWizard]);
  useEffect(() => {
    track('homepage_view');
    /* Arrived on a #find link: the browser looked for the anchor before the
       page had drawn it. */
    if (find.call) requestAnimationFrame(() => toWizard(false));
    const onHash = () => { const pick = fromHash(location.hash); if (pick !== null) openWizard(pick); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on arrival only
  }, []);

  /* The nav is transparent over the hero and solid once you leave it, which is
     the only way a dark translucent bar stays legible over a light page. */
  useEffect(() => {
    const onScroll = () => setStuck(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /*
   * The nav must fit on one line whatever the phone. On a narrow phone with
   * the system text size turned up, the name and both buttons ran past the
   * edge and "Start free trial" was cut off. So it measures itself, the way
   * the app's top bar does — written straight onto the element, because each
   * step has to be laid out and measured in the same frame: `full`, then
   * `tight` (the shield without the name), then `menu` (the links fold into
   * a menu button), then `tiny` (smaller buttons, the trial button's short
   * label). The links never wrap (site.css): when they did, a 760–1200px
   * window showed them on two ragged lines instead of overflowing, so this
   * measurement never saw a problem and never stepped down (owner,
   * 2026-11-21, "the menu items scatter").
   */
  const navRef = useRef<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  /* One list for the bar and the menu, so the two never disagree. */
  const navLinks: { href: string; label: string; cls?: string }[] = [
    { href: '#solutions', label: 'Solutions' },
    { href: '#protron', label: 'Protron' },
    { href: '#autopilot', label: 'How it works' },
    ...(featureReady('prospects') ? [{ href: '#prospecting', label: 'AI Prospecting' }] : []),
    { href: '#scale', label: 'Agencies' },
    { href: '#pricing', label: 'Pricing' },
    ...(services ? [{ href: '#services', label: 'Services', cls: 'ind-nav-link' }] : []),
    { href: '#faq', label: 'FAQ' },
    { href: '/guides', label: 'Guides' },
    { href: '/security', label: 'Security' },
  ];
  /* The menu closes on Escape and on a click anywhere outside the bar. */
  useEffect(() => {
    if (!menuOpen) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    const down = (e: MouseEvent) => { if (!navRef.current?.contains(e.target as Node)) setMenuOpen(false); };
    window.addEventListener('keydown', key);
    window.addEventListener('mousedown', down);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('mousedown', down); };
  }, [menuOpen]);
  useLayoutEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const fit = () => {
      for (const step of ['full', 'tight', 'menu', 'tiny']) {
        el.dataset.fit = step;
        if (el.scrollWidth <= el.clientWidth + 1) return;
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    document.fonts?.ready.then(fit).catch(() => {});
    return () => ro.disconnect();
  }, []);

  const chain = useRevealGroup<HTMLDivElement>('.dc-chain-node');
  const wall = useRevealGroup<HTMLDivElement>('.dc-wall-card');
  const own = useRevealGroup<HTMLDivElement>('.dc-own-card');
  const band = useReveal<HTMLDivElement>();
  const tabs = useRevealGroup<HTMLDivElement>('button');
  const foot = useRevealGroup<HTMLDivElement>(':scope > div');
  const source = useReveal<HTMLDivElement>();
  const flow = useReveal<HTMLDivElement>();

  const heroInner = useRef<HTMLDivElement | null>(null);
  useFilmStep(heroInner);

  return (
    <div className="dc">
      {/* The same help button as inside the app, for somebody deciding whether
          to sign up: a question before buying is the one most worth answering. */}
      <HelpLauncher signedIn={false} />
      {/* The sky everything else is translucent over. */}
      <Starfield />

      {/* ── Nav ── */}
      <header ref={navRef} className={`dc-nav${stuck ? ' stuck' : ''}`}>
        <a className="dc-brand" href="#top">
          <LogoMark size={26} />
          <span>Protected Central</span>
        </a>
        <nav className="dc-links" aria-label="Sections">
          {navLinks.map(l => <a key={l.href} href={l.href} className={l.cls}>{l.label}</a>)}
        </nav>
        <div className="dc-nav-cta">
          <a className="dc-btn dc-btn-ghost" href={appHref('/login')} {...cross(appHref('/login'))}>Sign in</a>
          <a className="dc-btn dc-btn-primary" href={appHref('/signup')} aria-label="Start free" {...cross(appHref('/signup'))} onClick={() => track('trial_cta_clicked')}>
            <span className="dc-cta-long">Start free</span><span className="dc-cta-short" aria-hidden="true">Try free</span>
          </a>
          <button type="button" className="dc-menu-btn" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} aria-controls="dc-menu" onClick={() => setMenuOpen(o => !o)} data-testid="site-menu">
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {menuOpen && <nav id="dc-menu" className="dc-menu-panel" aria-label="Sections">
          {navLinks.map(l => <a key={l.href} href={l.href} className={l.cls} onClick={() => setMenuOpen(false)}>{l.label}</a>)}
        </nav>}
      </header>

      {/* ── Hero ──
             AI Autopilot, working, is the first thing anybody sees: a request
             being typed, the real Autopilot screens underneath it, and the
             things it does surfacing around them. The screens are photographs
             of the product (reels.ts); the prompt and the events are an
             illustration and say nothing about anybody's results. ── */}
      <section className="dc-hero" id="top">
        <div className="dc-hero-glow" aria-hidden="true" />
        <div className="dc-hero-inner" ref={heroInner}>
          {/* The words, as one block: on a laptop or desktop they sit above the
              picture at their own height, the headline on one line, so the
              picture starts on the first screen (site.css, "Three stops"). */}
          <div className="dc-hero-copy">
            <a className="dc-eyebrow dc-ai-pill dc-lead-0" href="#autopilot">
              <Sparkles size={14} /> AI Autopilot<span className="dc-ai-pill-more"> — for businesses, and the agencies that serve them</span> <ArrowRight size={14} />
            </a>
            {/* The outcome first. The page used to open on "Run your agency |
                Resell it as your own", which spoke to resellers; most visitors
                want more customers or less busywork (docs/SITE-CONVERSION.md). */}
            <h1 className="dc-split">
              <span className="dc-lead-l">Describe the outcome</span>
              <i aria-hidden="true" />
              <span className="dc-lead-r">AI builds the system</span>
            </h1>
            <p className="dc-hero-sub dc-lead-1">
              Tell Protected Central what you want your business to accomplish — more leads, daily content,
              follow-up that never slips — and it builds the workflows, shows you every step, and runs them
              for you.
            </p>
            <div className="dc-hero-cta dc-lead-2">
              <StartFree size="lg" where="hero" />
              <button type="button" className="dc-btn dc-btn-outline dc-btn-lg" onClick={() => openWizard('', 'hero')} data-testid="find-solution">
                <Sparkles size={16} /> Find my solution
              </button>
            </div>
            <TrialNote />
          </div>
          {/* The figures in every screen on this page are example data. Said
              once, plainly, where the first of them appears. */}
          <p className="dc-sample-note">Screens and recordings show a sample workspace with example data.</p>
        </div>
      </section>

      {/* ── The launch film, full length and full width, straight under the
             hero's words: the one video at the top of the page (owner,
             2026-11-21 — the hero's own fast-forward reel and the typed
             prompt bar over it were removed, so the first screen shows one
             film, not two competing players). One scroll from the top centres
             it (useFilmStep). ── */}
      <LaunchFilm />

      {/* ── What it connects to, and what it writes for. Two rows, labelled,
             because they are two different claims (WorksWith.tsx). ── */}
      <div className="dc-works">
        <WorksWith title="What it connects to, and what it writes for" partners={false} />
      </div>

      {/* ── The band under the hero.
             Where a site of this shape prints a star rating, this prints
             something that can be checked by opening the product. ── */}
      <div className="dc-band reveal" ref={band}>
        <span>Every module. One login.</span>
        <b>Your mailbox, your domain, your name on it.</b>
      </div>

      {/* ── What do you want to grow? ──
             Find my solution, open on the page, and the ready-made recipes
             under it, each with "Build this" — straight after the proof that
             the product is real, before the tour of how it works. ── */}
      <SolutionsSection find={find} onBuild={k => openWizard(k)} />

      {/* ── What we offer: the five business lines, told apart ──
             Straight after the recipes: a visitor sees at once that there is
             the software they run themselves, and four services we run for
             them, each with its own site. Prices are in the two pricing
             sections further down (HomePricing, ServiceOffers), never mixed. ── */}
      {/* Off the live site while the services are tested (servicesPublic): the
             strip is the software beside four services, so without them it says nothing. */}
      {services && <section className="ind-strip" id="industries" aria-label="What we offer">
        <div className="dc-chapter-head">
          <span className="dc-eyebrow">What we offer</span>
          <h2>Software you run, <em>or services we run for you.</em></h2>
          <p>Protected Central is a CRM and marketing-automation platform you can subscribe to and run yourself. Our team also runs four managed services in it, each with a site of its own.</p>
        </div>
        <div className="ind-strip-cards ind-strip-5">
          <a className="ind-strip-card ind-strip-soft" href="#pricing">
            <span className="dc-tile-icon"><LayoutDashboard size={16} /></span>
            <b>CRM &amp; automation software</b>
            <span>{featureReady('payg') ? 'Pay as you go, or a monthly plan for agencies. You run it yourself.' : 'Self-serve subscriptions: Advanced, Scale or Custom — you run it yourself.'}</span>
            <i>See software pricing <ArrowRight size={13} /></i>
          </a>
          {serviceShown('ecommerce') && <a className="ind-strip-card" href={INDUSTRY_PAGES.ecommerce.path}>
            <span className="dc-tile-icon"><ShoppingBag size={16} /></span>
            <b>E-commerce management</b>
            <span>Shopify, Amazon, eBay and Walmart stores set up and managed for you.</span>
            <i>E-commerce services <ArrowRight size={13} /></i>
          </a>}
          {serviceShown('hvac') && <a className="ind-strip-card" href={INDUSTRY_PAGES.hvac.path}>
            <span className="dc-tile-icon"><Thermometer size={16} /></span>
            <b>HVAC</b>
            <span>Enquiries, estimate follow-up and seasonal reactivation for heating and cooling businesses.</span>
            <i>See the HVAC page <ArrowRight size={13} /></i>
          </a>}
          {serviceShown('roofing') && <a className="ind-strip-card" href={INDUSTRY_PAGES.roofing.path}>
            <span className="dc-tile-icon"><Home size={16} /></span>
            <b>Roofing</b>
            <span>Inquiries, inspections and estimate follow-up for roofing contractors.</span>
            <i>See the roofing page <ArrowRight size={13} /></i>
          </a>}
          {serviceShown('medical-billing') && <a className="ind-strip-card" href={INDUSTRY_PAGES['medical-billing'].path}>
            <span className="dc-tile-icon"><Stethoscope size={16} /></span>
            <b>Medical billing</b>
            <span>Claims, denials, payments and A/R followed through for medical practices.</span>
            <i>See the medical billing page <ArrowRight size={13} /></i>
          </a>}
        </div>
      </section>}

      {/* ── Protron, then the whole platform working ──
             Before the AI Autopilot tour, because Protron is now how most
             people start: they talk to it, and it hands the plan to Autopilot.
             The film is drawn (PlatformDemo.tsx), an illustration with one
             example business and no figures. ── */}
      <ProtronSection agent={agent} />
      <section className="dc-process ptn-film" id="platform-film" aria-label="The whole platform, step by step">
        <div className="dc-chapter-head">
          <span className="dc-eyebrow">See it work</span>
          <h2>The whole platform, <em>start to finish.</em></h2>
          <p>
            One example business, from a conversation with Protron to a payment followed up: AI Autopilot,
            AI Prospecting, campaigns, the booking page, deals and reports. An illustration — the names
            and addresses are made up.
          </p>
        </div>
        <div className="ptn-film-frame"><PlatformDemo agent={agent} /></div>
      </section>

      {/* ── What's new: the features built this month, each only as true as
             this host's app makes it (ProtronSection.tsx). After the film, not
             above the recipes: Find my solution stays where the funnel put it. ── */}
      <WhatsNew agent={agent} />

      {/* ── Coming soon: the incubator's features, badged by this host's
             switches (UpcomingSection.tsx, docs/INCUBATOR.md). ── */}
      <UpcomingSection />

      {/* ── AI Autopilot ──
             First, because it is what the rest is now driven by, and because
             it is the part a visitor has not seen on another platform. ── */}
      <FeatureStage
        id="autopilot"
        className="dc-autopilot-stage"
        eyebrow="AI Autopilot"
        title={<>Describe it once. <em>It builds and runs it.</em></>}
        body={<>Say what the business needs — more enquiries, quotes that do not go quiet, a post every
          morning — and AI Autopilot turns it into workflows you can read, then runs them on the
          server every five minutes, whether or not anybody is logged in.</>}
        label="AI Autopilot"
        clips={[CLIPS.autopilot]}
        features={AUTOPILOT}
        chips={AUTOPILOT_CHIPS}
      />

      {/* ── AI Prospecting ──
             Straight after Autopilot: it is where the people Autopilot writes
             to come from. ── */}
      {featureReady('prospects') && <ProspectingShowcase />}

      {/* ── The three chapters ── */}
      {CHAPTERS.map(c => <ChapterBlock key={c.id} c={c} onFind={() => openWizard()} />)}

      {/* ── The chain ── */}
      <section className="dc-process" aria-label="One outcome, every channel">
        <div className="dc-chapter-head">
          <span className="dc-eyebrow">Agents that work while you do not</span>
          <h2>Your sources in. <em>Every channel out.</em></h2>
          <p>
            An AI Autopilot agent reads what you point it at — your own portfolio, a page, a search of the
            web, a news feed or a YouTube channel — and turns it into posts, articles and campaigns on
            the schedule you choose. Each one lands in the module it belongs to, ready to read.
          </p>
        </div>

        <div className="dc-chain">
          <div className="dc-chain-node dc-chain-source reveal" ref={source}>
            <span className="dc-tile-icon"><ProtronMark size={16} /></span>
            <b>An agent reads</b>
            <small className="dc-chain-sources">
              {SOURCES.map(x => <span key={x.label}><x.icon size={11} /> {x.label}</span>)}
            </small>
          </div>
          <div className="dc-chain-fan" aria-hidden="true" />
          <div className="dc-chain-out stagger" ref={chain}>
            {CHAIN.map(c => (
              <div key={c.label} className="dc-chain-node">
                <span className="dc-tile-icon"><c.icon size={14} /></span>
                <b>{c.label}</b>
                <small>{c.where}</small>
              </div>
            ))}
          </div>
        </div>

        <div className="dc-flow-shot reveal" ref={flow}>
          {/* The agents themselves — not the outreach workflows, which are
              not what this section is about. */}
          <ClipPlayer clips={[CLIPS.agents]} label="A business workspace's agents" />
        </div>
      </section>

      {/* ── Live in the cloud ──
             After the agents, because it answers the question they raise:
             do they stop when I close my laptop? ── */}
      <CloudSection />

      {/* ── Platform / ownership ── */}
      <section className="dc-platform" id="platform">
        <div className="dc-chapter-head">
          <span className="dc-eyebrow">Yours, not ours</span>
          <h2>A single, powerful, <em>white-label platform.</em></h2>
          <p>
            Every third-party call is made from the server, never from the browser. Customer
            credentials are encrypted at rest and are never returned to a page — endpoints report
            whether a secret is set, never what it is.
          </p>
        </div>

        <div className="dc-tabs stagger" role="tablist" aria-label="What you own" ref={tabs}>
          {OWNERSHIP.map((o, i) => (
            <button
              key={o.title}
              role="tab"
              aria-selected={tab === i}
              className={tab === i ? 'on' : ''}
              onClick={() => setTab(i)}
            >
              <o.icon size={14} /> {o.title}
            </button>
          ))}
        </div>

        <div className="dc-own stagger" ref={own}>
          <div className="dc-own-card dc-own-lead" key={tab}>
            <h3>{OWNERSHIP[tab].title}</h3>
            <p>{OWNERSHIP[tab].body}</p>
          </div>
          <div className="dc-own-shot">
            <ClipPlayer key={OWNERSHIP[tab].clip} clips={[CLIPS[OWNERSHIP[tab].clip]]} label={OWNERSHIP[tab].title} />
          </div>
        </div>
      </section>

      {/* ── The wall.
             A site of this shape puts a grid of reviews here. There are none to
             put, so this is what the software does instead — a claim per line,
             each one checkable by opening the product. ── */}
      <section className="dc-wallsec" aria-label="What is in it">
        <div className="dc-chapter-head">
          <span className="dc-eyebrow">All of it, in one login</span>
          <h2>Everything you would otherwise <em>buy five times.</em></h2>
        </div>
        <div className="dc-wall stagger" ref={wall}>
          {CAPABILITIES.map(g => (
            <div key={g.group} className="dc-wall-card">
              <h4><g.icon size={14} /> {g.group}</h4>
              <ul>{g.items.map(i => <li key={i}><Check size={12} /> {i}</li>)}</ul>
            </div>
          ))}
        </div>
      </section>

      {/* ── Security ── */}
      <section className="dc-trust" id="trust" aria-label="Security and privacy">
        <div className="dc-chapter-head">
          <span className="dc-eyebrow">Security &amp; privacy</span>
          <h2>Your business <em>belongs to you.</em></h2>
          <p>Protected Central is built around privacy, access control and secure business operations.</p>
        </div>
        <div className="dc-trust-grid">
          {TRUST.map(t => (
            <div key={t.title} className="dc-trust-card">
              <span className="dc-tile-icon"><t.icon size={15} /></span>
              <h3>{t.title}</h3>
              <p>{t.body}</p>
            </div>
          ))}
        </div>
        <div className="dc-trust-more">
          <a className="dc-btn dc-btn-outline" href="/security">Explore Security &amp; Privacy <ArrowRight size={14} /></a>
        </div>
      </section>

      {/* ── Software pricing, then the managed services — two sections, never one table ── */}
      <HomePricing />
      {services && <ServiceOffers />}

      {/* ── Questions ── */}
      <FaqSection />

      {/* ── Closing call ── */}
      <section className="dc-cta">
        <div className="dc-cta-glow" aria-hidden="true" />
        <h2>Tell it what you want.<br />Watch it get built.</h2>
        <p>Free for 7 days, no card needed. Your workspace is yours alone from the moment it exists.</p>
        <div className="dc-hero-cta">
          <a className="dc-btn dc-btn-light dc-btn-lg" href={appHref('/signup')} {...cross(appHref('/signup'))} onClick={() => track('trial_cta_clicked')}>
            Start free <ArrowUpRight size={16} />
          </a>
          <button type="button" className="dc-btn dc-btn-outline-light dc-btn-lg" onClick={() => openWizard()}>Find my solution</button>
          <a className="dc-btn dc-btn-outline-light dc-btn-lg" href={strategyCallHref('main')}>Book a Strategy Call</a>
        </div>
        {/* What the heading promises, shown: AI Autopilot building a business's
            plan, workflows, posts and replies, step by step (AutopilotDemo.tsx).
            It replaced a reel of the dashboard that showed a whole page shrunk
            into a short, tall strip and nothing being built. */}
        <div className="dc-cta-demo">
          <AutopilotDemo />
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="dc-foot">
        <div className="dc-foot-cols stagger" ref={foot}>
          <div className="dc-foot-brand">
            <a className="dc-brand" href="#top"><LogoMark size={24} /><span>Protected Central</span></a>
            <p>Every step, in the open.</p>
          </div>
          <div>
            <h5>Find</h5>
            <a href="#autopilot">AI Autopilot</a><a href="#autopilot">Workflow templates</a>
            <a href="#leads">Contacts</a><a href="#leads">Websites &amp; funnels</a>
          </div>
          <div>
            <h5>Do</h5>
            <a href="#deals">Pipelines</a><a href="#deals">Email campaigns</a>
            <a href="#deals">Booking pages</a><a href="#deals">Unified Inbox</a>
          </div>
          {/* The written pages the Worker serves (worker/src/lib/seo): plain links, a page load each. */}
          <div>
            <h5>Learn</h5>
            <a href="/features">All features</a><a href="/guides">Guides</a>
            <a href="/compare/crm-and-lead-generation-tools">Explee alternatives</a>
            <a href="/guides/find-businesses-without-a-website">Find clients without a website</a>
            <a href="/guides/cold-email-rules-uk">UK cold email rules</a>
          </div>
          <div>
            <h5>Sell</h5>
            <a href="#scale">Sub-accounts</a><a href="#scale">White-label</a>
            <a href="#scale">Reports</a><a href="#pricing">Software pricing</a>
          </div>
          <div>
            <h5>{services ? 'Managed services' : 'Talk to us'}</h5>
            {serviceShown('ecommerce') && <a href={INDUSTRY_PAGES.ecommerce.path}>E-commerce management</a>}
            {serviceShown('hvac') && <a href={INDUSTRY_PAGES.hvac.path}>HVAC</a>}
            {serviceShown('roofing') && <a href={INDUSTRY_PAGES.roofing.path}>Roofing</a>}
            {serviceShown('medical-billing') && <a href={INDUSTRY_PAGES['medical-billing'].path}>Medical billing</a>}
            <a href={strategyCallHref('main')}>Book a Strategy Call</a>
          </div>
          <div>
            <h5>Account</h5>
            <a href={appHref('/login')} {...cross(appHref('/login'))}>Sign in</a>
            <a href={appHref('/signup')} {...cross(appHref('/signup'))}>Start free</a>
            <a href="#find" onClick={e => { e.preventDefault(); openWizard(); }}>Find my solution</a>
            <a href="/security">Security &amp; privacy</a>
            <a href="/changelog">What’s new</a>
            {/* May break after the @, so the address fits a narrow column. */}
            <a href={`mailto:${SUPPORT_EMAIL}`}>Support: {SUPPORT_EMAIL.split('@')[0]}@<wbr />{SUPPORT_EMAIL.split('@')[1]}</a>
            <a href="/privacy">Privacy policy</a>
            <a href="/terms-of-service">Terms of service</a>
            <a href="/terms">Acceptable use</a>
            <a href="/refund-policy">Refund policy</a>
            <a href="/cookie-policy">Cookie policy</a>
          </div>
        </div>
        <div className="dc-foot-base">
          <span>© {new Date().getFullYear()} Protected Central · Founded by {FOUNDER}</span>
          <span>Sends on your own mailbox. Your data stays in your workspace.</span>
        </div>
      </footer>
    </div>
  );
}
