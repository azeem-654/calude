/**
 * One Worker, serving the app and its API.
 *
 * This used to be two different things: a web server for the built React files,
 * and a separate PHP script per URL under /api/, each re-opening the database,
 * re-reading the session and re-declaring its own CORS headers. Here the
 * platform serves the assets and everything under /api/ arrives at this
 * router, which resolves the session once and hands off.
 *
 * Paths keep their `.php` suffix on purpose. The client calls
 * `/api/smtp-send.php` in a dozen places, and a deployment that also required
 * rewriting every one of those call sites would be two migrations at once —
 * with no way to tell which of them broke something. The suffix is a URL, not
 * a language.
 */
import { retryable, watchWrites } from './lib/writeWatch';
import { sameOrigin, withCookieToken, withSessionCookie } from './lib/session';
import { useWrapKey } from './lib/db';
import { handleAi } from './routes/ai';
import { handleProtron } from './routes/protron';
import { handleSupportReport } from './routes/supportReport';
import { handleLive } from './routes/live';
import { handleVoice, handleVoiceStatus, handleVoiceStream, handleVoiceWebhook } from './routes/voiceCalls';
import { handleCallJourney, handleCallMeeting, handleServiceQuote } from './routes/callJourney';
import { handleWebPhone } from './routes/webPhone';
export { CallLine } from './lib/webPhone';
export { LiveLine } from './lib/liveLine';
import { runCallQueue } from './lib/callQueue';
import { runLiveCheck } from './lib/liveCheck';
import { adoptTwilioBase } from './lib/voiceTwilio';
import { adoptStripeBase } from './lib/payments/stripe';
import { handleExtension } from './routes/extension';
import { handleHostedMail } from './routes/hostedMail';
import { receive as receiveHostedMail } from './lib/hostedMail';
import { handleSecurity } from './routes/security';
import { corsHeaders, json, preflight } from './lib/http';
import { userFromToken, type Env } from './lib/db';
import { handleAuth } from './routes/auth';
import { handleData } from './routes/data';
import { handleMailbox } from './routes/mailbox';
import { handleInfra } from './routes/infra';
import { handleAutomation } from './routes/automation';
import { handleCalendar } from './routes/calendar';
import { handleReputation } from './routes/reputation';
import { runReputation } from './lib/reputationTick';
import { handleEngage } from './routes/engage';
import { handleEngagement } from './routes/engagement';
import { handleAutopilot } from './routes/autopilot';
import { handleReplies } from './routes/replies';
import { handleCommerce } from './routes/commerce';
import { handleStorefront, handleStorefrontWebhook } from './routes/storefront';
import { handleSupplier } from './routes/supplier';
import { handleBilling, handleBillingWebhook } from './routes/billing';
import { handleCredit } from './routes/credit';
import { handleProjects } from './routes/projects';
import { handleIntake } from './routes/intake';
import { handleSitePlan } from './routes/sitePlan';
import { handleVideo } from './routes/video';
import { handleVideoFile } from './routes/videoFile';
import { handleMedia, handleMediaPhoto } from './routes/media';
import { handleDesignThemes } from './routes/designThemes';
import { runVideoJobs } from './lib/video/pipeline';
/** The every-minute tick: Video Studio jobs, and phone calls due this minute (wrangler.jsonc). */
const VIDEO_CRON = '* * * * *';
import { handleSetup } from './routes/setup';
import { handleWhitelabel } from './routes/whitelabel';
import { handleModeration } from './routes/moderation';
import { handleProspects } from './routes/prospects';
import { handlePortal } from './routes/portal';
import { handleShop } from './routes/shop';
import { handleAiWrite } from './routes/aiwrite';
import { handleSmtpSend } from './routes/smtpSend';
import { handleProviderSend } from './routes/providerSend';
import { handleUiReport } from './routes/uireport';
import { handleSystemMail } from './routes/systemMail';
import { handleAiKeys } from './routes/aikeys';
import { handleGeoapify } from './routes/geoapify';
import { handleLeadDir } from './routes/leaddir';
import { handleSources } from './routes/sources';
import { handleEmailVerifier } from './routes/emailVerifier';
import { handlePeopleFinder } from './routes/peopleFinder';
import { handleCompaniesHouse } from './routes/companiesHouse';
import { handleFinders } from './routes/finders';
import { handleClientSetup } from './routes/clientSetup';
import { runClientSetups } from './lib/clientSetup';
import { handleClientCampaign } from './routes/clientCampaign';
import { runClientCampaigns } from './lib/clientCampaign';
import { handleClientSending } from './routes/clientSending';
import { runClientSending, takeReply } from './lib/clientSending';
import { runClientReplies } from './lib/clientReplies';
import { handleClientReplies } from './routes/clientReplies';
import { runClientManage } from './lib/clientManage';
import { handleClientManage } from './routes/clientManage';
import { handleSendNetwork } from './routes/sendNetwork';
import { receiveHere, recheckDomains, runWarmUp } from './lib/sendNetwork';
import { handlePush } from './routes/push';
import { handleSmsOptin } from './routes/smsOptin';
import { handlePlatform } from './routes/platform';
import { handleAiHealth } from './routes/aiHealth';
import { handleAllowances } from './routes/allowances';
import { handleAppsumo } from './routes/appsumo';
import { handleAppsumoOauth, handleAppsumoWebhook } from './routes/appsumoLicense';
import { handleCloud } from './routes/cloud';
import { handleAffiliate } from './routes/affiliate';
import { handleResell, handleResellWebhook } from './routes/resell';
import { handleRevenue } from './routes/revenue';
import { handleCustomers } from './routes/customers';
import { handleTrialOptout, runTrialMail } from './lib/trialMail';
import { handleSupportConsent, handleSupportDesk, handleSupportUnsub } from './routes/supportDesk';
import { runBroadcasts, runSupportAccess } from './lib/supportDesk';
import { runFixDigest } from './lib/problemFix';
import { handleProblemFix } from './routes/problemFix';
import { runUnreadNudges } from './lib/unreadNudge';
import { handleValidateKey } from './routes/validateKey';
import { handlePlacement } from './routes/placement';
import { handleTrack } from './routes/track';
import { handleUnsubscribe } from './routes/unsubscribe';
import { bookingReminders, handleBooking } from './routes/booking';
import { handleBookingMedia } from './routes/bookingMedia';
import { findBrandPage, handlePublished, hostPage } from './routes/published';
import { handleStrategyCall, strategyReminders, strategyReviewAsks } from './routes/strategyCall';
import { STRATEGY_CALL_PATH } from './lib/strategyCall';
import { handleLeadRevenue } from './routes/leadRevenue';
import { handleRcm } from './routes/rcm';
import { handleSnapshots } from './routes/snapshots';
import { handleEstimates } from './routes/estimates';
import { handleDesignJobs } from './routes/designJobs';
import { handleQuotes, handleQuoteView } from './routes/quotes';
import { handleSiteProjects, handleSitePortal, runSiteWork } from './routes/siteProjects';
import { runQuoteFollowups } from './routes/quoteFollowups';
import { handleMarketplace } from './routes/marketplace';
import { runMarketChecks } from './lib/marketCheck';
import { handlePayFast, handlePayFastWebhook } from './routes/payfast';
import { handleOffice, handleOfficePayFastWebhook } from './routes/office';
import { runOffice } from './lib/office';
import { handleVapiWebhook } from './routes/vapiWebhook';
import { handleWhatsApp, handleWhatsAppWebhook } from './routes/whatsapp';
import { handleYtThumb, handleImgProxy } from './routes/proxies';
import { handleStripeConfig, handleStripeCheckout, handleStripePortal, handleStripeWebhook } from './routes/stripe';
import {
  handleImapFetch, handleMailProbe, handleSmsSend, handleSmsInbound, handleSmsStatus, handleDeliverability,
  handleBlogPublish, handleDiagnostics, handleInstall,
} from './routes/misc';
import { runScheduledSends, recordTick } from './scheduled';
import { runAutopilot } from './autopilotTick';
import { runPendingSetups } from './lib/setupRun';
import { runReplies } from './replyTick';
import { runDigests } from './autopilotDigest';
import { runProtronWatch } from './lib/protronWatch';
import { runProtronFeed } from './lib/protronFeed';
import { handleProtronFeed } from './routes/protronFeed';
import { runEngageDispatch } from './engageDispatch';
import { applyContactChangesInCloud, runAutomations } from './lib/automationEngine';
import { runProjectAgents } from './lib/projectAgents';
import { runProspectFinders } from './prospectFinderTick';
import { runHousekeeping } from './lib/housekeeping';
import { runStoragePurges, sweepOrphans } from './lib/storageSweep';
import { runAiHealth } from './lib/aiHealth';
import { runAiProbe } from './lib/aiProbe';
import { handleMailWebhook } from './lib/bounces';
import { handleLeadWebhook } from './routes/leadWebhook';
import { handleHooks } from './routes/hooks';
import { handleCustomerView } from './routes/customerView';
import { handleLogo } from './lib/brandLogo';
import { handleWidgetAvatar } from './lib/widgetAvatar';
import { handleUserAvatar } from './routes/userAvatar';
import { handleNetwork } from './routes/network';
import { GROWTH_TERMS_PATH } from './lib/offers';
import { PAGE_ALIASES, industryFor, isSiteHost, robotsTxt, servicesPublic, sitemapXml, speaksAsUs } from './lib/industryPages';
import { NOT_FOUND_HEAD, brandPath, finderOn, headFor, isAppOnlyPath, isKnownPublicPath, isPublicSiteHost } from './lib/publicPages';
import { bookingFirstPaint, homeFirstPaint, homeJsonLd, pricingFirstPaint, seoHtml, seoLastmod } from './lib/seo/render';
import { isSeoPath, seoPath } from './lib/seoPaths';
import { markGated, stagingGate } from './lib/stagingGate';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { readInstallKeys } from './lib/aiPool';
import { rewriteAppHead, rewriteHostHead, rewriteIndustryHead, rewritePageHead, withSiteWords } from './lib/industryHead';

type Handler = (req: Request, env: Env, ctx: ExecutionContext) => Promise<Response>;

const ROUTES: Record<string, Handler> = {
  '/api/auth.php': handleAuth,
  '/api/security.php': handleSecurity,
  '/api/uireport.php': handleUiReport,
  '/api/system-mail.php': handleSystemMail,
  /* The owner's keys for everybody, in one read. Owner only. */
  '/api/platform.php': handlePlatform,
  /* Every AI tool's key, failures and quota (lib/aiHealth.ts). Owner only. */
  '/api/ai-health.php': handleAiHealth,
  '/api/hosted-mail.php': handleHostedMail,
  '/api/allowances.php': handleAllowances,
  /* AppSumo lifetime-deal codes: redeem (customer), make and revoke (owner). */
  '/api/appsumo.php': handleAppsumo,
  /* AppSumo Licensing v2: its signed webhook, and its OAuth return (a GET). */
  '/api/appsumo-webhook.php': handleAppsumoWebhook,
  '/api/appsumo-oauth.php': handleAppsumoOauth,
  '/api/cloud.php': handleCloud,
  '/api/aikeys.php': handleAiKeys,
  '/api/geoapify.php': handleGeoapify,
  '/api/leaddir.php': handleLeadDir,
  '/api/sources.php': handleSources,
  '/api/email-verifier.php': handleEmailVerifier,
  '/api/people-finder.php': handlePeopleFinder,
  '/api/companies-house.php': handleCompaniesHouse,
  /* A project's prospects and its daily prospect finder (prospectFinderTick.ts). */
  '/api/finders.php': handleFinders,
  '/api/client-setup.php': handleClientSetup,
  '/api/client-campaign.php': handleClientCampaign,
  '/api/client-sending.php': handleClientSending,
  '/api/client-replies.php': handleClientReplies,
  '/api/client-manage.php': handleClientManage,
  '/api/send-network.php': handleSendNetwork,
  '/api/push.php': handlePush,
  /* A found business saying yes to texts — public, signed per contact (lib/smsConsent.ts). */
  '/api/sms-optin.php': handleSmsOptin,
  '/api/affiliate.php': handleAffiliate,
  '/api/resell.php': handleResell,
  '/api/resell-webhook.php': handleResellWebhook,
  /* Revenue by project — read-only, the workspace's own rows. */
  '/api/revenue.php': handleRevenue,
  /* Who signed up, their trial, and the owner's messages to them. */
  '/api/customers.php': handleCustomers,
  /* "Stop these emails" under a trial email. Signed, and a GET only shows a
     button — see lib/trialMail.ts. */
  '/api/trial-optout.php': handleTrialOptout,
  /* The owner's support desk (routes/supportDesk.ts): their customers, emails
     by plan, direct messages and call offers, access with permission. The two
     after it are the links in its emails — GET shows a button, POST acts. */
  '/api/support-desk.php': handleSupportDesk,
  '/api/support-consent.php': handleSupportConsent,
  '/api/support-unsub.php': handleSupportUnsub,
  '/api/ai.php': handleAi,
  '/api/protron.php': handleProtron,
  '/api/support-report.php': handleSupportReport,
  '/api/problem-fix.php': handleProblemFix,
  '/api/live.php': handleLive,
  /* Content held for review, and what became of the accounts that produced it.
     Owner-only but for one action, which tells a customer why they cannot
     send. */
  '/api/moderation.php': handleModeration,
  '/api/data.php': handleData,
  '/api/mailbox.php': handleMailbox,
  /* Domains, DNS and mailbox provisioning. Every provider credential lives on
     this side of the wire; the browser only ever asks for an outcome. */
  '/api/infra.php': handleInfra,
  /* Scheduled campaign starts, the tick's own health, and what the plan allows. */
  '/api/automation.php': handleAutomation,
  /* The public one: no session, reached by widget key or form slug. */
  '/api/engage.php': handleEngage,
  /* POST is the ordinary JSON API; GET is Google's OAuth redirect landing on a
     browser, so it answers with a page. Same path, because only /api/* reaches
     the Worker at all. */
  '/api/calendar.php': handleCalendar,
  /* Reviews read from Google and answered from here. Same two-faced shape as
     calendar.php: POST is the API, GET is Business Profile's OAuth redirect. */
  '/api/reputation.php': handleReputation,
  /* The owner's one: session required, every query scoped to the workspace. */
  '/api/engagement.php': handleEngagement,
  /* Autopilot's ledger: what it is doing, what it did and why, and the two
     decisions that belong to a person — approving a held-back action, and
     pausing the whole thing. */
  '/api/autopilot.php': handleAutopilot,
  '/api/protron-feed.php': handleProtronFeed,
  /* The AI key Autopilot writes replies with, and the replies a guardrail held
     back for a person to read. */
  '/api/replies.php': handleReplies,
  /* Projects and the client portfolios they write from — what AI Autopilot
     actually runs. See routes/projects.ts for why the Sales Agent folded in. */
  '/api/projects.php': handleProjects,
  /* The New Project wizard's reading step: a request, its files and pages
     understood before anybody is asked a question, blueprint edits, and the
     microphone's transcript. See routes/intake.ts. */
  '/api/intake.php': handleIntake,
  '/api/site-plan.php': handleSitePlan,
  '/api/video.php': handleVideo,
  '/api/video-file.php': handleVideoFile,
  /* The Media Center's pictures: graphics exported from the designer, uploads
     to design with, and CC0 photo search (GET ?photo= serves one). */
  '/api/media.php': (req, env) => (req.method === 'GET' ? handleMediaPhoto(req, env) : handleMedia(req, env)),
  '/api/design-themes.php': handleDesignThemes,
  '/api/setup.php': handleSetup,
  '/api/whitelabel.php': handleWhitelabel,
  /* The client report. `view` answers to nobody signed in — see routes/portal.ts
     for what that changes. */
  '/api/portal.php': handlePortal,
  /* The public shop. Half of this answers to nobody signed in — see
     routes/shop.ts for what that changes. */
  '/api/shop.php': handleShop,
  /* Marketing copy written by the AI, on the server, on the workspace's own
     key. The module used to call this "AI-generated" over string templates. */
  '/api/aiwrite.php': handleAiWrite,
  /* Business ideas, products and orders. */
  '/api/commerce.php': handleCommerce,
  /* Checkout for the customer's own products, on the customer's own Stripe
     account — never the operator's. routes/storefront.ts says why. */
  '/api/storefront.php': handleStorefront,
  '/api/storefront-webhook.php': handleStorefrontWebhook,
  /* The supplier who makes and posts the goods, on the customer's own account. */
  '/api/supplier.php': handleSupplier,
  '/api/smtp-send.php': (req, env) => handleSmtpSend(req, env),
  /* The connection test is the same conversation as a send, stopped after the
     login — so it is the same handler in verify mode rather than a second
     implementation that can drift from the first. */
  '/api/smtp-test.php': (req, env) => handleSmtpSend(req, env, { forceVerify: true }),
  '/api/provider-send.php': handleProviderSend,
  '/api/validate-key.php': handleValidateKey,
  '/api/mail-probe.php': handleMailProbe,
  '/api/imap-fetch.php': handleImapFetch,
  '/api/sms-send.php': handleSmsSend,
  /* Twilio's inbound webhook. Unauthenticated by necessity — Twilio has no
     session — so it identifies the workspace by the number the message was
     sent to, and does nothing at all for a number we do not own. */
  '/api/sms-inbound.php': handleSmsInbound,
  /* Twilio's delivery receipts for texts (S-2). */
  '/api/sms-status-webhook.php': handleSmsStatus,
  /* AI phone calls on the workspace's own Twilio (routes/voiceCalls.ts). The
     three Twilio addresses say "webhook" so they pass the testing site's lock
     untouched: two are signed by Twilio, the media stream by a single-use
     token minted with the TwiML that opened it. */
  '/api/voice-webhook.php': handleVoiceWebhook,
  '/api/voice-status-webhook.php': handleVoiceStatus,
  '/api/voice-stream-webhook.php': handleVoiceStream,
  '/api/call-journey.php': handleCallJourney,
  '/api/call-meeting-webhook.php': handleCallMeeting,
  '/api/service-quote.php': handleServiceQuote,
  /* One web phone of a journey: public, its link is the permission (lib/webPhone.ts). */
  '/api/web-phone.php': handleWebPhone,
  '/api/voice.php': handleVoice,
  /* Vapi's server messages (routes/vapiWebhook.ts): the install's secret header, then read back from Vapi. */
  '/api/vapi-webhook.php': handleVapiWebhook,
  '/api/extension.php': handleExtension,

  '/api/track.php': handleTrack,
  '/api/unsubscribe.php': handleUnsubscribe,
  '/api/booking.php': handleBooking,
  /* The booking page's photo, logo and short clip — public by random key. */
  '/api/booking-media.php': handleBookingMedia,
  /* Published websites and funnels (/s/<slug>): public `get`, signed-in publish. */
  '/api/published.php': handlePublished,
  /* The install owner's own strategy call — public booking, owner-only settings. */
  '/api/strategy-call.php': handleStrategyCall,
  '/api/lead-revenue.php': handleLeadRevenue,
  /* Medical billing / RCM (phase 4): claims, remittances, denials, A/R, prior auth. Synthetic until the launch blockers clear. */
  '/api/rcm.php': handleRcm,
  '/api/snapshots.php': handleSnapshots,
  '/api/estimates.php': handleEstimates,
  '/api/design-jobs.php': handleDesignJobs,
  '/api/quotes.php': handleQuotes,
  '/api/quote-view.php': handleQuoteView,
  '/api/site-projects.php': handleSiteProjects,
  '/api/site-portal.php': handleSitePortal,
  /* PayFast for milestone invoices: the subscriber's own merchant account, a client's Pay button, and
     PayFast's signed callback ("webhook" in the path passes the testing site's lock). */
  '/api/payfast.php': handlePayFast,
  '/api/payfast-webhook.php': handlePayFastWebhook,
  /* Office mode and AI staff (docs/claude/office.md): the office, hiring, the one monthly bill,
     and PayFast's callback for office bills on the operator's own merchant account. */
  '/api/office.php': handleOffice,
  /* The sun dashboard's map (docs/protron-sun): workspaces, services, recent work. */
  '/api/network.php': handleNetwork,
  '/api/marketplace.php': handleMarketplace,
  '/api/office-payfast-webhook.php': handleOfficePayFastWebhook,
  '/api/whatsapp.php': handleWhatsApp,
  '/api/whatsapp-webhook.php': handleWhatsAppWebhook,
  '/api/deliverability.php': handleDeliverability,
  '/api/placement.php': handlePlacement,
  '/api/blog-publish.php': handleBlogPublish,

  /* How this app charges its own subscribers, on whichever processor the
     owner connected. The stripe-* endpoints below are the older, Stripe-only
     way in and still work — see routes/billing.ts. */
  '/api/billing.php': handleBilling,
  '/api/billing-webhook.php': handleBillingWebhook,
  /* Pay as you go and credit (lib/credit.ts). Refused unless PAYG is on. */
  '/api/credit.php': handleCredit,
  /* The install owner's one-customer support view (OPS-2). */
  '/api/customer-view.php': handleCustomerView,
  /* Bounces and complaints from the hosted-mail sending provider (E-7). */
  '/api/mail-webhook.php': handleMailWebhook,
  /* Incoming webhooks: leads from another tool (a chat inbox, a Google Sheet)
     into one business workspace's contacts and pipeline. The secret address
     is the credential (routes/leadWebhook.ts); the screen's side is
     /api/hooks.php, session and workspace checked. */
  '/api/lead-webhook.php': handleLeadWebhook,
  '/api/hooks.php': handleHooks,
  '/api/stripe-config.php': handleStripeConfig,
  '/api/stripe-checkout.php': handleStripeCheckout,
  '/api/stripe-portal.php': handleStripePortal,
  '/api/stripe-webhook.php': handleStripeWebhook,

  /* Businesses from OpenStreetMap, free and with no key. The Google Places
     route below it is kept for installs that configured one, but it is no
     longer what the app reaches for. */
  '/api/prospects.php': handleProspects,
  /* Took a Google key in the request body and checked no workspace. Prospect
     search reads Google through /api/prospects.php on the owner's key now. */
  '/api/places-search.php': async () => json({ success: false, error: 'Business search moved to /api/prospects.php. Reload the page.', message: 'Business search moved to /api/prospects.php. Reload the page.' }, 410),
  /* Was the legacy Places Details call, with the key in the request body and
     no workspace check. Reviews are read by /api/reputation.php now; this
     answers so an old bundle in somebody's tab says where it went. */
  '/api/reviews-fetch.php': async () => json({ success: false, error: 'Reviews are read by the Reputation screen now. Reload the page.', message: 'Reviews are read by the Reputation screen now. Reload the page.' }, 410),
  '/api/yt-thumb.php': (req) => handleYtThumb(req),
  '/api/img-proxy.php': (req) => handleImgProxy(req),
  /* A client's logo, for emails and saved posts that cannot carry it inline.
     Public by necessity — a mail client has no session — so every address is
     signed. See lib/brandLogo.ts. */
  '/api/logo.php': handleLogo,
  /* The photo on a chat widget, drawn on other people's websites. Public;
     the address is a random key that names nothing else. lib/widgetAvatar.ts. */
  '/api/widget-avatar.php': handleWidgetAvatar,
  '/api/user-avatar.php': handleUserAvatar,

  '/api/diagnostics.php': handleDiagnostics,
  '/api/install.php': async () => handleInstall(),
};

async function serve(req: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  /*
   * A client report's link preview.
   *
   * The page itself already titles its own tab, but a messenger drawing a
   * preview card runs no JavaScript — it reads the og: tags out of the served
   * HTML, which name this platform. On a link whose whole purpose is being
   * pasted to somebody else's client, that preview is the white label falling
   * over at the last step.
   *
   * So the asset is fetched and rewritten on the way out. The client's name
   * comes from the token, which means a pasted link previews as their own
   * business rather than as anything of ours.
   */
  if (url.pathname.startsWith('/p/')) {
    const res = await env.ASSETS.fetch(req);
    const token = url.pathname.slice(3).split('/')[0].toLowerCase();
    let client = '';
    if (token.length >= 24) {
      const row = await env.DB.prepare(
        `SELECT COALESCE(f.name, '') AS name FROM crm_client_portals p
         LEFT JOIN crm_portfolios f ON f.id = p.portfolio_id
         WHERE p.token = ? AND p.enabled = 1`,
      ).bind(token).first<{ name: string }>().catch(() => null);
      client = row?.name ?? '';
    }
    /* A dead or unknown link gets a neutral title rather than ours — it still
       must not advertise the platform, and it must not confirm that the token
       was ever real. */
    const title = client ? `${client} — progress` : 'Progress report';
    return new HTMLRewriter()
      .on('title', { element(el) { el.setInnerContent(title); } })
      .on('meta[property^="og:"], meta[name^="twitter:"]', {
        element(el) {
          const key = el.getAttribute('property') ?? el.getAttribute('name') ?? '';
          if (key.endsWith(':title')) el.setAttribute('content', title);
          else if (key.endsWith(':site_name')) el.setAttribute('content', client || 'Progress report');
          else if (key.endsWith(':description')) el.setAttribute('content', 'A read-only summary of work in progress.');
          /* Images and URLs are ours and are removed rather than replaced:
             there is no per-client image to put there, and our logo in a
             preview card is the same leak in a different shape. */
          else if (key.endsWith(':image') || key.endsWith(':url')) el.remove();
        },
      })
      .transform(res);
  }

  /* A typed short address for a service page: one permanent redirect, so the canonical page is the only copy. */
  const alias = PAGE_ALIASES[url.pathname.replace(/\/+$/, '').toLowerCase()];
  /* A service site where the services are not shown (servicesPublic — the
     incubator's hosts): on the public site a real 404 with the not-found head
     (below, isKnownPublicPath says no), since the owner took them off live on
     2026-11-18; on our other hosts (the app) a temporary redirect home, so
     neither a visitor nor a crawler finds a page the owner is still testing. */
  const hiddenService = !!(alias || industryFor(url.pathname) || url.pathname.replace(/\/+$/, '').toLowerCase() === GROWTH_TERMS_PATH) && speaksAsUs(url.hostname) && !servicesPublic(url.hostname);
  if (hiddenService && !isPublicSiteHost(url.hostname)) return Response.redirect(`${url.origin}/`, 302);
  if (alias && !hiddenService && speaksAsUs(url.hostname)) return Response.redirect(`${url.origin}${alias}${url.search}`, 301);

  /* The trade pages' head, for crawlers and link previews (lib/industryPages.ts). */
  const trade = hiddenService ? null : industryFor(url.pathname);
  if (trade) {
    const res = await env.ASSETS.fetch(req);
    const html = (res.headers.get('content-type') ?? '').includes('text/html');
    return html && speaksAsUs(url.hostname) ? rewriteIndustryHead(res, trade) : res;
  }
  /* Only the public site has pages to list. Elsewhere these fall through to
     the platform, as they always did. */
  if ((url.pathname === '/sitemap.xml' || url.pathname === '/robots.txt') && isSiteHost(url.hostname)) {
    const xml = url.pathname === '/sitemap.xml';
    return new Response(xml ? sitemapXml(servicesPublic(url.hostname), seoLastmod) : robotsTxt(), {
      headers: { 'Content-Type': xml ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
    });
  }

  /* The written pages — features, the comparison, the guides — are finished
     HTML from here (lib/seo). On the site, the testing copy (behind its lock)
     and a developer's machine; the app's address sends them to the site. */
  if ((req.method === 'GET' || req.method === 'HEAD') && isSeoPath(url.pathname) && speaksAsUs(url.hostname)) {
    const path = seoPath(url.pathname);
    if (url.hostname.toLowerCase() === 'app.protectedcentral.com') return Response.redirect(`https://protectedcentral.com${path}`, 301);
    if (path !== url.pathname) return Response.redirect(`${url.origin}${path}${url.search}`, 301);
    const html = seoHtml(path, finderOn(url.hostname));
    if (html) {
      return new Response(req.method === 'HEAD' ? null : html, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=600',
          /* public/_headers covers files, not a page the Worker writes. */
          'Content-Security-Policy': "script-src 'self' https://static.cloudflareinsights.com; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'SAMEORIGIN',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        },
      });
    }
  }

  /* The public site: its own head for each page, and a real 404 for an
     address it does not have (PUB-4, lib/publicPages.ts). */
  if (isPublicSiteHost(url.hostname) && (req.method === 'GET' || req.method === 'HEAD') && !url.pathname.startsWith('/api/')) {
    const known = isKnownPublicPath(url.pathname, url.hostname);
    /* A customer's page — protectedcentral.com/<brand>/<page> (2026-11-19).
       A 200 with the page's own title and description for a crawler or a
       link preview, and still a real 404 for a brand nobody published. */
    if (!known && brandPath(url.pathname)) {
      const hit = await findBrandPage(env, url.pathname).catch(() => null);
      if (hit) {
        const seo = (() => { try { return JSON.parse(hit.seo) as { title?: string; description?: string }; } catch { return {}; } })();
        const res = await env.ASSETS.fetch(req);
        if ((res.headers.get('content-type') ?? '').includes('text/html')) {
          return rewritePageHead(res, { title: seo.title || hit.name, description: seo.description || '' }, url.pathname, false);
        }
        return res;
      }
    }
    const head = known ? headFor(url.pathname) : NOT_FOUND_HEAD;
    if (head) {
      const res = await env.ASSETS.fetch(req);
      if ((res.headers.get('content-type') ?? '').includes('text/html')) {
        const page = rewritePageHead(res, head, url.pathname, !known);
        const at = seoPath(url.pathname);
        if (at === '/') return withSiteWords(page, { words: homeFirstPaint(), jsonLd: homeJsonLd() });
        if (at === '/pricing') return withSiteWords(page, { words: pricingFirstPaint() });
        if (at === STRATEGY_CALL_PATH) return withSiteWords(page, { words: bookingFirstPaint() });
        return known ? withSiteWords(page, {}) : page;
      }
      return res;
    }
  }

  if (!url.pathname.startsWith('/api/')) {
    /* A customer's domain (or free address) set to show their website: the
       served HTML carries their page's title and description, not ours.
       Asked only for hosts that are not our own fixed names, and only for
       pages, so the product's own navigations never pay a lookup. */
    const h = url.hostname.toLowerCase();
    const ours = h === 'localhost' || h === '127.0.0.1' || h.endsWith('.workers.dev')
      || /^(www\.|app\.|testing\.)?protectedcentral\.com$/.test(h);
    if (!ours && (req.method === 'GET' || req.method === 'HEAD') && !/\.[a-z0-9]{1,8}$/i.test(url.pathname)) {
      const hit = await hostPage(env, h, url.pathname).catch(() => null);
      if (hit) {
        const seo = (() => { try { return JSON.parse(hit.seo) as { title?: string; description?: string }; } catch { return {}; } })();
        const res = await env.ASSETS.fetch(req);
        if ((res.headers.get('content-type') ?? '').includes('text/html')) {
          return rewriteHostHead(res, { title: seo.title || hit.name, description: seo.description || '' }, `https://${h}${url.pathname}`);
        }
        return res;
      }
    }
    /* The app's own address: kept out of search results (lib/industryHead.ts),
       except the pages it serves for customers, which are theirs to have found. */
    if (h === 'app.protectedcentral.com' && (req.method === 'GET' || req.method === 'HEAD') && isAppOnlyPath(url.pathname)) {
      const res = await env.ASSETS.fetch(req);
      return (res.headers.get('content-type') ?? '').includes('text/html') ? rewriteAppHead(res, url.pathname === '/' ? null : headFor(url.pathname), seoPath(url.pathname)) : res;
    }
    /* Not ours: static assets and the SPA fallback are the platform's job. */
    return env.ASSETS.fetch(req);
  }

  const pre = preflight(req);
  if (pre) return pre;

  const handler = ROUTES[url.pathname];
  if (!handler) {
    return json({ success: false, error: `No endpoint at ${url.pathname}`, message: `No endpoint at ${url.pathname}` }, 404);
  }

  try {
    /* The session cookie stands in for the token the page no longer holds
       (lib/session.ts). Webhooks are signed over their raw bodies and carry
       no cookie, so they are left exactly as they arrived. */
    const webhook = /webhook|sms-inbound/.test(url.pathname);
    const inbound = webhook ? req : await withCookieToken(req, tokens => liveSessionOf(env, tokens));
    /* What this request saves is noted, so a busy AI answer is only marked
       for the page to send again when nothing was saved (lib/writeWatch.ts). */
    const watched = watchWrites(env);
    if (url.pathname === '/api/auth.php') {
      /*
       * Same-origin JSON only (W-1). This is the route that issues sessions,
       * and a cross-site page could post a text/plain form to it — no
       * preflight — signing a visitor into the attacker's account (login
       * CSRF). JSON forces a preflight, and the origin check closes the
       * preflight too, since preflight() answers any origin. Elsewhere the
       * cookie already only stands in for the token on same-origin requests
       * (withCookieToken), so a foreign page has no session to borrow; this
       * is the one route where it could be handed one.
       */
      if (req.method === 'POST' && !apiCallFromHere(req, url)) {
        return json({ success: false, error: 'This request must come from this site.', message: 'This request must come from this site.' }, 403);
      }
      let action = '';
      try { action = String((JSON.parse(await inbound.clone().text()) as { action?: string }).action ?? ''); } catch { action = ''; }
      return await withSessionCookie(inbound, await handler(inbound, watched.env, ctx), action, inbound !== req || action === 'adopt_cookie');
    }
    return retryable(await handler(inbound, watched.env, ctx), watched, url.pathname);
  } catch (e) {
    /* A thrown error must not become a 500 with a stack trace in it: the
       client shows `message` to the customer, and a database error string is
       not something they can act on or should see. */
    /* A reference the customer can quote, and the same one in the log beside
       the real error — so support can find what happened without the
       customer ever being shown a stack, a query or a path. */
    const ref = `PC-${[...crypto.getRandomValues(new Uint8Array(3))].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    console.error(`[${ref}] ${url.pathname} failed:`, e);
    const msg = `Something went wrong while processing your request. Please try again. If it keeps happening, quote reference ${ref}.`;
    return new Response(JSON.stringify({ success: false, error: msg, message: msg, ref }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
}

/** A JSON POST from this site's own pages, an app shell on it, or no page at all (a server or a test). */
/** Of several session cookies, the first that is still a session (lib/session.ts withCookieToken). */
async function liveSessionOf(env: Env, tokens: string[]): Promise<string | null> {
  for (const t of tokens.slice(0, 4)) if (await userFromToken(env.DB, t)) return t;
  return null;
}

function apiCallFromHere(req: Request, url: URL): boolean {
  if (!/application\/json/i.test(req.headers.get('Content-Type') ?? '')) return false;
  const site = req.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') {
    /* Vite's dev server (5173) calling the local Worker (8787) is cross-port, never cross-site in production. */
    return url.hostname === 'localhost' && /^http:\/\/localhost:\d+$/.test(req.headers.get('Origin') ?? '');
  }
  if (sameOrigin(req)) return true;
  return url.hostname === 'localhost' && /^http:\/\/localhost:\d+$/.test(req.headers.get('Origin') ?? '');
}

/**
 * The live site's AI key vault, for the testing site only (lib/liveVault.ts).
 *
 * An RPC entrypoint: callable only through a service binding in this
 * Cloudflare account (staging's `LIVE_VAULT`), never from a URL. It answers
 * the install-wide AI keys — never a customer workspace's own key, never any
 * other credential. A Worker that itself reads a vault (staging) answers
 * nothing, so the keys only ever flow live → testing.
 */
export class AiVault extends WorkerEntrypoint<Env> {
  async aiKeys(): Promise<{ key: string; label: string }[]> {
    const env = this.env;
    if (env.LIVE_VAULT || env.STAGING_GATE_HASH || env.SELF_SERVE_SIGNUP === 'off') return [];
    await useWrapKey(env);
    const keys = await readInstallKeys(env, { withLive: false });
    return keys.filter(k => k.source !== 'workspace' && k.source !== 'live').map(k => ({ key: k.key, label: k.label }));
  }
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    await useWrapKey(env);
    adoptTwilioBase(env.TWILIO_BASE);
    adoptStripeBase(env.STRIPE_BASE);
    const url = new URL(req.url);
    /* The testing site's lock, before anything is served (lib/stagingGate.ts). Live has none. */
    const gate = await stagingGate(req, env, url);
    if (gate && 'stop' in gate) return gate.stop;
    const res = await serve(req, env, ctx, url);
    return gate ? markGated(res, gate.setCookie) : res;
  },
  /**
   * Mail for a customer's own domain, from Cloudflare Email Routing's
   * catch-all rule (lib/hostedMail.ts). An address that does not exist is
   * refused, so the sender gets a bounce; a failure here is refused too
   * rather than silently dropped.
   */
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    await useWrapKey(env);
    try {
      /* The sending network's own domains first: a customer's can never be one of them (lib/sendNetwork.ts). */
      const mine = await receiveHere(message, env);
      if (mine && mine !== 'done') await takeReply(env, mine);
      if (!mine) await receiveHostedMail(message, env);
    } catch (e) {
      console.log(`[email] ${String(e)}`);
      message.setReject('This mailbox could not take the message just now — please try again later.');
    }
  },
  /**
   * The cron tick.
   *
   * Cloudflare calls this on the schedule in wrangler.jsonc whether or not
   * anybody is using the app, which is the entire point: scheduled campaigns
   * and sequence follow-ups now go out on their own.
   */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    await useWrapKey(env);
    adoptTwilioBase(env.TWILIO_BASE);
    /* Video Studio's own minute: processing goes on in the cloud with nobody's
       editor open (runVideoJobs). Kept off the main tick so a long render
       wait never delays a campaign send, and the main tick's order stays as
       it is below. */
    if (event.cron === VIDEO_CRON) {
      ctx.waitUntil(runVideoJobs(env, 52_000, true)
        .then(v => { if (v.ran) console.log(`[cron] video minute: ${v.ran} job step(s)`); })
        .catch(e => console.log(`[cron] video minute: ${String(e)}`)));
      /* Its own waitUntil: a render that fails or hangs must not stop a call that is due, nor the other way round. */
      ctx.waitUntil(runCallQueue(env)
        .then(c => { if (c.placed) console.log(`[cron] calls: ${c.placed} placed`); })
        .catch(e => console.log(`[cron] calls: ${String(e)}`)));
      /* A client-finder set-up whose customer closed the page goes on here (lib/clientSetup.ts). */
      ctx.waitUntil(runClientSetups(env)
        .then(n => { if (n) console.log(`[cron] client set-ups: ${n} job(s)`); })
        .catch(e => console.log(`[cron] client set-ups: ${String(e)}`)));
      ctx.waitUntil(runClientCampaigns(env)
        .then(n => { if (n) console.log(`[cron] client campaigns: ${n} job(s)`); })
        .catch(e => console.log(`[cron] client campaigns: ${String(e)}`)));
      /* Emails to people first, then our own mailboxes' checks: both go through the one outgoing server. */
      ctx.waitUntil(runClientSending(env)
        .then(r => { if (r.wrote || r.sent) console.log(`[cron] client sending: ${r.wrote} written, ${r.sent} sent`); })
        .catch(e => console.log(`[cron] client sending: ${String(e)}`)));
      /* The day's emails divided among a customer's campaigns, where they switched that on (lib/clientManage.ts). */
      ctx.waitUntil(runClientManage(env)
        .then(n => { if (n) console.log(`[cron] client manage: ${n} looked at`); })
        .catch(e => console.log(`[cron] client manage: ${String(e)}`)));
      /* What people answered: sorted, drafted, and sent where the customer switched that on (lib/clientReplies.ts). */
      ctx.waitUntil(runClientReplies(env)
        .then(r => { if (r.read || r.sent) console.log(`[cron] client replies: ${r.read} read, ${r.sent} sent`); })
        .catch(e => console.log(`[cron] client replies: ${String(e)}`)));
      ctx.waitUntil(recheckDomains(env).then(() => runWarmUp(env))
        .then(n => { if (n) console.log(`[cron] warm-up: ${n}`); })
        .catch(e => console.log(`[cron] warm-up: ${String(e)}`)));
      /* Testing only, once per revision: Talk live tried against the real Google. */
      ctx.waitUntil(runLiveCheck(env, ctx)
        .then(r => { if (r) console.log(`[cron] live voice check: ${r}`); })
        .catch(e => console.log(`[cron] live voice check: ${String(e)}`)));
      return;
    }
    ctx.waitUntil((async () => {
      const started = Date.now();

      /*
       * Autopilot decides first, the sends go second, in that order and in the
       * same tick.
       *
       * Enrolling somebody is what makes a message due, so planning after
       * sending would make every lead Autopilot picks up wait a full tick for
       * no reason. The enrolments it creates are due immediately, and the pass
       * below picks them up as it goes — the same argument runDueSchedules
       * settled for scheduled campaign starts.
       */
      /*
       * Provisioning first, before anything else on the tick.
       *
       * A customer who has just paid is watching a progress list right now, and
       * every other pass here is measured in hours rather than seconds. It also
       * has to come before Autopilot: an order's last step hands a project to
       * the planner, and running the planner first would make that project wait
       * a full tick for a plan it could have had immediately.
       */
      const setups = await runPendingSetups(env);

      /*
       * Daily prospect finders before Autopilot, for the same reason: the
       * people a finder adds to a project's audience are what the planner
       * proposes to its outreach, and finding them after planning would make
       * each one wait a day. One small, bounded step per finder per tick.
       */
      const finders = await runProspectFinders(env).catch(e => ({ ran: 0, added: 0, found: 0, notes: [String(e)] }));

      const auto = await runAutopilot(env);
      /*
       * Replies before sends, for the same reason planning comes before both:
       * answering a lead is the most time-sensitive thing on this tick, and a
       * person who emails at nine should not wait for a campaign batch first.
       */
      const replies = await runReplies(env);
      /*
       * Automations before the campaign batch, for the same reason replies come
       * before both.
       *
       * An automation is what answers a form the moment it is filled in — the
       * acknowledgement, the tag, the task. A campaign batch is a scheduled
       * send that has already waited hours for its hour, so letting it go first
       * would put a queue of newsletters in front of somebody's "thanks, we
       * have got your enquiry".
       */
      const flows = await runAutomations(env);
      /* What those automations asked to change on a contact, applied to the
         synced list now rather than whenever somebody next opens the app. */
      const cloudChanges = await applyContactChangesInCloud(env).catch(() => ({ applied: 0 }));
      if (cloudChanges.applied) console.log(`[cron] ${cloudChanges.applied} contact change(s) applied in the cloud`);
      /*
       * Scheduled agents after the contact passes and before the batch.
       *
       * They answer nobody, so nothing is waiting on them the way a lead is
       * waiting on a reply — but they write into the same content lists the
       * digest then reports on, and running them after the digest would mean
       * every morning's post was first mentioned the following morning.
       *
       * They also call a model several times over, which is the slowest thing
       * on this tick. `MAX_AGENTS_PER_TICK` is what keeps that from eating the
       * batch's time: a workspace with thirty agents gets through them over
       * several ticks rather than starving everybody else on one.
       */
      const agents = await runProjectAgents(env);
      /*
       * Video Studio's jobs that nobody is watching — an upload into an
       * Autopilot project, a render left running when the tab closed. The
       * open screen and the engine's poke advance them faster; this is what
       * makes sure they finish. Bounded: it mostly asks the engine how far
       * a render has got, and transcribes a few pieces at most.
       */
      const video = await runVideoJobs(env).catch(e => { console.log(`[cron] video: ${String(e)}`); return { ran: 0 }; });
      if (video.ran) console.log(`[cron] video: ${video.ran} job step(s)`);
      const report = await runScheduledSends(env);
      /* Construction site work (Release 5): photos to clients within five minutes of upload, invoice
         reminders on the due date and +3/+7 days, a weekly note to a client who has heard nothing.
         After the campaign sends so a busy construction tick never delays them; never throws. */
      const site = await runSiteWork(env);
      if (site.photos || site.reminders || site.weekly || site.notes.length) console.log(`[cron] site: ${site.photos} photo(s), ${site.reminders} reminder(s), ${site.weekly} weekly; ${site.notes.join('; ')}`);
      /* Quote reminders on the owner's days (spec: 1, 3, 7, 14, 30) until the client replies,
         accepts or says STOP. Same place and rules as the site work; never throws. */
      const fu = await runQuoteFollowups(env);
      if (fu.sent || fu.stopped || fu.notes.length) console.log(`[cron] quote follow-ups: ${fu.sent} sent, ${fu.stopped} stopped; ${fu.notes.join('; ')}`);
      /* Office mode (docs/claude/office.md): period ends, renewal invoices 3 days ahead, unpaid
         staff on leave, a few queued staff tasks, managers' 9 AM summaries. After the sends,
         before the digests; off unless OFFICE_MODE is on; never throws. */
      const office = await runOffice(env);
      if (office.billsOpened || office.tasksRun || office.summaries || office.notes.length) console.log(`[cron] office: ${office.billsOpened} bill(s), ${office.tasksRun} task(s), ${office.summaries} summary(ies); ${office.notes.join('; ')}`);
      /*
       * The digest goes last, and only in the customer's own morning.
       *
       * Last because it reports on the three passes above, and a digest sent
       * before them would describe yesterday while today's work sat unmentioned
       * a few milliseconds away.
       */
      /* The Marketplace monitor: listings not read for 20 hours, 24 a tick, before the digest that
         could mention them (lib/marketCheck.ts). Never throws. */
      const market = await runMarketChecks(env).catch(e => ({ checked: 0, notes: [String(e)] }));
      if (market.checked || market.notes.length) console.log(`[cron] market: ${market.checked} listing(s) read; ${market.notes.join('; ')}`);
      const digest = await runDigests(env);

      /* Protron's campaign watch: after the sends and the digest it reads
         from, hourly, telling a customer when a campaign is doing badly and
         asking to fix it (lib/protronWatch.ts). Never throws. */
      const watch = await runProtronWatch(env);
      for (const n of watch.notes.slice(0, 5)) report.notes.push({ accountId: '', text: n, kind: 'problem' });

      /* Protron's messages in the live chat (lib/protronFeed.ts): after the
         watch and the sends, so it reports what this tick did and what now
         waits for a yes. It sends no mail, so it costs the tick only reads
         and a few inserts. */
      const feed = await runProtronFeed(env);
      for (const n of feed.notes.slice(0, 3)) report.notes.push({ accountId: '', text: n, kind: 'problem' });

      /*
       * The install owner's own mail about their trial customers: the day 1, 3
       * and 5 emails to people who have not started, then the owner's morning
       * digest, which reports on them — so it goes second. After the customers'
       * digests because nothing here is waiting on a person the way their
       * Autopilot queue is. Both gate themselves (every half hour, once a day).
       */
      const trialMail = await runTrialMail(env);

      /* The owner's support desk (lib/supportDesk.ts): permissions to open a
         customer's account that ran out — ended by the clock at the gate
         already, this marks them and sends "access has ended" — then the next
         batch of the owner's emails to customers, then reminders about support
         replies nobody has read (lib/unreadNudge.ts, gated to every 10 min).
         None of them throws into the passes after. */
      await runSupportAccess(env).catch(() => null);
      const bcast = await runBroadcasts(env).catch(() => ({ sent: 0, failed: 0, note: '' }));
      if (bcast.note) report.notes.push({ accountId: '', text: bcast.note, kind: 'problem' });
      const unread = await runUnreadNudges(env).catch(() => ({ sent: 0, failed: 0, notes: [] as string[] }));
      if (unread.sent || unread.failed) console.log(`[cron] unread reminders: ${unread.sent} sent, ${unread.failed} failed`);
      /* Reported problems nobody answered, listed for the owner again at their
         two hours of the day (lib/problemFix.ts; gated to once per hour slot). */
      const fixes = await runFixDigest(env).catch(() => ({ listed: 0, diagnosing: false, note: '' }));
      if (fixes.note) report.notes.push({ accountId: '', text: fixes.note, kind: 'problem' });

      /* Reminders for the owner's own strategy calls — a person is waiting on
         this one, so it goes with the owner's other mail; it never throws into
         the passes after it. */
      await strategyReminders(env).catch(() => 0);
      /* And the "how did it go?" an hour after each call — the same mailbox, the same never-throws. */
      await strategyReviewAsks(env).catch(() => 0);
      /* Customers' booking pages: the reminder each guest gets before their
         meeting (the Automations tab's switch), from the workspace's own mailbox. */
      await bookingReminders(env).catch(() => 0);

      /*
       * Telling somebody an engagement event happened.
       *
       * After the digest and before the housekeeping. It sends mail, so it
       * belongs with the other things that send mail — and it is deliberately
       * not inside the request that created the event: a slow mail server must
       * not make a stranger's contact form slow, and a refused mailbox must not
       * lose the lead behind the notification.
       */
      const engage = await runEngageDispatch(env);
      for (const n of engage.notes.slice(0, 5)) {
        report.notes.push({ accountId: '', text: n, kind: 'problem' });
      }

      /*
       * Reviews from Google, and the review requests Autopilot queued.
       *
       * After the engagement notifications: nobody is waiting on a review being
       * read the way somebody is waiting on "we got your enquiry", and the
       * requests it sends are a polite ask, not a reply. It gates itself to every
       * fifteen minutes, and each workspace to every six hours.
       */
      const reputation = await runReputation(env);
      for (const n of reputation.notes.slice(0, 5)) {
        report.notes.push({ accountId: '', text: n, kind: 'problem' });
      }

      /* An automation that could not send because nothing is connected belongs
         in the same place a customer already looks to find out what the
         schedule did while they were away. */
      for (const n of flows.notes.slice(0, 5)) {
        report.notes.push({ accountId: '', text: n, kind: 'problem' });
      }

      /*
       * Housekeeping, after everything that matters, and at most once an hour.
       *
       * It used to be four prunes on every one of the 288 daily ticks, three of
       * them asking for "keep the newest ten thousand rows" — which SQLite can
       * only answer by sorting the whole table and testing every row against a
       * list of ten thousand ids. Each one therefore read about as many rows as
       * the table holds, every five minutes, to delete nothing at all on almost
       * every run. That was the bulk of this account sitting at 77% of
       * Cloudflare's daily D1 operation limit on very little real traffic.
       *
       * Now it deletes by age against an index, and its own gate decides
       * whether this is the hour. It reports nothing to a customer because
       * there is nothing they could do about it.
       */
      const swept = await runHousekeeping(env);
      /* Stored files: closed workspaces' (T-3) every tick until done, and one
         page of the daily orphan pass (W-5). Both bounded, both silent. */
      const purged = await runStoragePurges(env);
      const orphans = await sweepOrphans(env);
      /* The owner's AI health check (lib/aiHealth.ts): last, because it
         reports on what this tick's AI calls left behind, and nothing waits
         on it. It gates itself to once an hour and makes no AI call. */
      /* Every AI key asked for one word, every 15 minutes, before the health
         check reads the result (lib/aiProbe.ts) — so a dead key is rested
         and reported before a customer is sent to it. */
      const probe = await runAiProbe(env).catch(() => null);
      if (probe && probe.working < probe.total) console.log(`[cron] ai keys: ${probe.working} of ${probe.total} answered`);
      const aiHealth = await runAiHealth(env).catch(e => ({ ran: true, due: 0, sent: false, detail: String(e) }));
      if (aiHealth.due) console.log(`[cron] ai health: ${aiHealth.detail}`);

      const ms = Date.now() - started;

      /* Autopilot's problems belong in the same place a customer already looks
         to find out what the schedule did while they were away. */
      for (const n of auto.notes.slice(0, 10)) report.notes.push({ accountId: '', text: n, kind: 'problem' });
      for (const n of replies.notes.slice(0, 10)) report.notes.push({ accountId: '', text: n, kind: 'problem' });
      for (const n of digest.notes.slice(0, 5)) report.notes.push({ accountId: '', text: n, kind: 'problem' });
      /* Written to the database as well as the log: the log is for us, the row
         is for the customer asking why their campaign did not go out. */
      await recordTick(env, ms, report);
      /* Logged rather than swallowed: with no user watching, this log is the
         only account of what the schedule actually did. */
      console.log(JSON.stringify({
        cron: event.cron, ms,
        accounts: report.accounts, sent: report.sent, failed: report.failed,
        started: report.started,
        setups,
        autopilot: {
          planned: auto.planned, carried: auto.carried,
          awaiting: auto.awaiting, failed: auto.failed,
        },
        replies: {
          read: replies.read, replied: replies.replied,
          drafted: replies.drafted, refused: replies.refused, failed: replies.failed,
        },
        digest: { sent: digest.sent, skipped: digest.skipped, failed: digest.failed },
        /* Counts only: the addresses are the owner's business, and the owner's
           digest names them. */
        trialMail: { nudged: trialMail.nudged, failed: trialMail.failed, skipped: trialMail.skipped, digest: trialMail.digest, notes: trialMail.notes.slice(0, 3) },
        /* `skipped` kept separate from `produced` on purpose: a feed with
           nothing new in it is the ordinary case, and folding it into a
           success count would make a quiet week look like a busy one. */
        agents: { ran: agents.ran, produced: agents.produced, skipped: agents.skipped, failed: agents.failed },
        finders: { ran: finders.ran, found: finders.found, added: finders.added },
        ...(reputation.ran ? { reputation: { checked: reputation.checked, added: reputation.added, failed: reputation.failed, requestsSent: reputation.requestsSent, requestsFailed: reputation.requestsFailed } } : {}),
        /* Absent on most ticks, which is the point of the gate. */
        ...(swept.ran ? { housekeeping: { deleted: swept.deleted } } : {}),
        ...(purged || orphans.deleted ? { storage: { purged, orphans: orphans.deleted } } : {}),
        notes: report.notes.slice(0, 20),
      }));
    })());
  },
} satisfies ExportedHandler<Env>;
