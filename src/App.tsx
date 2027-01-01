import { featureReady } from './services/features';
import { serviceShown } from './components/Site/siteFeatures';
import { canJoinAffiliate } from './services/nativeApp';
import Incubated from './components/shared/Incubated';
import { useState, useEffect, lazy, Suspense, type ComponentType } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import TopNav, { IconRail } from './components/Layout/TopNav';
import FinderNav from './components/Finder/FinderNav';
import { clientFinder } from './services/clientFinder';
import LoginScreen from './components/Auth/LoginScreen';
import { checkSession, getSession } from './services/auth';
import { attributeIfPending } from './services/referral';
import { pendingPlan } from './services/sitePlan';
import { trackKnown } from './services/funnel';
import { getActiveAccountId, setActiveAccountId, activeBranding } from './services/tenancy';
import { brandPath, isKnownPublicPath } from '../worker/src/lib/publicPages';
import { isAppHost, isMarketingHost, isStagingHost, isWhiteLabelHost, markWhiteLabelHost, mayBeWhiteLabel, siteAtRoot } from './services/hosts';
import { industryFor, servicesPublic, speaksAsUs } from '../worker/src/lib/industryPages';
import { cachedHost, isSiteHost, pullBranding, resolveHost, type ResolvedHost } from './services/whitelabel';
import { initCloudSync, startCloudRefresh } from './services/serverData';
import { retireBrowserTwilio } from './services/legacyTwilio';
import { Loader } from 'lucide-react';
import ErrorBoundary from './components/shared/ErrorBoundary';
import DueWorkRunner from './components/shared/DueWorkRunner';
import ProspectSync from './components/shared/ProspectSync';
import NativeBridge from './components/shared/NativeBridge';
import { usePhone } from './services/phone';
import { isInstallOwner } from './services/moderation';
import { pendingAppsumo } from './components/AppSumo/pending';
import { STRATEGY_CALL_PATH } from '../worker/src/lib/strategyCall';
import StandingBanner from './components/shared/StandingBanner';
import StagingBanner from './components/shared/StagingBanner';
import { LogoMark } from './components/shared/Logo';
import ReportProblemHost from './components/shared/ReportProblemHost';
import BusinessSetup from './components/Onboarding/BusinessSetup';
import HelpLauncher from './components/shared/HelpLauncher';
import TrialBar from './components/shared/TrialBar';
import CornerHelp from './components/shared/CornerHelp';
import SupportDesk from './components/shared/SupportDesk';
import AiPatienceBar from './components/shared/AiPatienceBar';
import Protron from './components/Protron/Protron';
import { claimIndustryIfPending } from './services/industrySetup';

/*
 * Every screen is its own download, fetched the first time it is opened.
 *
 * The whole product used to arrive as one 4.6 MB script on the first visit —
 * the public home page included — because every route was imported here
 * statically. Now the first screen costs only the shell and itself.
 *
 * A tab left open across a deploy still holds the old build's chunk names, and
 * those files are gone: the import fails. One reload fetches the new build;
 * the session flag stops a chunk that is genuinely missing from reloading
 * forever, and such a failure falls through to the ErrorBoundary instead.
 */
const RELOADED_FOR_CHUNK = 'pc_chunk_reload';
function screen<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  return lazy(() => load().then(
    mod => { try { sessionStorage.removeItem(RELOADED_FOR_CHUNK); } catch { /* storage off */ } return mod; },
    (err: unknown) => {
      try {
        if (!sessionStorage.getItem(RELOADED_FOR_CHUNK)) {
          sessionStorage.setItem(RELOADED_FOR_CHUNK, '1');
          window.location.reload();
          return new Promise<never>(() => { /* the reload replaces this page */ });
        }
      } catch { /* storage off: show the error rather than risk a reload loop */ }
      throw err;
    },
  ));
}

/** What a screen shows while its code arrives: neutral, the same on every
 *  host, so a reseller's client never sees our name flash past. */
function ScreenLoading({ full }: { full?: boolean }) {
  return (
    <div role="status" aria-live="polite" style={{ minHeight: full ? '100vh' : '40vh', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#8a8f98', fontSize: 13, fontWeight: 500 }}>
      <Loader size={15} className="spin" /> Loading…
    </div>
  );
}

const Dashboard = screen(() => import('./components/Dashboard/Dashboard'));
/* The sun dashboard (`protron-sun`, testing only): its own chunk, so the canvas
   scene is downloaded only where it is switched on. */
const ProtronSunPage = screen(() => import('./components/ProtronSun/ProtronSunPage'));
/* The phone layout (components/Mobile): fetched only at phone width, so a
   desktop never downloads it and a phone never downloads the desktop
   dashboard just to open the app. */
const MobileShell = screen(() => import('./components/Mobile/MobileShell'));
const MobileHome = screen(() => import('./components/Mobile/MobileHome'));
const MobileSupport = screen(() => import('./components/Mobile/MobileSupport'));

/* The client finder's home and left menu (`client-finder`, testing only). */
const FinderHome = screen(() => import('./components/Finder/FinderHome'));
const FinderCampaigns = screen(() => import('./components/Finder/FinderCampaigns'));
const NewCampaign = screen(() => import('./components/Finder/NewCampaign'));
const FinderCampaign = screen(() => import('./components/Finder/FinderCampaign'));
const FinderApprovals = screen(() => import('./components/Finder/FinderApprovals'));
const FinderSent = screen(() => import('./components/Finder/FinderSent'));
const FinderInbox = screen(() => import('./components/Finder/FinderInbox'));
const FinderReplyRules = screen(() => import('./components/Finder/FinderReplyRules'));
const SendingNetwork = screen(() => import('./components/Finder/SendingNetwork'));

/** Home: the phone's own on a phone (the full dashboard is ?full=1), the dashboard elsewhere — Protron's sun where `protron-sun` is on. */
function HomeScreen() {
  const phone = usePhone();
  const location = useLocation();
  if (clientFinder()) return <FinderHome />;
  if (phone && !new URLSearchParams(location.search).has('full')) return <MobileHome />;
  return featureReady('protron-sun') ? <ProtronSunPage /> : <Dashboard />;
}

/** Support: the phone's list on a phone; on a computer the full desk already is the list. */
function SupportScreen() {
  return usePhone() ? <MobileSupport /> : <Navigate to="/engagement?tab=inbox" replace />;
}
const Contacts = screen(() => import('./components/Contacts/Contacts'));
const AiProspecting = screen(() => import('./components/Prospecting/AiProspecting'));
const LeadDirectory = screen(() => import('./components/Prospecting/LeadDirectory'));
const Conversations = screen(() => import('./components/Conversations/Conversations'));
const CalendarView = screen(() => import('./components/Calendar/CalendarView'));
const Pipelines = screen(() => import('./components/Pipelines/Pipelines'));
const Marketing = screen(() => import('./components/Marketing/Marketing'));
const CampaignDetail = screen(() => import('./components/AISalesAgent/CampaignDetail'));
const Funnels = screen(() => import('./components/Funnels/Funnels'));
const Websites = screen(() => import('./components/Websites/Websites'));
const SitePreview = screen(() => import('./components/Websites/SitePreview'));
const BlogAutomation = screen(() => import('./components/BlogAutomation/BlogAutomation'));
const FunnelPreview = screen(() => import('./components/Funnels/FunnelPreview'));
const Scheduling = screen(() => import('./components/Scheduling/Scheduling'));
const BookingPage = screen(() => import('./components/Scheduling/BookingPage'));
const Analytics = screen(() => import('./components/Analytics/Analytics'));
const Reputation = screen(() => import('./components/Reputation/Reputation'));
const Settings = screen(() => import('./components/Settings/Settings'));
/* Lazy: the studio is large and most sessions never open it. */
const VideoStudio = screen(() => import('./components/VideoStudio/VideoStudio'));
const SocialCreator = screen(() => import('./components/SocialCreator/SocialCreator'));
const PostEditor = screen(() => import('./components/SocialCreator/PostEditor'));
/* Lazy: the template editor brings its own fonts and renderer, and most visits never open it. */
const DesignStudio = screen(() => import('./components/SocialCreator/design/DesignStudio'));
const AgencyDashboard = screen(() => import('./components/Agency/AgencyDashboard'));
const ClientBilling = screen(() => import('./components/Billing/ClientBilling'));
/* While the client finder is on, the public home and prices are its own (Site/FinderSite.tsx, FinderPricing.tsx). */
const SiteHome = screen(() => (clientFinder() ? import('./components/Site/FinderSite') : import('./components/Site/SiteHome')));
const Autopilot = screen(() => import('./components/Autopilot/Autopilot'));
const Commerce = screen(() => import('./components/Commerce/Commerce'));
const ShopPage = screen(() => import('./components/Shop/ShopPage'));
const Engagement = screen(() => import('./components/Engagement/Engagement'));
const FormPage = screen(() => import('./components/Engagement/FormPage'));
const PublicPage = screen(() => import('./components/Websites/PublicPage'));
const ClientReport = screen(() => import('./components/Portal/ClientReport'));
const GoogleCallback = screen(() => import('./components/Auth/GoogleCallback'));
const ReviewQueue = screen(() => import('./components/Moderation/ReviewQueue'));
const PolicyPage = screen(() => import('./components/Site/PolicyPage'));
const TrustCenter = screen(() => import('./components/Site/TrustCenter'));
const Changelog = screen(() => import('./components/Site/Changelog'));
const PricingPage = screen(() => (clientFinder() ? import('./components/Site/FinderPricing') : import('./components/Site/PricingPage')));
const AppSumoPage = screen(() => import('./components/AppSumo/AppSumoPage'));
const IndustryPage = screen(() => import('./components/Site/IndustryPage'));
const MedicalBillingPage = screen(() => import('./components/Site/MedicalBillingPage'));
const EcommercePage = screen(() => import('./components/Site/EcommercePage'));
const StrategyCallPage = screen(() => import('./components/StrategyCall/StrategyCallPage'));
const LegalPage = screen(() => import('./components/Site/LegalPage'));
const SiteNotFound = screen(() => import('./components/Site/SiteNotFound'));
const Signups = screen(() => import('./components/Agency/Signups'));
const GrowthService = screen(() => import('./components/Agency/GrowthService'));
const Snapshots = screen(() => import('./components/Agency/Snapshots'));
const JobsRevenue = screen(() => import('./components/Jobs/JobsRevenue'));
const Estimating = screen(() => import('./components/Construction/Estimating'));
const OfficePage = screen(() => import('./components/Office/OfficePage'));
const DesignReviews = screen(() => import('./components/Construction/DesignReviews'));
const Quotations = screen(() => import('./components/Construction/Quotations'));
const MarketplaceMonitor = screen(() => import('./components/Marketplace/MarketplaceMonitor'));
const QuoteView = screen(() => import('./components/Construction/QuoteView'));
const ServiceQuoteView = screen(() => import('./components/Engagement/ServiceQuoteView'));
const ProjectTracker = screen(() => import('./components/Construction/ProjectTracker'));
const SitePortal = screen(() => import('./components/Construction/SitePortal'));
const MedicalBilling = screen(() => import('./components/Rcm/MedicalBilling'));
const Affiliate = screen(() => import('./components/Affiliate/Affiliate'));

/**
 * After sign-up, straight to the plan made on the public site.
 *
 * A visitor who pressed "Build this in my free account" must not land on an
 * empty dashboard and be asked again what they want: the plan they brought
 * (services/sitePlan.ts) opens AI Autopilot's wizard, which builds it. Once
 * per tab — cancelling it clears the plan, and a reload mid-question does not
 * bounce somebody away from where they went next. Also counts the sign-up for
 * the site's funnel (the server decides whether the account is new).
 */

/** AI Shorts and Repurposing live inside AI Video Studio now; their old
 *  addresses (links in emails, bookmarks, other modules) still arrive there,
 *  with whatever they carried. */
function MovedIntoStudio({ tab }: { tab: 'quick-shorts' | 'repurpose' }) {
  const loc = useLocation();
  const q = new URLSearchParams(loc.search);
  q.set('tab', tab);
  return <Navigate to={`/video-studio?${q.toString()}${loc.hash}`} replace />;
}

/** Lead lists became the lists inside Contacts; `?list=` opens the same list there. */
function LeadListsMoved() {
  const list = new URLSearchParams(useLocation().search).get('list');
  return <Navigate to={list ? `/contacts?list=${encodeURIComponent(list)}` : '/contacts'} replace />;
}

function SitePlanHandoff({ isClient }: { isClient: boolean }) {
  const navigate = useNavigate();
  useEffect(() => {
    try {
      if (!localStorage.getItem('pc_signup_counted')) {
        trackKnown('signup_completed');
        localStorage.setItem('pc_signup_counted', '1');
      }
    } catch { /* storage off */ }
    if (isClient || !pendingPlan()) return;
    try {
      if (sessionStorage.getItem('pc_site_plan_opened')) return;
      sessionStorage.setItem('pc_site_plan_opened', '1');
    } catch { /* storage off: open it anyway */ }
    if (window.location.pathname.endsWith('/autopilot') && window.location.search.includes('plan=site')) return;
    navigate('/autopilot?new=1&plan=site', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  return null;
}

/**
 * A buyer who typed their AppSumo code — or arrived from AppSumo's Activate
 * button — before creating an account comes back to /appsumo once signed in,
 * with the code filled in or the purchase claimed (AppSumoPage keeps it in
 * this browser). Once per tab, so leaving the page is not undone on every load.
 */
function AppSumoHandoff({ isClient }: { isClient: boolean }) {
  const navigate = useNavigate();
  useEffect(() => {
    if (isClient || !pendingAppsumo() || window.location.pathname.endsWith('/appsumo')) return;
    try {
      if (sessionStorage.getItem('pc_appsumo_opened')) return;
      sessionStorage.setItem('pc_appsumo_opened', '1');
    } catch { /* storage off: open it anyway */ }
    navigate('/appsumo', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  return null;
}

/** `?embed=1` inside a frame (the sun dashboard's live views); never at the top level.
    Read once, when the frame loads: a link clicked inside the view drops the
    query, and the frame must stay a bare page rather than grow a second app. */
const EMBEDDED = (() => {
  try {
    if (!new URLSearchParams(window.location.search).has('embed')) return false;
    try { return window.self !== window.top; } catch { return true; /* a cross-origin parent: still framed */ }
  } catch { return false; }
})();

/** A page in embed mode. Once clicked into, the frame holds the keyboard, so an
    Escape the page itself did not use is handed to the sun dashboard around it
    (close the view in front), as it would be on the map. */
function EmbeddedPage({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      try { const top = window.parent as Window & typeof globalThis; top.dispatchEvent(new top.CustomEvent('pc-protron-sun', { detail: { type: 'back' } })); } catch { /* not our parent */ }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return <main className="app-shell pc-embed" style={{ minHeight: '100vh' }}>{children}</main>;
}

function AppLayout({ isClient }: { isClient: boolean }) {
  const location = useLocation();
  const phone = usePhone();
  const isBooking = location.pathname.startsWith('/book');
  const isShop = location.pathname.startsWith('/shop');
  /* A reseller's client, opening a report link. Never a login form — they have
     no account here and are never going to have one. */
  const isReport = location.pathname.startsWith('/p/');
  /* A construction client opening their quotation link: the business's page, signed in or not. */
  const isQuote = location.pathname.startsWith('/q/') || location.pathname.startsWith('/sq/');
  /* …and their project page once work starts (Release 5). */
  const isSitePortal = location.pathname.startsWith('/c/');
  /* A form's public page. Signed in or not, it is the visitor's page, not the
     app's: without this the catch-all sent a signed-in owner checking their own
     link to the dashboard. */
  const isForm = location.pathname.startsWith('/f/');
  const isPreview = location.pathname.startsWith('/preview');
  const isEditor = location.pathname.startsWith('/social-creator/editor');

  /* The Trust Center is public on every host, signed in or not. */
  if (['/security', '/changelog', '/privacy', '/delete-account', '/refund-policy', '/cookie-policy', '/terms-of-service', '/affiliate-terms', ...(serviceShown('hvac') ? ['/growth-service-terms'] : []), '/pricing', '/appsumo'].includes(location.pathname)) {
    return (
      <Routes>
        <Route path="/pricing" element={<PricingPage />} />
        {/* Standalone, outside the app's chrome: a buyer whose trial ended
            must still reach it, and the trial's plan screen sits in the chrome. */}
        <Route path="/appsumo" element={<AppSumoPage />} />
        <Route path="/security" element={<TrustCenter />} />
        <Route path="/changelog" element={<Changelog />} />
        <Route path="/privacy" element={<LegalPage doc="privacy" />} />
        <Route path="/delete-account" element={<LegalPage doc="deletion" />} />
        <Route path="/refund-policy" element={<LegalPage doc="refunds" />} />
        <Route path="/cookie-policy" element={<LegalPage doc="cookies" />} />
        <Route path="/terms-of-service" element={<LegalPage doc="terms" />} />
        <Route path="/affiliate-terms" element={<LegalPage doc="affiliate" />} />
        {serviceShown('hvac') && <Route path="/growth-service-terms" element={<LegalPage doc="growth" />} />}
      </Routes>
    );
  }

  if (isBooking) {
    return (
      <Routes>
        <Route path="/book/:slug" element={<BookingPage />} />
        <Route path="/book" element={<BookingPage />} />
      </Routes>
    );
  }

  if (isShop) {
    return (
      <Routes>
        <Route path="/shop/:slug" element={<ShopPage />} />
      </Routes>
    );
  }

  if (isReport) {
    return (
      <Routes>
        <Route path="/p/:token" element={<ClientReport />} />
      </Routes>
    );
  }

  if (isQuote) {
    return (
      <Routes>
        <Route path="/q/:token" element={<QuoteView />} />
        <Route path="/sq/:token" element={<ServiceQuoteView />} />
      </Routes>
    );
  }

  if (isSitePortal) {
    return (
      <Routes>
        <Route path="/c/:token" element={<SitePortal />} />
      </Routes>
    );
  }

  if (isForm) {
    return (
      <Routes>
        <Route path="/f/:slug" element={<FormPage />} />
      </Routes>
    );
  }

  if (isPreview) {
    return (
      <Routes>
        <Route path="/preview/:siteId" element={<SitePreview />} />
        <Route path="/preview-funnel/:funnelId" element={<FunnelPreview />} />
      </Routes>
    );
  }

  if (isEditor) {
    return (
      <Routes>
        <Route path="/social-creator/editor/:id" element={<PostEditor />} />
      </Routes>
    );
  }

  /* The screens, the same in the app and in embed mode below. */
  const pages = (
    <>
        {/* Keyed on the path so moving to another screen clears a crash rather
            than trapping the user on the error page. */}
        <ErrorBoundary resetKey={location.pathname}>
        {/* Inside the boundary, so a screen whose code failed to arrive gets
            the crash page and a way out; inside main, so the nav and rail stay
            put while it loads. */}
        <Suspense fallback={<ScreenLoading />}>
        <Routes>
          <Route path="/" element={<HomeScreen />} />
          {/* The classic dashboard, kept reachable while the sun is the home screen. */}
          <Route path="/reports" element={<Dashboard />} />
          <Route path="/support" element={<SupportScreen />} />
          <Route path="/contacts" element={<Contacts />} />
          <Route path="/prospecting" element={<AiProspecting />} />
          {/* Lead lists are the lists inside Contacts now; an old link or
              bookmark lands on the same list there. */}
          <Route path="/lead-lists" element={<LeadListsMoved />} />
          {/* The owner's Lead library. Anybody else asking for the old address
              lands on their own Contacts — the server refuses them the
              search either way (routes/leaddir.ts). */}
          <Route path="/lead-directory" element={isInstallOwner() ? <LeadDirectory /> : <Navigate to="/contacts" replace />} />
          <Route path="/ai-prospecting" element={<Navigate to="/prospecting" replace />} />
          <Route path="/engagement" element={<Engagement />} />
          <Route path="/conversations" element={<Conversations />} />
          <Route path="/calendar" element={<CalendarView />} />
          <Route path="/pipelines" element={<Pipelines />} />
          <Route path="/marketing" element={<Marketing />} />
          {/* The Sales Agent's front door is gone — the module folded into AI
              Autopilot, which runs the same work per project. The detail route
              stays because campaigns it created are stamped with it in their
              provenance, and a traceable record that 404s is worse than a
              retired tab. */}
          <Route path="/ai-sales-agent" element={<Navigate to="/autopilot" replace />} />
          <Route path="/ai-sales-agent/:id" element={<CampaignDetail />} />
          <Route path="/funnels" element={<Funnels />} />
          <Route path="/blog-automation" element={<BlogAutomation />} />
          <Route path="/websites" element={<Websites />} />
          <Route path="/scheduling" element={<Scheduling />} />
          <Route path="/ai-shorts" element={<MovedIntoStudio tab="quick-shorts" />} />
          <Route path="/video-studio" element={<Suspense fallback={<div style={{ padding: 40, display: 'flex', gap: 8, alignItems: 'center', color: '#6b7280' }}><Loader size={16} className="spin" /> Opening Video Studio…</div>}><VideoStudio /></Suspense>} />
          <Route path="/video-studio/:id" element={<Suspense fallback={<div style={{ padding: 40, display: 'flex', gap: 8, alignItems: 'center', color: '#6b7280' }}><Loader size={16} className="spin" /> Opening Video Studio…</div>}><VideoStudio /></Suspense>} />
          <Route path="/social-automation" element={<MovedIntoStudio tab="repurpose" />} />
          <Route path="/social-creator" element={<SocialCreator />} />
          <Route path="/social-creator/design/:id" element={<Suspense fallback={null}><DesignStudio /></Suspense>} />
          <Route path="/social-creator/editor/:id" element={<PostEditor />} />
          <Route path="/analytics" element={<Analytics />} />
          {/* The incubator (docs/INCUBATOR.md): these say "coming soon" on live. */}
          <Route path="/reputation" element={featureReady('reviews') ? <Reputation /> : <Incubated name="Reviews" why="Reading your Google reviews needs a Google Maps connection that is being switched on. It is built and being tested, and opens soon." />} />
          {/* Agency dashboard is off-limits to client logins */}
          <Route path="/agency" element={isClient ? <Navigate to="/" replace /> : <AgencyDashboard />} />
          <Route path="/billing" element={<ClientBilling />} />
          <Route path="/autopilot" element={<Autopilot />} />
          {/* The client finder's campaigns. The app without it has AI Autopilot, and their addresses lead there. */}
          {([['/campaigns', FinderCampaigns], ['/campaigns/new', NewCampaign], ['/campaigns/:id', FinderCampaign], ['/approvals', FinderApprovals], ['/sent', FinderSent], ['/replies', FinderInbox], ['/replies/settings', FinderReplyRules], ['/sending-network', SendingNetwork]] as const)
            .map(([path, Screen]) => <Route key={path} path={path} element={clientFinder() ? <Screen /> : <Navigate to="/autopilot" replace />} />)}
          <Route path="/sell" element={featureReady('online-shop') ? <Commerce /> : <Incubated name="The online shop" />} />
          <Route path="/marketplaces" element={featureReady('marketplace-monitor') ? <MarketplaceMonitor /> : <Incubated name="The Marketplace monitor" />} />
          <Route path="/settings" element={<Settings />} />
          {/* The screen itself checks who is asking, and so does every action
              behind it — a client login that guesses the address gets a
              sentence, not a queue. */}
          <Route path="/moderation" element={<ReviewQueue />} />
          {/* The owner's list of who signed up; the server refuses anybody else. */}
          <Route path="/signups" element={<Signups />} />
          {/* The owner's growth-service desk; the server refuses anybody else. */}
          <Route path="/growth" element={featureReady('trade-services') ? <GrowthService /> : <Incubated name="The growth service" />} />
          {/* The owner installs snapshots for customers; nobody else reaches the screen, and the server refuses them anyway. */}
          <Route path="/snapshots" element={!isInstallOwner() ? <Navigate to="/" replace /> : featureReady('trade-services') ? <Snapshots /> : <Incubated name="Industry snapshots" />} />
          <Route path="/jobs" element={featureReady('jobs-revenue') ? <JobsRevenue /> : <Incubated name="Jobs & revenue" />} />
          <Route path="/estimating" element={featureReady('construction') ? <Estimating /> : <Incubated name="Estimating" />} />
          <Route path="/office" element={featureReady('office-mode') ? <OfficePage /> : <Incubated name="The AI office" />} />
          <Route path="/design-reviews" element={featureReady('construction') ? <DesignReviews /> : <Incubated name="Design reviews" />} />
          <Route path="/quotations" element={featureReady('construction') ? <Quotations /> : <Incubated name="Quotations" />} />
          <Route path="/project-tracker" element={featureReady('construction') ? <ProjectTracker /> : <Incubated name="Project tracker" />} />
          <Route path="/rcm" element={featureReady('medical-billing') ? <MedicalBilling /> : <Incubated name="Medical billing" />} />
          {/* Website only: a cash reward inside the phone apps raises their age rating (services/nativeApp.ts). */}
          <Route path="/affiliate" element={canJoinAffiliate() ? <Affiliate /> : <Navigate to="/" replace />} />
          <Route path="/terms" element={<PolicyPage />} />
          <Route path="/security" element={<TrustCenter />} />
          <Route path="/changelog" element={<Changelog />} />
          <Route path="/privacy" element={<LegalPage doc="privacy" />} />
          <Route path="/delete-account" element={<LegalPage doc="deletion" />} />
          <Route path="/refund-policy" element={<LegalPage doc="refunds" />} />
          <Route path="/cookie-policy" element={<LegalPage doc="cookies" />} />
          <Route path="/terms-of-service" element={<LegalPage doc="terms" />} />
          <Route path="/affiliate-terms" element={<LegalPage doc="affiliate" />} />
        {serviceShown('hvac') && <Route path="/growth-service-terms" element={<LegalPage doc="growth" />} />}
          {/*
           * Every other Routes block in this file has a catch-all; this one did
           * not, and the result was a screen that looked broken rather than
           * missing: the nav and the rail rendered, `main` rendered nothing.
           *
           * The commonest way in is not a typo. `/login` and `/signup` are real
           * addresses — the marketing site's two buttons point at them, and
           * people bookmark them — but they are routes of the *signed-out*
           * tree. Arriving at either with a session already in hand fell
           * through to nothing at all.
           */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
    </>
  );

  /* Embed mode (docs/protron-sun/README-INTEGRATION.md): the sun dashboard's
     live views frame the real module pages with `?embed=1`. Inside a frame,
     the page renders alone — no menus, rail, Protron, banners or background
     runners (each frame would otherwise run its own copy of the due-work and
     prospect sync loops). Outside a frame the flag does nothing, so a copied
     link opens the normal app. Same origin, same sign-in. */
  if (EMBEDDED) {
    return <EmbeddedPage>{pages}</EmbeddedPage>;
  }

  return (
    /* The page grey lives on a class so dark mode can clear it for the ember
       ground (index.css `.app-shell`). */
    <div className={clientFinder() ? 'app-shell fd-shell' : 'app-shell'} style={{ minHeight: '100vh' }}>
      {/* Above even the nav: "you are not on the live site" outranks everything
          else on the page, including the nav that makes it look like you are. */}
      <StagingBanner />
      {/* Dark mode's ember ground behind every screen (index.css). */}
      <div className="app-ember" data-noinvert aria-hidden="true" />
      {clientFinder() ? <FinderNav /> : <TopNav />}
      {/* Above everything else, because it is the explanation for anything that
          refuses lower down the page. */}
      <StandingBanner />
      <TrialBar />
      {!clientFinder() && <IconRail />}
      {phone && <Suspense fallback={null}><MobileShell /></Suspense>}
      <SitePlanHandoff isClient={isClient} />
      <AppSumoHandoff isClient={isClient} />
      {/* A new account's two questions: business type and what first (E1). */}
      {/* Its answers decide which modules the menus start with; the client
          finder has one short menu, and its own set-up asks what it needs. */}
      {!clientFinder() && <BusinessSetup />}
      <DueWorkRunner />
      <ProspectSync />
      <NativeBridge />
      <HelpLauncher />
      <ReportProblemHost />
      <CornerHelp />
      <SupportDesk />
      <AiPatienceBar />
      {/* The AI business manager, on every signed-in screen; its panel is a
          separate download fetched on first open (Protron.tsx). Only where it
          builds (`protron-acts`, the testing site): on live it was a support
          chat beside the help button's own support chat, and the owner asked
          on 2026-11-15 for the floating one to go — its answers are the help
          button's Live chat (Protron, houseKnowledge.ts) and its Report a
          problem the help button's (ReportProblemHost). The wizard's Protron
          is not this one and stays. */}
      {featureReady('protron') && featureReady('protron-acts') && !clientFinder() && <Protron />}
      {/* The 62px is the floating icon rail's width. The rail is hidden below
          760px (see index.css), so on a phone that padding was 62px of nothing
          shoving every screen off-centre to the right; `app-main` takes it back
          there. */}
      <main className="app-main" style={{ minHeight: 'calc(100vh - 68px)' }}>
        {pages}
      </main>
    </div>
  );
}

function SyncGate({ children }: { children: React.ReactNode }) {
  const [syncing, setSyncing] = useState(true);
  const [resolved, setResolved] = useState<ResolvedHost | null>(() => cachedHost());
  const local = activeBranding();

  /*
   * A reseller's branding wins over this browser's.
   *
   * Their client arrives at the reseller's address having never seen this
   * workspace, so there is nothing local worth preferring — and on a shared
   * computer the local copy belongs to whoever logged in last, which is exactly
   * the wrong logo to paint.
   */
  const brand = resolved
    ? {
        ...local,
        appName: resolved.appName || local.appName,
        logoUrl: resolved.logoUrl || local.logoUrl,
        loginHeadline: resolved.loginHeadline || local.loginHeadline,
      }
    : local;

  useEffect(() => {
    let alive = true;
    /*
     * Resolved before sync, not beside it.
     *
     * The hostname decides which workspace a visitor is even looking at, and
     * starting the data sync before that is settled means syncing the wrong one
     * and then correcting it on screen.
     */
    /* Kept so the refresh loop can be torn down with the rest of this effect —
       a second one started by a re-mount would double every request. */
    let stopRefresh: (() => void) | null = null;

    void (async () => {
      const match = await resolveHost();
      if (!alive) return;
      if (match) {
        setResolved(match);
        markWhiteLabelHost(true);
      }
      /* Before the first pull: a new account's industry snapshot lands in the
         workspace first, so the pull brings it down and the app never seeds
         its generic pipeline over it (services/industrySetup.ts). */
      await claimIndustryIfPending();
      if (!alive) return;
      await initCloudSync();
      if (!alive) return;
      /* The workspace's white-label name and logo live on the server; without
         this a reseller's second device showed our name in the top bar. */
      await pullBranding();
      if (!alive) return;
      /* Before the workspace mounts, so nothing reads the old plaintext Twilio
         token into state. After the pull, so a copy the cloud held is the one
         handed to the server rather than overwritten by an empty one. */
      await retireBrowserTwilio();
      if (!alive) return;
      /* Autopilot writes to the database from the cron, with nobody's browser
         involved. Without this the customer sits on the page and watches
         nothing appear. */
      stopRefresh = startCloudRefresh();
      setSyncing(false);
    })();
    return () => { alive = false; stopRefresh?.(); };
  }, []);
  if (!syncing) return <>{children}</>;
  return (
    <div style={{ minHeight: '100vh', background: 'var(--surface-page)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <LogoMark size={32} />
        <span style={{ fontSize: 22, fontWeight: 800, color: '#17191c', letterSpacing: '-0.03em' }}>{brand.appName}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#64748b', fontSize: 13, fontWeight: 500 }}>
        {/* A page for the public (a booking page, a shop, a form) is not the
            visitor's workspace, and saying so confused them (audit E6-13). */}
        <Loader size={15} className="spin" /> {/^\/(book|shop|f|p)(\/|$)/.test(window.location.pathname.replace(import.meta.env.BASE_URL.replace(/\/$/, ''), '')) ? 'Loading…' : 'Loading your workspace…'}
      </div>
    </div>
  );
}

/* One boundary for every tree below that is not the signed-in shell (which
   keeps its own inside main): the public pages, sign-in, the booking page. */
/**
 * Signed out on an address that may be a reseller's: ask whose it is before
 * drawing anything. SyncGate did this only after sign-in, so a reseller's
 * client met a sign-in page saying "Protected Central" — and /pricing and
 * /appsumo advertised the platform — on every white-label address
 * (test/whiteLabel.e2e.mjs, 2026-11-18). A plain page while it asks; the answer
 * is cached for the session, so only the first load waits.
 */
function HostGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(() => {
    if (!mayBeWhiteLabel()) return true;
    if (cachedHost()) { markWhiteLabelHost(true); return true; }
    return false;
  });
  useEffect(() => {
    if (ready) return;
    let alive = true;
    void resolveHost().then(match => { if (!alive) return; if (match) markWhiteLabelHost(true); setReady(true); });
    return () => { alive = false; };
  }, [ready]);
  return ready ? <>{children}</> : <ScreenLoading full />;
}

export default function App() {
  return (
    <Suspense fallback={<ScreenLoading full />}>
      <HostGate><AppTrees /></HostGate>
    </Suspense>
  );
}

function AppTrees() {
  const [session, setSession] = useState(getSession());

  // Clients are locked to their own workspace — force the active account.
  useEffect(() => {
    if (session?.user.role === 'client' && session.user.accountId && getActiveAccountId() !== session.user.accountId) {
      setActiveAccountId(session.user.accountId);
      window.location.reload();
    }
  }, [session]);

  /*
   * An agency that signed up gets its own workspace id, and nothing was
   * pointing at it. The sync gives up when there is no active account
   * (`if (!session || !accountId) return null`), so a new customer would use
   * the product, see it working, and have none of it reach the server.
   *
   * Only when nothing is selected: an agency moves between its own
   * sub-accounts, and forcing this on every render would drag them back to
   * their own workspace every time they opened a client's.
   */
  useEffect(() => {
    if (session?.user.role === 'agency' && session.user.accountId && !getActiveAccountId()) {
      setActiveAccountId(session.user.accountId);
    }
  }, [session]);

  /*
   * The stored session, checked with the server — at start and whenever the
   * tab comes back after a while. A session the server has ended goes back to
   * the sign-in screen with the reason; anything short of a definite "no"
   * (offline, a server fault) leaves it alone. See checkSession in auth.ts.
   */
  useEffect(() => {
    if (!session || session.backend !== 'php') return;
    let last = 0;
    const check = () => {
      if (Date.now() - last < 5 * 60_000) return;
      last = Date.now();
      void checkSession().then(r => {
        if (r === 'ok') { setSession(getSession()); return; }
        if (r !== 'ended') return;
        /* On the app host a signed-out page is the sign-in screen at the same
           address, so signing back in lands where they were. Anywhere else a
           signed-out "/" is the marketing page, which would read as having
           been thrown out of the product — go to sign-in, where the reason is. */
        const atRoot = location.pathname === `${import.meta.env.BASE_URL.replace(/\/$/, '')}/`;
        if ((!isAppHost() || (siteAtRoot() && atRoot)) && !/\/login$/.test(location.pathname)) {
          location.replace(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/login`);
          return;
        }
        setSession(null);
      });
    };
    check();
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per signed-in session, not per user-object change
  }, [session?.user.email]);

  /* A new account that arrived through an affiliate's link says so, once
     (services/referral.ts; the server decides whether it counts). */
  useEffect(() => {
    if (session?.backend === 'php') void attributeIfPending();
  }, [session?.user.email, session?.backend]);

  /* Signing in at /login leaves that address in the bar, and it is not a route
     the signed-in app has. Put the workspace root back before the tree swaps. */
  const signedIn = () => {
    const root = `${(import.meta.env.BASE_URL || '/').replace(/\/$/, '')}/`;
    if (window.location.pathname !== root) window.history.replaceState(null, '', root);
    setSession(getSession());
  };

  // The public booking page must work for anonymous visitors — never gate it
  // behind the login screen.
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  /* A shopper and somebody booking a slot are the two visitors who arrive with
     no account and must never meet a login form. */
  const isPublicBooking = window.location.pathname.startsWith(`${base}/book`);
  const isPublicShop = window.location.pathname.startsWith(`${base}/shop`);
  /* The third anonymous visitor: somebody's client reading their own report. */
  const isPublicReport = window.location.pathname.startsWith(`${base}/p/`);
  const isPublicQuote = window.location.pathname.startsWith(`${base}/q/`) || window.location.pathname.startsWith(`${base}/sq/`);
  const isPublicSitePortal = window.location.pathname.startsWith(`${base}/c/`);
  /* The fourth: somebody filling in a business's form (Customer Engagement →
     Forms hands out /f/<slug>). */
  const isPublicForm = window.location.pathname.startsWith(`${base}/f/`);

  /*
   * Coming back from Google, which is neither signed in nor signed out.
   *
   * Checked before either tree, and before the session is consulted. A visitor
   * with a stale session who signs in as somebody else lands here too, and the
   * signed-in tree's catch-all would have bounced them to the dashboard —
   * throwing away the code and leaving them in the account they were trying to
   * leave.
   */
  if (window.location.pathname === `${base}/auth/google`) {
    return <GoogleCallback onAuthed={signedIn} />;
  }
  /* A published website or funnel (/s/<slug>, routes/published.ts). The
     visitor's page on every host, signed in or not — before either tree, so
     neither the login screen nor the app's catch-all can take it. */
  /* A customer's domain (or free address) set to show their website: every
     page on it is theirs — no sign-in, nothing of ours. Their forms, booking
     and shop links (/f/, /book/, /shop/) keep their own screens below. */
  if (isSiteHost() && !/^\/(f|book|shop|p)\//.test(window.location.pathname.slice(base.length))) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <PublicPage scope="host" />
      </BrowserRouter>
    );
  }
  if (window.location.pathname.startsWith(`${base}/s/`)) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <Routes>
          <Route path="/s/:slug/*" element={<PublicPage />} />
          <Route path="*" element={<PublicPage />} />
        </Routes>
      </BrowserRouter>
    );
  }
  /*
   * The service sites — /hvac, /roofing, /medical-billing and
   * /ecommerce-management-services — public, signed in or not, like
   * /pricing, so the owner can read them on the testing site too. Only where
   * the address speaks as Protected Central: a reseller's own domain (or free
   * subdomain of ours) keeps its login at every path, because a page there
   * advertising the platform would undo their white label.
   */
  const trade = industryFor(window.location.pathname.slice(base.length));
  /* Not on the live site while the services are being tested (servicesPublic):
     there the path falls through to the home page, as the Worker's redirect does. */
  if (trade && speaksAsUs(window.location.hostname) && servicesPublic(window.location.hostname) && !isWhiteLabelHost()) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        {trade.slug === 'medical-billing' ? <MedicalBillingPage /> : trade.slug === 'ecommerce' ? <EcommercePage /> : <IndustryPage slug={trade.slug} />}
      </BrowserRouter>
    );
  }
  /* The operator's own strategy call — on our hosts only, signed in or not,
     and before any workspace's /book/<slug> (that address is reserved). A
     reseller's domain keeps /book/* for its own clients' pages. */
  if (window.location.pathname.slice(base.length).replace(/\/+$/, '') === STRATEGY_CALL_PATH && speaksAsUs(window.location.hostname) && !isWhiteLabelHost()) {
    return <StrategyCallPage />;
  }
  /* The testing site's copy of the public site, for the owner while signed in
     (signed out, its root already is the site — see siteAtRoot). */
  if (session && isStagingHost() && !isWhiteLabelHost() && window.location.pathname.slice(base.length).replace(/\/+$/, '') === '/site') {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <StagingBanner at="bottom" />
        <SiteHome />
      </BrowserRouter>
    );
  }
  if (!session && isPublicReport) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <Routes>
          <Route path="/p/:token" element={<ClientReport />} />
        </Routes>
      </BrowserRouter>
    );
  }
  if (!session && isPublicQuote) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <Routes>
          <Route path="/q/:token" element={<QuoteView />} />
          <Route path="/sq/:token" element={<ServiceQuoteView />} />
        </Routes>
      </BrowserRouter>
    );
  }
  if (!session && isPublicSitePortal) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <Routes>
          <Route path="/c/:token" element={<SitePortal />} />
        </Routes>
      </BrowserRouter>
    );
  }
  if (!session && isPublicForm) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <Routes>
          <Route path="/f/:slug" element={<FormPage />} />
          <Route path="*" element={<FormPage />} />
        </Routes>
      </BrowserRouter>
    );
  }
  if (!session && isPublicShop) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <Routes>
          <Route path="/shop/:slug" element={<ShopPage />} />
          <Route path="*" element={<ShopPage />} />
        </Routes>
      </BrowserRouter>
    );
  }
  if (!session && isPublicBooking) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <AppProvider>
          <Routes>
            <Route path="/book/:slug" element={<BookingPage />} />
            <Route path="*" element={<BookingPage />} />
          </Routes>
        </AppProvider>
      </BrowserRouter>
    );
  }

  /*
   * protectedcentral.com is the marketing site and nothing else. There is no
   * login form on it and no session to find — sessions belong to the app's own
   * origin — so every address on this host is the page, and the two ways in are
   * links across to app.protectedcentral.com.
   */
  if (isMarketingHost()) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <Routes>
          {/* The one address on the marketing host that is not the pitch. It is
              linked from the sign-up form, and a policy that opens a login
              screen is a policy nobody has read. */}
          <Route path="/terms" element={<PolicyPage />} />
          <Route path="/security" element={<TrustCenter />} />
          <Route path="/changelog" element={<Changelog />} />
          <Route path="/privacy" element={<LegalPage doc="privacy" />} />
          <Route path="/delete-account" element={<LegalPage doc="deletion" />} />
          <Route path="/refund-policy" element={<LegalPage doc="refunds" />} />
          <Route path="/cookie-policy" element={<LegalPage doc="cookies" />} />
          <Route path="/terms-of-service" element={<LegalPage doc="terms" />} />
          <Route path="/affiliate-terms" element={<LegalPage doc="affiliate" />} />
        {serviceShown('hvac') && <Route path="/growth-service-terms" element={<LegalPage doc="growth" />} />}
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/appsumo" element={<AppSumoPage />} />
          {/* The home page for the site's own addresses; anything else says it
              is not there, as the Worker's 404 does (lib/publicPages.ts). */}
          {/* …then a customer's pages, protectedcentral.com/<brand>/<page>
              (2026-11-19); PublicPage says "not found" for a brand nobody
              published, as the Worker's 404 does. */}
          <Route path="*" element={isKnownPublicPath(window.location.pathname.slice(base.length) || '/') ? <SiteHome />
            : brandPath(window.location.pathname.slice(base.length)) ? <PublicPage scope="brand" /> : <SiteNotFound />} />
        </Routes>
      </BrowserRouter>
    );
  }

  /*
   * A visitor who has never heard of this arrives at the marketing site, not at
   * a password box. The login form keeps its own address, so a bookmark to it
   * still works and so does anything that links people straight to signing in.
   *
   * On the app host the marketing page is a different site at a different
   * address, so a signed-out visitor gets the login form wherever they landed
   * rather than a second copy of the pitch under the wrong domain.
   */
  if (!session && isWhiteLabelHost()) {
    /* A reseller's address is their sign-in page at every path. Our pricing,
       AppSumo deal, trust and legal pages name Protected Central; on their
       address those would undo the white label at the first click. */
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <Routes>
          <Route path="*" element={<LoginScreen onAuthed={signedIn} intent="signin" />} />
        </Routes>
      </BrowserRouter>
    );
  }
  if (!session) {
    return (
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        {/* Before the sign-in form, not only after it. Somebody typing their
            password into the testing copy has already been misled. */}
        <StagingBanner at={siteAtRoot() && window.location.pathname === `${base}/` ? 'bottom' : 'top'} />
        <Routes>
          {/* Two doors, because the marketing site has two buttons. What each
              one can actually do is still the server's call. */}
          <Route path="/terms" element={<PolicyPage />} />
          <Route path="/security" element={<TrustCenter />} />
          <Route path="/changelog" element={<Changelog />} />
          <Route path="/privacy" element={<LegalPage doc="privacy" />} />
          <Route path="/delete-account" element={<LegalPage doc="deletion" />} />
          <Route path="/refund-policy" element={<LegalPage doc="refunds" />} />
          <Route path="/cookie-policy" element={<LegalPage doc="cookies" />} />
          <Route path="/terms-of-service" element={<LegalPage doc="terms" />} />
          <Route path="/affiliate-terms" element={<LegalPage doc="affiliate" />} />
        {serviceShown('hvac') && <Route path="/growth-service-terms" element={<LegalPage doc="growth" />} />}
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/appsumo" element={<AppSumoPage />} />
          <Route path="/login" element={<LoginScreen onAuthed={signedIn} intent="signin" />} />
          <Route path="/signup" element={<LoginScreen onAuthed={signedIn} intent="signup" />} />
          <Route path="/" element={siteAtRoot() ? <SiteHome /> : <LoginScreen onAuthed={signedIn} />} />
          <Route path="*" element={isAppHost() ? <LoginScreen onAuthed={signedIn} /> : <SiteHome />} />
        </Routes>
      </BrowserRouter>
    );
  }

  return (
    <SyncGate>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <AppProvider>
          <AppLayout isClient={session.user.role === 'client'} />
        </AppProvider>
      </BrowserRouter>
    </SyncGate>
  );
}
