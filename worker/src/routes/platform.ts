/**
 * /api/platform.php — what the install owner provides to every customer, and
 * whether each piece of it works right now.
 *
 * ── Why one screen ──
 *
 * The owner's keys grew up one feature at a time and each landed beside the
 * feature that needed it: the AI key in AI Engine, the Google Maps key in
 * Integrations, the Google client in Security, payments in Billing, the
 * registrar in Domains & Email. Each was right where it was and none of them
 * answered "is everything my customers rely on actually connected?". This
 * does, in one read, and points at the one panel that sets each — it sets
 * nothing itself, so there is still exactly one implementation of each.
 *
 * ── What it never says ──
 *
 * A secret. Not a value, not a masked tail, not a length. "Set", "checked
 * when", "what Google or the processor last said" — the same rule as every
 * other endpoint (CLAUDE.md → Secrets). For the ones that live as Cloudflare
 * secrets it says only whether the Worker can see one.
 *
 * Owner only, on the server. A customer forcing the tab open gets a 403.
 */
import { apnsConfigured, serviceAccount } from '../lib/push';
import { geoState } from './geoapify';
import { verifierState } from './emailVerifier';
import { peopleFinderState } from './peopleFinder';
import { registerState } from './companiesHouse';
import { body, fail, json } from '../lib/http';
import { metaGet, userFromToken, type Env, type SessionUser } from '../lib/db';
import { describePool } from '../lib/aiPool';
import { managedBuyingEnabled } from '../lib/provisioning';
import { googleCreds } from '../lib/googleAuth';
import { installPlacesKey, placesUsage } from '../lib/googlePlaces';
import { PROVIDERS as VOICE_PROVIDERS } from '../lib/voice';
import { systemMailStatus } from './systemMail';
import { loadSettings as loadStrategySettings } from './strategyCall';
import { fixConfig } from '../lib/problemFix';
import { liveAiUsage, usageReport } from '../lib/usageReport';
import { hostedConfigView } from '../lib/hostedMail';
import { saveCaps, saveFreeLimits } from '../lib/aiUsage';
import { loadVapi, markVapi, saveVapi, vapi } from '../lib/voiceVapi';

interface Req { token?: string; action?: string; caps?: unknown; limits?: unknown; privateKey?: string; model?: string }

const isOwner = (u: SessionUser) => u.role === 'agency' && !u.accountId;

/** ok: working and proved · unchecked: set, not yet proved · error: last check refused · off: not set. */
type State = 'ok' | 'unchecked' | 'error' | 'off';

export interface Service {
  id: string;
  name: string;
  /** What a customer loses when it is not working — the reason to care. */
  powers: string;
  state: State;
  /** One sentence about the current state, in words the owner acts on. */
  detail: string;
  /** When it was last proved working, when that is known. */
  checkedAt: string | null;
  lastError: string;
  /** Where it is set: a Settings tab, a screen, or the checklist when only the owner's hands can do it. */
  where: { label: string; tab?: string; path?: string };
  /** Only the Google Maps key has these. */
  usage?: Awaited<ReturnType<typeof placesUsage>>;
  ownKeys?: number;
  /** Nice to have, not something customers are missing today: not counted as needing attention. */
  optional?: boolean;
}

interface ProviderRow { kind: string; provider: string; status: string; lastError: string; updatedAt: string; connected: number }

const stateOf = (r: ProviderRow | undefined): State =>
  !r?.connected ? 'off' : r.status === 'ok' ? 'ok' : (r.status === 'error' || r.status === 'failed') ? 'error' : 'unchecked';

export async function platformStatus(env: Env): Promise<{ services: Service[] }> {
  const { results } = await env.DB.prepare(
    "SELECT kind, provider, status, last_error AS lastError, updated_at AS updatedAt, (credentials != '') AS connected FROM crm_install_providers",
  ).all<ProviderRow>();
  const rows = new Map((results ?? []).map(r => [r.kind, r]));
  const row = (k: string) => rows.get(k);
  const services: Service[] = [];

  /* ── AI (Gemini) — the same order loadAiKey reads it in ── */
  {
    const explicit = row('ai');
    const owned = await env.DB.prepare(
      `SELECT c.verified_at AS verifiedAt, c.last_error AS lastError
       FROM crm_ai_config c
       JOIN crm_workspaces w ON w.account_id = c.account_id
       JOIN crm_users u ON u.email = w.owner_email
       WHERE u.account_id IS NULL AND u.role = 'agency' AND c.api_key != ''
       ORDER BY (c.last_error = '') DESC, (c.verified_at IS NOT NULL) DESC
       LIMIT 1`,
    ).first<{ verifiedAt: string | null; lastError: string }>().catch(() => null);
    const env_ = !!(env.AI_API_KEY ?? '').trim() || !!(env.OPENROUTER_API_KEY ?? '').trim();
    let s: Pick<Service, 'state' | 'detail' | 'checkedAt' | 'lastError'>;
    if (explicit?.connected) {
      s = { state: stateOf(explicit), detail: 'An installation AI key is stored and used first.', checkedAt: explicit.status === 'ok' ? explicit.updatedAt : null, lastError: explicit.lastError };
    } else if (owned) {
      s = owned.lastError
        ? { state: 'error', detail: 'The main AI key is the one everybody uses, and Google last refused it.', checkedAt: null, lastError: owned.lastError }
        : owned.verifiedAt
          ? { state: 'ok', detail: 'The main AI key is the one every customer\'s writing uses.', checkedAt: owned.verifiedAt, lastError: '' }
          : { state: 'unchecked', detail: 'The main AI key is stored but has not been checked with Google — press "Check now" on it below.', checkedAt: null, lastError: '' };
    } else if (env_) {
      s = { state: 'unchecked', detail: 'Only the AI_API_KEY Cloudflare secret is set. It works, but it cannot be checked from here.', checkedAt: null, lastError: '' };
    } else {
      s = { state: 'off', detail: 'No AI key at all: customers without their own cannot have anything written, and the wizard matches words instead of reading them.', checkedAt: null, lastError: '' };
    }
    /* Backup keys take over when the main one fails (lib/aiPool.ts); with
       none, the install has no AI only if there are no backups either. */
    const backups = (await env.DB.prepare('SELECT COUNT(*) AS n FROM crm_ai_keys').first<{ n: number }>().catch(() => null))?.n ?? 0;
    if (backups) {
      s = s.state === 'off'
        ? { state: 'unchecked', detail: `No main key, but ${backups} backup key${backups === 1 ? '' : 's'} below carr${backups === 1 ? 'ies' : 'y'} every AI call.`, checkedAt: null, lastError: '' }
        : { ...s, detail: `${s.detail} ${backups} backup key${backups === 1 ? '' : 's'} take${backups === 1 ? 's' : ''} over if it fails.` };
    }
    /* Live health over stored config (lib/aiPool.ts): a key "verified" last
       week says nothing about the quota it spent this morning. Every key
       resting means no customer can be answered right now, whatever the
       row said. */
    const pool = await describePool(env).catch(() => []);
    if (pool.length) {
      const resting = pool.filter(k => k.restingUntil);
      const downAt = await metaGet(env.DB, 'ai_pool_down_at').catch(() => null);
      const recentlyDown = downAt && Date.now() - Date.parse(downAt) < 6 * 3_600_000;
      if (resting.length === pool.length) {
        s = { state: 'error', detail: `All ${pool.length} AI key${pool.length === 1 ? ' is' : 's are'} resting after failing — customers' AI requests are being told it is on our side. Add a key from another Google Cloud project, or switch billing on.`, checkedAt: null, lastError: resting[0].lastError };
      } else if (resting.length) {
        s = { ...s, detail: `${s.detail} ${resting.length} of ${pool.length} keys are resting after a failure (${resting.map(k => k.label).join(', ')}); the others are answering.` };
      } else if (recentlyDown) {
        s = { ...s, state: s.state === 'ok' ? 'unchecked' : s.state, detail: `${s.detail} Every key failed at ${downAt} (${(await metaGet(env.DB, 'ai_pool_down_why').catch(() => '')) || 'no reason recorded'}); they have answered since.` };
      }
      const or = pool.filter(k => /OpenRouter/i.test(k.label) || k.source === 'env' && /OPENROUTER/.test(k.label)).length;
      if (or) s = { ...s, detail: `${s.detail} ${or} OpenRouter key${or === 1 ? '' : 's'} in the pool.` };
    }
    services.push({
      id: 'ai', name: 'AI (Google Gemini and OpenRouter)',
      powers: 'AI Autopilot writing, replies, the New business workspace wizard, the microphone, review reply drafts',
      ...s,
      where: { label: 'Below, on this tab — Main AI key' },
    });
  }

  /* ── Google Maps (Places API (New)) ── */
  {
    const inst = await installPlacesKey(env);
    const own = await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_review_sources WHERE places_key != ''").first<{ n: number }>().catch(() => null);
    const state: State = !inst ? 'off' : inst.status === 'ok' ? 'ok' : inst.status === 'error' ? 'error' : 'unchecked';
    services.push({
      id: 'google_places', name: 'Google Maps (Places API)',
      powers: 'Prospect search (Contacts → Find businesses, and the AI Sales Agent) and Google reviews',
      state,
      detail: state === 'off'
        ? 'Not set. Prospect search tells customers the Google Maps key is missing, and reviews cannot be read for anybody without their own key.'
        : state === 'ok' ? 'Google accepted it. Every customer without their own key uses it, within their budget.'
          : state === 'error' ? 'Google refused it the last time it was used — see the reason below.'
            : 'Saved, not yet proved. Press "Test connection" below.',
      checkedAt: inst && inst.status !== 'unknown' ? inst.updatedAt : null,
      lastError: inst?.lastError ?? '',
      where: { label: 'Below, on this tab' },
      usage: await placesUsage(env),
      ownKeys: own?.n ?? 0,
    });
  }

  /* ── Geoapify — the free directory for prospect search ── */
  {
    const g = await geoState(env);
    const state: State = !g.set ? 'off' : g.status === 'ok' ? 'ok' : g.status === 'error' ? 'error' : 'unchecked';
    services.push({
      id: 'geoapify', name: 'Geoapify (free business directory)',
      powers: 'Prospect search at no cost: Contacts → Find businesses and the AI Sales Agent search here first',
      state,
      detail: state === 'off'
        ? 'Not set. The free directory still works on OpenStreetMap\'s own servers, which are slower and ask commercial apps not to rely on them.'
        : state === 'ok' ? `Working. ${g.creditsToday} of today's ${g.cap} free credits used (20 businesses a credit; searches are kept a fortnight and not paid for twice).`
          : state === 'error' ? 'Geoapify refused it the last time it was used — see the reason below. Searches fall back to OpenStreetMap meanwhile.'
            : 'Saved, not yet proved. Press "Test connection" below.',
      checkedAt: g.set && g.status !== 'unknown' ? g.updatedAt : null,
      lastError: g.lastError,
      where: { label: 'Below, on this tab' },
      optional: true,
    });
  }

  /* ── Companies House — "Verified business directories" in AI Prospecting ── */
  {
    const g = await registerState(env);
    const state: State = !g.set ? 'off' : g.status === 'ok' ? 'ok' : g.status === 'error' ? 'error' : 'unchecked';
    services.push({
      id: 'companies_house', name: 'Company register (Companies House)',
      powers: 'AI Prospecting → Verified business directories: active UK companies by trade and town, with their directors',
      state,
      detail: state === 'off'
        ? 'Not set. The Verified business directories tab tells customers it is not switched on; business directories and Google Maps are unaffected.'
        : state === 'ok' ? 'Working. Searches and director lists are kept a fortnight, so a repeated search costs nothing.'
          : state === 'error' ? 'Companies House refused it the last time it was used — see the reason below.'
            : 'Saved, not yet proved. Press "Test connection" below.',
      checkedAt: g.set && g.status !== 'unknown' ? g.updatedAt : null,
      lastError: g.lastError,
      where: { label: 'Below, on this tab' },
      optional: true,
    });
  }

  /* The owner's own lead directory: its database, how many people are in it,
     and whether customers may search it (routes/leaddir.ts). */
  {
    let total = 0, shared = false;
    if (env.LEADS) {
      try {
        const r = await env.LEADS.prepare("SELECT k, v FROM ld_meta WHERE k IN ('total', 'shared')").all<{ k: string; v: string }>();
        for (const x of r.results ?? []) { if (x.k === 'total') total = Number(x.v) || 0; if (x.k === 'shared') shared = x.v === '1'; }
      } catch { /* no tables until the directory's first use makes them: empty */ }
    }
    const state: State = !env.LEADS ? 'off' : total > 0 ? 'ok' : 'unchecked';
    services.push({
      id: 'lead_directory', name: 'Lead library (your own leads)',
      powers: 'Workspace → Lead library, searched by you alone; opened, a source for the daily prospecting in customers\' business workspaces, labelled "Business contacts database"',
      state,
      detail: !env.LEADS
        ? 'No database yet — the next deploy creates it. Until then the Lead library says it is unavailable.'
        : total === 0 ? 'Ready and empty. Load a CSV or ZIP below — any size; it is read in your browser and sent in pieces.'
          : `${total.toLocaleString('en-US')} people. ${shared ? 'Open: customers\' business workspaces may draw on it (never search it).' : 'Closed: only you use it until you open it to customers\' business workspaces below.'}`,
      checkedAt: null,
      lastError: '',
      where: { label: 'Below, on this tab' },
      optional: true,
    });
  }

  /* ── People finder: who to write to at a company (the client finder's campaigns) ── */
  {
    const k = await peopleFinderState(env);
    services.push({
      id: 'people_finder', name: `People finder (${k.name})`,
      powers: 'Campaigns: the person who decides at a company, and their own work address, when the company’s website does not say',
      state: !k.set ? 'off' : k.status === 'ok' ? 'ok' : k.status === 'error' ? 'error' : 'unchecked',
      detail: !k.set ? 'Not set. Campaigns name only the people a company names on its own website, and write to the shared address otherwise.'
        : k.status === 'ok' ? `Working. This month: ${k.costs.found} address${k.costs.found === 1 ? '' : 'es'} paid for, ${k.costs.saved} used again free.`
          : k.status === 'error' ? 'It did not work the last time it was used: see the reason below. Campaigns go on with what companies publish themselves.'
            : 'Saved, not yet proved. Press "Test connection" below.',
      checkedAt: k.set && k.status !== 'unknown' ? k.updatedAt : null,
      lastError: k.lastError,
      where: { label: 'Below, on this tab' },
      optional: true,
    });
  }

  /* ── Email finder & verifier — mailbox checks in AI Prospecting ── */
  {
    const v = await verifierState(env);
    const names = v.connected.map(c => c.name).join(', ');
    const bad = v.connected.find(c => c.status === 'error');
    const state: State = !v.set ? 'off' : bad ? 'error' : v.connected.every(c => c.status === 'ok') ? 'ok' : 'unchecked';
    const newest = v.connected.map(c => c.updatedAt).filter(Boolean).sort().at(-1) ?? null;
    services.push({
      id: 'email_verifier', name: v.set ? `Email finder & verifier (${names})` : 'Email finder & verifier',
      powers: 'AI Prospecting: checking a mailbox exists before anybody sends to it, and (Hunter) finding addresses published on the web',
      state,
      detail: state === 'off'
        ? 'Not set. AI Prospecting still runs the free checks (format, domain, mail server, throwaway inboxes) and says the mailbox itself was not checked.'
        : state === 'ok' ? `Working${v.connected.length > 1 ? ` (${v.connected.length} connected, tried in turn)` : ''}. This month: ${v.month.verify} mailbox check${v.month.verify === 1 ? '' : 's'}${v.finds ? ` and ${v.month.find} web search${v.month.find === 1 ? '' : 'es'}` : ''} across every workspace.`
          : bad ? `${bad.name} was refused or out of credit the last time — see the reason below. The others, and the free checks, still run.`
            : 'Saved, not yet proved. Press "Test connection" below.',
      checkedAt: v.set && state !== 'unchecked' ? newest : null,
      lastError: bad?.lastError ?? '',
      where: { label: 'Below, on this tab' },
      optional: true,
    });
  }

  /* ── Google sign-in (OAuth client) ── */
  {
    const r = row('google_oauth');
    const set = !!(await googleCreds(env));
    services.push({
      id: 'google_oauth', name: 'Google sign-in (OAuth client)',
      powers: 'Continue with Google, Google Calendar and Meet links, Business Profile replies',
      state: set ? (r?.status === 'ok' ? 'ok' : r?.status === 'error' ? 'error' : 'unchecked') : 'off',
      detail: set ? 'The client ID and secret are stored. A real sign-in is the test.' : 'Not set: the Google buttons are hidden and Calendar cannot be connected.',
      checkedAt: r?.status === 'ok' ? r.updatedAt : null,
      lastError: r?.lastError ?? '',
      where: { label: 'Below, on this tab (also under Security & Privacy)' },
    });
  }

  /* ── The operator's payments ── */
  {
    const r = row('payments');
    const legacy = !r?.connected && !!(env.STRIPE_SECRET_KEY ?? '').trim();
    services.push({
      id: 'payments', name: 'Payments for this app',
      powers: 'Customers paying you for their plan (Plan & billing), and therefore trials converting',
      state: r?.connected ? stateOf(r) : legacy ? 'unchecked' : 'off',
      detail: r?.connected
        ? `${r.provider === 'creem' ? 'Creem' : r.provider === 'stripe' ? 'Stripe' : r.provider} is connected.`
        : legacy ? 'Only the old STRIPE_SECRET_KEY Cloudflare secret is set. Connect the processor in Billing so it can be checked.'
          : 'No processor: nobody can pay when their trial ends.',
      checkedAt: r?.status === 'ok' ? r.updatedAt : null,
      lastError: r?.lastError ?? '',
      where: { label: 'Settings → Billing', tab: 'billing' },
    });
  }

  /* ── System email ── */
  {
    const m = await systemMailStatus(env).catch(() => null);
    services.push({
      id: 'system_mail', name: 'System email',
      powers: 'Sign-in and sign-up codes, trial emails on days 1, 3 and 5, your digest, messages from Sign-ups & trials',
      state: m?.inUse ? 'ok' : m?.candidates.length ? 'error' : 'off',
      detail: m?.inUse ? `Sending from ${m.inUse.fromEmail}. ${m.why}` : (m?.why ?? 'Could not be read.'),
      checkedAt: null,
      lastError: '',
      where: { label: 'Settings → Email & SMS → System email', tab: 'email-sms' },
    });
  }

  /* ── Domains and mailboxes bought for customers ── */
  {
    const r = row('digital_setup');
    services.push({
      id: 'digital_setup', name: 'Domain registrar (Openprovider)',
      powers: 'Digital Business Setup: buying a domain and mailboxes for a customer at checkout',
      state: stateOf(r),
      detail: r?.connected ? `Connected (${r.provider}). The balance is yours to keep funded.` : 'Not connected: domain checkout refuses orders.',
      checkedAt: r?.status === 'ok' ? r.updatedAt : null,
      lastError: r?.lastError ?? '',
      where: { label: 'Settings → Email & SMS → Sending domain & deliverability → Owner only', tab: 'digital-setup' },
    });
    const managed = ['registrar', 'dns', 'mailbox'].map(k => row(k)).filter((x): x is ProviderRow => !!x?.connected);
    services.push({
      id: 'managed', name: 'Managed buying for AI Autopilot (Porkbun, Migadu)', optional: true,
      powers: 'AI Autopilot buying sending domains and mailboxes for a customer and adding them to their bill',
      state: !managedBuyingEnabled(env) || managed.length === 0 ? 'off' : managed.some(m => stateOf(m) === 'error') ? 'error' : managed.every(m => stateOf(m) === 'ok') ? 'ok' : 'unchecked',
      detail: !managedBuyingEnabled(env)
        ? 'Switched off on this deployment (MANAGED_BUYING is not "on") until managed purchases are charged for. Customers buy on their own registrar account.'
        : managed.length
        ? `Connected: ${managed.map(m => `${m.kind} (${m.provider})`).join(', ')}.`
        : 'Not connected: customers buy domains on their own registrar account, which the app says.',
      checkedAt: null,
      lastError: managed.map(m => m.lastError).filter(Boolean).join(' · '),
      where: { label: 'docs/OWNER-CHECKLIST.md, section 9' },
    });
    const saas = row('cloudflare_saas');
    services.push({
      id: 'cloudflare_saas', name: 'White-label addresses (Cloudflare for SaaS)', optional: true,
      powers: 'Resellers using their own web address for the app',
      state: stateOf(saas),
      detail: saas?.connected ? 'Connected.' : 'Not connected: resellers can use the free address only.',
      checkedAt: saas?.status === 'ok' ? saas.updatedAt : null,
      lastError: saas?.lastError ?? '',
      where: { label: 'Settings → Branding → Your own address', tab: 'branding' },
    });
  }

  /* ── Set as Cloudflare secrets: presence only ── */
  {
    const turn = !!(env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN);
    services.push({
      id: 'turn', name: 'Screen-sharing relay (Cloudflare TURN)', optional: true,
      powers: 'Live help through strict office firewalls',
      state: turn ? 'unchecked' : 'off',
      detail: turn ? 'TURN_KEY_ID and TURN_KEY_API_TOKEN are set on this Worker.' : 'Optional. Without it a few customers behind strict firewalls cannot share their screen; Google Meet is the fallback.',
      checkedAt: null, lastError: '',
      where: { label: 'Cloudflare → Workers & Pages → Settings → Variables and Secrets (OWNER-CHECKLIST section 25)' },
    });
    const fcm = !!serviceAccount(env);
    services.push({
      id: 'push-android', name: 'Android phone alerts (Firebase Cloud Messaging)', optional: true,
      powers: 'The Android apps ringing for calls, waiting chats and new tickets with the app closed',
      state: fcm ? 'unchecked' : env.FCM_SERVICE_ACCOUNT ? 'error' : 'off',
      detail: fcm ? 'FCM_SERVICE_ACCOUNT is set on this Worker.'
        : env.FCM_SERVICE_ACCOUNT ? 'FCM_SERVICE_ACCOUNT is set but is not a service-account JSON key (it needs client_email, private_key and project_id).'
          : 'Optional. Without it the Android apps alert only while they are open. docs/MOBILE-APPS.md, part 4.',
      checkedAt: null, lastError: '',
      where: { label: 'Cloudflare → Workers & Pages → Settings → Variables and Secrets' },
    });
    const apns = apnsConfigured(env);
    services.push({
      id: 'push-ios', name: 'iPhone alerts (Apple Push Notifications)', optional: true,
      powers: 'The iPhone apps ringing for calls, waiting chats and new tickets with the app closed',
      state: apns ? 'unchecked' : 'off',
      detail: apns ? `APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID are set${env.APNS_SANDBOX ? ' (sandbox — for builds run from Xcode)' : ''}.`
        : 'Optional. Without it the iPhone apps alert only while they are open. docs/MOBILE-APPS.md, part 4.',
      checkedAt: null, lastError: '',
      where: { label: 'Cloudflare → Workers & Pages → Settings → Variables and Secrets' },
    });
    const voices = Object.keys(VOICE_PROVIDERS).length;
    const vapiCfg = await loadVapi(env).catch(() => null);
    services.push({
      id: 'voice', name: 'AI voice', optional: true,
      powers: 'Voice agents answering calls',
      state: voices ? 'unchecked' : 'off',
      detail: voices ? `${voices} provider${voices === 1 ? '' : 's'} built in: Twilio on each workspace's own account (Gemini Live), and Vapi on this install's account${vapiCfg ? '' : ' (not set up — below)'}.` : 'No voice provider is built into this app yet; voice agents say so. Nothing to set.',
      checkedAt: null, lastError: '',
      where: { label: 'docs/OWNER-CHECKLIST.md, row 77' },
    });
    /* Vapi: the install pays for every minute, so it is the owner's key, and each workspace's minutes are metered. */
    services.push({
      id: 'vapi', name: 'Vapi (AI phone calls)', optional: true,
      powers: 'Voice agents on Vapi: imported Twilio numbers, free US test numbers, browser test calls',
      state: !vapiCfg ? 'off' : vapiCfg.status === 'ok' ? 'ok' : vapiCfg.status === 'error' ? 'error' : 'unchecked',
      detail: vapiCfg ? `Key saved; model ${vapiCfg.model || 'not chosen'}.` : 'Optional. Without it voice agents use Twilio and Gemini Live only.',
      checkedAt: vapiCfg?.status === 'ok' ? vapiCfg.updatedAt : null, lastError: vapiCfg?.lastError ?? '',
      where: { label: 'Settings → Platform services → Vapi' },
    });
    const strategy = await loadStrategySettings(env).catch(() => null);
    services.push({
      id: 'strategy_call', name: 'Strategy Call Booking',
      powers: 'The "Book a strategy call" buttons on the home page and the HVAC, roofing and medical billing sites',
      state: strategy?.enabled ? 'ok' : 'off',
      detail: strategy?.enabled
        ? `Taking bookings at /book/strategy-call, ${strategy.durations.join(' or ')} minutes, in ${strategy.timezone}.`
        : 'Switched off: visitors who press a booking button are told bookings are not open and offered the written enquiry form.',
      checkedAt: null, lastError: '',
      where: { label: 'below' },
    });
    const claude = await fixConfig(env).catch(() => null);
    const cState: State = !claude || !claude.url || !claude.token ? 'off' : claude.status === 'ok' ? 'ok' : claude.status === 'error' ? 'error' : 'unchecked';
    services.push({
      id: 'claude_code', name: 'Claude Code (fixing reported problems)', optional: true,
      // Follows the stored start/live choices, so the line never promises what the owner switched off.
      powers: 'Report a problem → '
        + (claude?.autoStart === false ? 'a Claude Code cloud session starts fixing it when you say yes'
          : claude?.autoLive === false ? 'bug reports are fixed by themselves and wait on the testing site for your Push it live; new features and improvements wait for your yes'
            : 'bug reports are fixed and go live by themselves; new features and improvements wait for your yes')
        + '. The customer hears how it is going at each step, by email and in the app',
      state: cState,
      detail: cState === 'off'
        ? 'Not connected. Reports still reach you (alert, push, email) and your yes is recorded, but no session starts.'
        : cState === 'ok' ? 'Connected — the last session it was asked to start, started.'
          : cState === 'error' ? 'The last attempt to start a session was refused — see the reason below.'
            : claude?.autoStart !== false
              ? 'Saved, not yet used. It is proved the first time a session starts — when a bug is reported, or when you say yes to a request.'
              : 'Saved, not yet used. It is proved the first time you say yes to a report.',
      checkedAt: claude && claude.status !== 'unknown' && cState !== 'off' ? claude.updatedAt : null,
      lastError: claude?.lastError ?? '',
      where: { label: 'Customer Support → Problem fixes', path: '/engagement?tab=fixes' },
    });
    const hosted = await hostedConfigView(env).catch(() => null);
    services.push({
      id: 'hosted_mail', name: 'Email on customers\' domains', optional: true,
      powers: 'Customers receiving and sending as you@theirdomain inside the app (Email & SMS → Your own domain)',
      state: hosted?.configured ? 'unchecked' : 'off',
      detail: hosted?.configured
        ? `Cloudflare account set; receiving into the Worker "${hosted.workerName}". ${hosted.hasSendKey ? `Sending through ${hosted.sendProvider === 'brevo' ? 'Brevo' : 'Resend'}.` : 'No sending key yet — customers can receive but not send.'}`
        : 'Not set: customers are told it is not switched on yet.',
      checkedAt: null, lastError: '',
      where: { label: 'below' },
    });
    const wrap = !!(env.CREDENTIAL_WRAP_KEY ?? '').trim();
    services.push({
      id: 'wrap', name: 'Credential wrap key',
      powers: 'Keeping every stored key above unreadable in a database export',
      state: wrap ? 'ok' : 'off',
      detail: wrap ? 'CREDENTIAL_WRAP_KEY is set on this Worker.' : 'Not set: a database export contains both the stored keys and the key that decrypts them.',
      checkedAt: null, lastError: '',
      where: { label: 'Cloudflare → Workers & Pages → Settings → Variables and Secrets (OWNER-CHECKLIST section 23)' },
    });
  }

  return { services };
}

export async function handlePlatform(req: Request, env: Env): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this needs a current session.', 401, { code: 'unauthorised' });
  if (!isOwner(user)) return fail('Only the owner of this installation can see the services it provides.', 403, { code: 'not_owner' });
  const act = String(d.action ?? 'status');
  if (act === 'status') return json({ success: true, ...(await platformStatus(env)) });
  /* The usage dashboard and its two settings (lib/usageReport.ts, lib/aiUsage.ts). */
  if (act === 'usage') return json({ success: true, ...(await usageReport(env)) });
  /* The live key monitor, polled while the dashboard is open — our own tables only. */
  if (act === 'usage_live') return json({ success: true, ...(await liveAiUsage(env)) });
  if (act === 'save_caps') return json({ success: true, caps: await saveCaps(env, d.caps) });
  if (act === 'save_limits') return json({ success: true, limits: await saveFreeLimits(env, d.limits) });
  /* Vapi (lib/voiceVapi.ts): the key goes in, never comes back; a check lists one assistant and changes nothing. */
  if (act === 'vapi_get') {
    const v = await loadVapi(env);
    return json({ success: true, vapi: v ? { hasKey: true, model: v.model, status: v.status, lastError: v.lastError, updatedAt: v.updatedAt } : null });
  }
  if (act === 'vapi_save') {
    const r = await saveVapi(env, String(d.privateKey ?? ''), String(d.model ?? ''));
    return r.ok ? json({ success: true }) : fail(r.error, 200, { field: r.field });
  }
  if (act === 'vapi_check') {
    const v = await loadVapi(env);
    if (!v) return fail('Save the Vapi key first.', 200, { field: 'vapi.privateKey' });
    const r = await vapi(env, v.privateKey, '/assistant?limit=1');
    await markVapi(env, r.ok, r.error);
    return r.ok ? json({ success: true }) : fail(r.error, 200, { field: 'vapi.privateKey' });
  }
  return fail(`"${act}" is not something this endpoint does.`);
}
