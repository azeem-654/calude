/**
 * D1, and the session rules that sit on top of it.
 *
 * Replaces _db.php, which had to maintain two storage backends — MySQL when
 * the customer had configured one, and a set of exit-guarded PHP files under
 * api/data/ when they had not, because shared hosting offers nowhere safe to
 * put a database. Neither problem exists here, so there is one store.
 */
import { PLAN_DEFS } from './allowances';

export interface Env {
  DB: D1Database;
  /**
   * The owner's lead directory (lib/leadDir.ts) — a database of its own, so
   * millions of imported rows can never fill the product's. Absent when the
   * deploy could not create it; the directory then says so.
   */
  LEADS?: D1Database;
  /**
   * The worldwide business index (lib/placesIndex.ts): open data packed into
   * files by scripts/places/build.py. Absent when the deploy could not bind
   * it, and empty until the places-index workflow has run; either way the
   * older directories answer.
   */
  PLACES?: R2Bucket;
  ASSETS: Fetcher;
  /**
   * AI Video Studio (docs/VIDEO-STUDIO.md). VIDEO is the bucket for source
   * videos and everything made from them; MEDIA the FFmpeg engine (media/),
   * a Container Worker with no public address; AI Workers AI, for
   * transcription. Each is absent when the deploy could not set it up
   * (scripts/video-bindings.mjs) and Video Studio says which.
   */
  VIDEO?: R2Bucket;
  MEDIA?: Fetcher;
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  /**
   * An engine on another host, instead of the binding: its address and the
   * secret its requests are signed with. Tests point these at a local engine.
   */
  MEDIA_ENGINE_URL?: string;
  MEDIA_ENGINE_SECRET?: string;
  /** A Workers AI stand-in for tests (POST <base>/run/<model>). Unset in production. */
  WORKERS_AI_BASE?: string;
  /** YouTube's oEmbed (a video's title before it is fetched), pointed at a mock by tests. Unset in production. */
  YOUTUBE_OEMBED_BASE?: string;
  /**
   * Wraps the install secrets in crm_meta (see installSecret). A Cloudflare
   * secret; once set, never change it.
   */
  CREDENTIAL_WRAP_KEY?: string;
  /** Optional. Set with `wrangler secret put` when a customer wants Stripe. */
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /**
   * This deployment's own address, for the scheduled run.
   *
   * A fetch handler reads its origin off the request; the cron has none, and
   * Stripe will not take a relative return address. Set in wrangler.jsonc.
   */
  APP_ORIGIN?: string;
  /**
   * "on" lets AI Autopilot buy domains and mailboxes on the operator's own
   * registrar ("Buy them for me"). Unset on live by the owner's decision of
   * 2026-11-11 (OWNER-CHECKLIST #48): managed buying is not charged for yet, so
   * on live it would spend the registrar balance for free. Staging sets it so
   * the path can still be rehearsed. Read only by `managedBuyingEnabled`.
   */
  MANAGED_BUYING?: string;
  /**
   * "on" switches on office mode and AI staff on the server (lib/office.ts):
   * hiring, the office bill and its payments, the staff's tasks and the
   * cron's renewals and summaries. Staging sets it; live leaves it unset
   * until the owner releases the `office-mode` incubator switch, so no
   * money can be taken for it on live by a request that skips the menu.
   */
  OFFICE_MODE?: string;
  /**
   * "on" switches on pay as you go and credit (lib/credit.ts): the free start,
   * buying credit, and spending it. Staging sets it; live leaves it unset until
   * the owner releases the `payg` incubator switch, so no plan can be started
   * and no money taken by a request that skips the screen.
   */
  PAYG?: string;
  /** The testing site's lock (lib/stagingGate.ts): a committed hash, or a `user:password` secret that wins over it. Live sets neither. */
  /** Web phones (lib/webPhone.ts): the journey's calls carried to web pages. Testing only; unset, they are not offered. */
  CALL_LINES?: DurableObjectNamespace;
  /** Talk live's line (lib/liveLine.ts). Unset, the talk is held by the Worker itself. */
  LIVE_LINES?: DurableObjectNamespace;
  STAGING_GATE_HASH?: string;
  STAGING_GATE?: string;
  /**
   * The operator's AI key, when they would rather keep it in Cloudflare's
   * secret store than in the database. Last of the three places `loadAiKey`
   * looks; a workspace's own key always wins.
   */
  AI_API_KEY?: string;
  /** An OpenRouter key, tried after the Google keys (lib/openrouter.ts). */
  OPENROUTER_API_KEY?: string;
  /**
   * Testing only: the live Worker's AI key vault, over a service binding to
   * its `AiVault` RPC entrypoint (lib/liveVault.ts). Unset on live.
   */
  LIVE_VAULT?: { aiKeys(): Promise<{ key: string; label: string }[]> };
  /** Tests only: an OpenRouter stand-in. */
  OPENROUTER_BASE?: string;
  /** Tests only: an OpenAI stand-in (lib/openai.ts). */
  OPENAI_BASE?: string;
  /** Tests only: a stand-in for the Claude Code scheduled-task API (lib/problemFix.ts). */
  ROUTINE_API_BASE?: string;
  /**
   * Read-only Cloudflare API token (Account Analytics: Read) and the account id,
   * for the owner's usage dashboard (lib/cloudUsage.ts). Optional: without them
   * the dashboard says how to add them rather than showing numbers.
   */
  CF_ANALYTICS_TOKEN?: string;
  /** Email on customers' domains (lib/hostedMail.ts): a Cloudflare token kept only as a Worker secret, and the Worker that receives. */
  HOSTED_MAIL_CF_TOKEN?: string;
  HOSTED_MAIL_WORKER?: string;
  /** Tests only: stand-ins for Cloudflare, Resend and Brevo in lib/hostedMail.ts. */
  HOSTED_CF_BASE?: string;
  /** Tests only, and only beside a stand-in on this machine: what time the sending network believes it is. */
  SEND_NOW?: string;
  HOSTED_RESEND_BASE?: string;
  HOSTED_BREVO_BASE?: string;
  CF_ACCOUNT_ID?: string;
  /**
   * Whether a stranger may make themselves an account on this deployment.
   *
   * `'off'` closes every self-serve route — the public form, Google, the
   * emailed code. Set on the staging environment in wrangler.jsonc, where
   * there is exactly one person and an open form on a public address is a
   * table anybody can fill.
   *
   * Explicit rather than inferred from `APP_ORIGIN`. A control that decides
   * who may create an account should not be a side effect of a string
   * somebody could change for an unrelated reason — and unset, this is open,
   * which is right for the live app and wrong to arrive at by accident.
   */
  SELF_SERVE_SIGNUP?: string;
  /**
   * Cloudflare Realtime TURN key, for live help (lib/liveHelp.ts). Optional:
   * without it screen sharing connects directly, which most networks allow
   * and a strict corporate firewall does not. Both are Cloudflare secrets.
   */
  /**
   * AppSumo Licensing v2 (routes/appsumoLicense.ts), Cloudflare secrets from
   * the Partner Portal: the API key signs the webhooks and reads the Licensing
   * API; the OAuth pair exists once both URLs validate. Unset, AppSumo's
   * Activate button is not connected and the owner's /appsumo says so. The two
   * bases point a test at a mock.
   */
  APPSUMO_API_KEY?: string;
  APPSUMO_CLIENT_ID?: string;
  APPSUMO_CLIENT_SECRET?: string;
  APPSUMO_OAUTH_BASE?: string;
  APPSUMO_API_BASE?: string;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  /**
   * Push notifications to the phone apps (lib/push.ts): a Google service
   * account's whole JSON key, with the Firebase Cloud Messaging role. A
   * Cloudflare secret; unset, nothing is pushed and Platform services says so.
   * FCM_BASE / FCM_TOKEN_URL point a test at a mock.
   */
  FCM_SERVICE_ACCOUNT?: string;
  FCM_BASE?: string;
  FCM_TOKEN_URL?: string;
  /** iPhone alerts straight to Apple (lib/push.ts): the .p8 key's text, its id and the team id. */
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  /** Set to send to Apple's sandbox (a build run from Xcode); unset for TestFlight and the App Store. */
  APNS_SANDBOX?: string;
  APNS_BASE?: string;
  /**
   * Google endpoints for Reputation (lib/reputation.ts). Unset in production;
   * test/reputation.e2e.mjs points them at a local mock so the requests this
   * sends can be checked, not just a mock of this module's own answers.
   */
  GOOGLE_PLACES_BASE?: string;
  /** Where Vapi is reached (lib/voiceVapi.ts). Unset = https://api.vapi.ai; tests point it at a stand-in. */
  VAPI_BASE?: string;
  /** Where Twilio and Stripe are reached. Unset = the real ones; test/callJourney.e2e.mjs points them at stand-ins. */
  TWILIO_BASE?: string;
  STRIPE_BASE?: string;
  /** SerpApi's address (lib/serpReviews.ts) — a test points it at a mock. */
  SERPAPI_BASE?: string;
  /** How many SerpApi searches the install may spend a calendar month (its free plan is 250). */
  SERPAPI_MONTHLY?: string;
  GOOGLE_GBP_ACCOUNTS_BASE?: string;
  GOOGLE_GBP_INFO_BASE?: string;
  GOOGLE_GBP_V4_BASE?: string;
  GOOGLE_TOKEN_URL?: string;
  /** Where Geoapify is asked instead, in tests only (lib/geoapify.ts). */
  GEOAPIFY_BASE?: string;
  /** Where Companies House is asked instead, in tests only (lib/companiesHouse.ts). */
  COMPANIES_HOUSE_BASE?: string;
  /** Where the email verifier (Hunter, ZeroBounce, MillionVerifier) is asked instead, in tests only (lib/emailVerify.ts). */
  EMAIL_VERIFIER_BASE?: string;
  /** Where the supplier of business people (Icypeas) is asked instead, in tests only (lib/people.ts). */
  PEOPLE_FINDER_BASE?: string;
  /** Where Mozilla's ISPDB is asked for mail settings instead, in tests only (lib/mailLookup.ts). */
  AUTOCONFIG_BASE?: string;
  /** Where DNS-over-HTTPS is asked for MX records instead, in tests only (lib/emailVerify.ts). */
  DOH_BASE?: string;
  /** Where Gemini is asked instead, in tests only (lib/ai.ts). */
  GEMINI_BASE?: string;
  /** Workers AI's text model for the last resort (lib/ai.ts askWorkersAi). Unset: WORKERS_AI_TEXT. */
  WORKERS_AI_TEXT_MODEL?: string;
  /** Tests only: where a `*.test` website is fetched from (lib/readSite.ts `wireUrl`). */
  SITE_TEST_ORIGIN?: string;
  /** Where Google's short links (maps.app.goo.gl, g.page…) are asked instead, in tests (lib/mapsLink.ts). */
  GOOGLE_LINK_BASE?: string;
}

/**
 * Whether this deployment lets people sign themselves up.
 *
 * Open unless it is explicitly closed: the live app sets nothing, so a
 * misspelling here fails towards a working product rather than towards a
 * product nobody can join.
 */
export const signupsClosed = (env: Env): boolean =>
  String(env.SELF_SERVE_SIGNUP ?? '').trim().toLowerCase() === 'off';

export interface SessionUser {
  email: string;
  name: string;
  role: 'agency' | 'client';
  accountId: string | null;
}

export const nowIso = () => new Date().toISOString();

/* ── The generic per-account key/value store ─────────────────────────────── */

export async function dataGet(db: D1Database, accountId: string, key: string): Promise<string | null> {
  const row = await db.prepare('SELECT v FROM crm_data WHERE account_id = ? AND k = ?')
    .bind(accountId, key).first<{ v: string }>();
  return row?.v ?? null;
}

export async function dataPut(db: D1Database, accountId: string, key: string, value: string): Promise<void> {
  await db.prepare(
    `INSERT INTO crm_data (account_id, k, v, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(account_id, k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`,
  ).bind(accountId, key, value, nowIso()).run();
}

/**
 * Change one stored document without losing anybody else's change to it.
 *
 * The browser owns most of these documents and saves them whole; a plain
 * read-modify-write from the server, landing between the browser's read and
 * its save, would silently drop one side. This writes only if the document is
 * still the one that was read (its `updated_at`), and otherwise reads it again
 * and re-applies the change — up to three times, then reports that it could
 * not, so the caller tries on its next pass rather than forcing it.
 */
export async function dataUpdate(
  db: D1Database, accountId: string, key: string, change: (current: string | null) => string | null,
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await db.prepare('SELECT v, updated_at AS at FROM crm_data WHERE account_id = ? AND k = ?')
      .bind(accountId, key).first<{ v: string | null; at: string }>();
    const next = change(row?.v ?? null);
    if (next === null) return true;
    const at = nowIso();
    const r = row
      ? await db.prepare('UPDATE crm_data SET v = ?, updated_at = ? WHERE account_id = ? AND k = ? AND updated_at = ?')
        .bind(next, at, accountId, key, row.at).run()
      : await db.prepare('INSERT OR IGNORE INTO crm_data (account_id, k, v, updated_at) VALUES (?, ?, ?, ?)')
        .bind(accountId, key, next, at).run();
    if (r.meta?.changes) return true;
  }
  return false;
}

export async function dataList(db: D1Database, accountId: string): Promise<Record<string, string>> {
  const { results } = await db.prepare('SELECT k, v FROM crm_data WHERE account_id = ?')
    .bind(accountId).all<{ k: string; v: string }>();
  const out: Record<string, string> = {};
  for (const r of results ?? []) out[r.k] = r.v;
  return out;
}

/** Every key's last-write stamp, for the browser's "what I last saw" (DATA-1). */
export async function dataStamps(db: D1Database, accountId: string): Promise<Record<string, string>> {
  const { results } = await db.prepare('SELECT k, updated_at AS at FROM crm_data WHERE account_id = ?')
    .bind(accountId).all<{ k: string; at: string }>();
  const out: Record<string, string> = {};
  for (const r of results ?? []) out[r.k] = r.at;
  return out;
}

/**
 * Write only if the stored document is still the one the writer last saw
 * (DATA-1). `expected` is its `updated_at`, or '' for "it did not exist".
 *
 * Two tabs each saving a whole contact list used to mean the second save
 * silently replaced the first: both were "successful", one tab's new contact
 * was gone. Now the second is told, with the current value, and merges.
 */
export async function dataPutIf(
  db: D1Database, accountId: string, key: string, value: string, expected: string,
): Promise<{ ok: true; updatedAt: string } | { ok: false; value: string | null; updatedAt: string }> {
  const at = nowIso();
  const r = expected
    ? await db.prepare('UPDATE crm_data SET v = ?, updated_at = ? WHERE account_id = ? AND k = ? AND updated_at = ?')
      .bind(value, at, accountId, key, expected).run()
    : await db.prepare('INSERT OR IGNORE INTO crm_data (account_id, k, v, updated_at) VALUES (?, ?, ?, ?)')
      .bind(accountId, key, value, at).run();
  if (r.meta?.changes) return { ok: true, updatedAt: at };
  const row = await db.prepare('SELECT v, updated_at AS at FROM crm_data WHERE account_id = ? AND k = ?')
    .bind(accountId, key).first<{ v: string; at: string }>();
  /* Expected a row that is now gone: it was deleted elsewhere. Writing it back
     is the browser's call, with '' as the new expectation. */
  return { ok: false, value: row?.v ?? null, updatedAt: row?.at ?? '' };
}

export async function dataDelete(db: D1Database, accountId: string, key: string): Promise<void> {
  await db.prepare('DELETE FROM crm_data WHERE account_id = ? AND k = ?').bind(accountId, key).run();
}

/* ── Singletons that used to be their own guarded files ──────────────────── */

export async function metaGet(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare('SELECT v FROM crm_meta WHERE k = ?').bind(key).first<{ v: string }>();
  return row?.v ?? null;
}

export async function metaPut(db: D1Database, key: string, value: string): Promise<void> {
  await db.prepare(
    `INSERT INTO crm_meta (k, v, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`,
  ).bind(key, value, nowIso()).run();
}

/**
 * A secret this install generates once and keeps — the unsubscribe signing key.
 *
 * Generated lazily rather than required as configuration: an opt-out link that
 * cannot be signed is an opt-out that does not work, and making the customer
 * set an environment variable before their unsubscribe links function is a
 * trap. `INSERT OR IGNORE` makes the race between two simultaneous first
 * requests harmless — whichever lands first wins and both read the same value.
 */
/*
 * ── Wrapping: the install secrets, encrypted by a key the database never sees ──
 *
 * These secrets used to sit in `crm_meta` as they are — including
 * `mailbox_key`, which encrypts every stored mailbox password, API key and
 * payment key. So one export of the database was both the locked box and its
 * key.
 *
 * With `CREDENTIAL_WRAP_KEY` set as a Cloudflare secret (never in the
 * database, never in the repository), each value is stored as
 * `wrapped:v1.…` — AES-GCM under that key — and unwrapped here in memory.
 * The first time a Worker with the key meets an unwrapped value it wraps it
 * in place; nothing else changes, because the secret itself is the same and
 * everything encrypted with it still decrypts.
 *
 * Refusing, never regenerating: a wrapped value that cannot be opened (the
 * key was changed or removed) throws. Generating a fresh secret instead would
 * silently orphan every credential in the database, which is the one outcome
 * worse than an error. The key must therefore never be changed once set —
 * OWNER-CHECKLIST says so beside the instruction to set it.
 */
let wrapKeyHex: string | null = null;
const unwrapped = new Map<string, string>();

/** Called at the top of every request and tick with that invocation's env. */
export async function useWrapKey(env: Env): Promise<void> {
  const raw = String(env.CREDENTIAL_WRAP_KEY ?? '').trim();
  if (!raw) { wrapKeyHex = null; return; }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  wrapKeyHex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function wrapKey(): Promise<CryptoKey> {
  const bytes = new Uint8Array((wrapKeyHex ?? '').match(/../g)!.map(h => parseInt(h, 16)));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function wrap(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKey(), new TextEncoder().encode(plain)));
  return `wrapped:v1.${b64(iv)}.${b64(ct)}`;
}

async function unwrap(stored: string, key: string): Promise<string> {
  if (!wrapKeyHex) throw new Error(`Install secret "${key}" is wrapped but CREDENTIAL_WRAP_KEY is not set on this Worker.`);
  const [, iv, ct] = stored.slice('wrapped:'.length).split('.');
  try {
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource }, await wrapKey(), unb64(ct) as BufferSource);
    return new TextDecoder().decode(out);
  } catch {
    throw new Error(`Install secret "${key}" could not be unwrapped — CREDENTIAL_WRAP_KEY is not the key it was wrapped with.`);
  }
}

export async function installSecret(db: D1Database, key: string): Promise<string> {
  const cacheKey = `${wrapKeyHex ?? '-'}:${key}`;
  const cached = unwrapped.get(cacheKey);
  if (cached) return cached;

  const existing = await metaGet(db, key);
  if (existing) {
    if (existing.startsWith('wrapped:')) {
      const plain = await unwrap(existing, key);
      unwrapped.set(cacheKey, plain);
      return plain;
    }
    if (wrapKeyHex) {
      /* Wrapped in place, only if nobody changed it in between. */
      await db.prepare('UPDATE crm_meta SET v = ?, updated_at = ? WHERE k = ? AND v = ?')
        .bind(await wrap(existing), nowIso(), key, existing).run();
    }
    unwrapped.set(cacheKey, existing);
    return existing;
  }

  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  await db.prepare('INSERT OR IGNORE INTO crm_meta (k, v, updated_at) VALUES (?, ?, ?)')
    .bind(key, wrapKeyHex ? await wrap(secret) : secret, nowIso()).run();
  /* Whichever of two simultaneous first requests won. */
  const now = await metaGet(db, key);
  const plain = !now ? secret : now.startsWith('wrapped:') ? await unwrap(now, key) : now;
  unwrapped.set(cacheKey, plain);
  return plain;
}

/* ── Users and sessions ──────────────────────────────────────────────────── */

export async function hasAnyUser(db: D1Database): Promise<boolean> {
  const row = await db.prepare('SELECT 1 AS n FROM crm_users LIMIT 1').first<{ n: number }>();
  return !!row;
}

/**
 * Is there already an install owner?
 *
 * The owner is the one account with no `account_id` — the row `bootstrap`
 * writes on first run. It is the only genuinely privileged account on the
 * install: `resellLimitFor` gives it an unlimited sub-account allowance, where
 * every other agency is held to its plan.
 *
 * Distinct from `hasAnyUser`, deliberately. `bootstrap` guards on "are there
 * any users at all", which is right for first-run detection and wrong as a
 * defence: a second owner can be made while plenty of users exist. This asks
 * the question that actually matters, so there can be exactly one, ever.
 */
export async function hasInstallOwner(db: D1Database): Promise<boolean> {
  const row = await db.prepare(
    "SELECT 1 AS n FROM crm_users WHERE account_id IS NULL AND role = 'agency' LIMIT 1",
  ).first<{ n: number }>();
  return !!row;
}

/**
 * What a session is stored under: a hash of the token, never the token.
 *
 * Sessions were keyed by the token itself, so anybody able to read the
 * database — a leaked export, a backup, a support query — could sign in as
 * every user in it. Now the browser holds the token and the database holds
 * `h:` + its SHA-256, which is useless to present. Sessions issued before this
 * change are still stored raw and are still accepted until they expire (at
 * most 30 days), so nobody is signed out by the upgrade; after that the raw
 * form can be dropped from `sessionKeys`.
 */
export async function sessionKey(raw: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return `h:${[...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Both forms a session could be stored under — for lookups and deletes. */
export async function sessionKeys(raw: string): Promise<[string, string]> {
  return [await sessionKey(raw), raw];
}

/** How long an unused session lives (sliding — see userFromToken). */
export const SESSION_TTL = 30 * 86_400;

export async function userFromToken(db: D1Database, token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const [hashed, raw] = await sessionKeys(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare(
    `SELECT u.email, u.name, u.role, u.account_id AS accountId, s.token AS sk, s.last_seen_at AS seen, s.expires_at AS exp
       FROM crm_sessions s JOIN crm_users u ON u.email = s.email
      WHERE s.token IN (?, ?) AND s.expires_at > ?`,
  ).bind(hashed, raw, now).first<SessionUser & { sk: string; seen: string | null; exp: number }>();
  if (!row) return null;
  /*
   * A session lasts while it is used.
   *
   * It used to end a fixed 30 days after signing in, however busy somebody
   * was — so the most active customers were the ones signed out mid-task. Now
   * it runs 30 days from the last use: once a day at most, a session used with
   * fewer than 29 days left is pushed back out to 30. Thirty days untouched
   * still ends it, which is what an idle limit is for.
   */
  if (row.exp - now < SESSION_TTL - 86_400) {
    try { await db.prepare('UPDATE crm_sessions SET expires_at = ? WHERE token = ?').bind(now + SESSION_TTL, row.sk).run(); }
    catch { /* the session still works until its old expiry */ }
  }
  /* "Last active", for the list of signed-in devices. Written at most every
     ten minutes: every API call reads the session, and turning each of those
     into a write would be most of this database's writes. */
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  if (!row.seen || row.seen < stale) {
    try { await db.prepare('UPDATE crm_sessions SET last_seen_at = ? WHERE token = ?').bind(nowIso(), row.sk).run(); }
    catch { /* a database older than 0049 — the session still works */ }
  }
  return { email: row.email, name: row.name, role: row.role, accountId: row.accountId };
}

/**
 * May this session touch this workspace?
 *
 * This used to be one line — `if (user.role === 'agency') return true` — and it
 * was correct for exactly as long as "agency" meant the single person who set
 * the install up. Public sign-up ends that: everyone who registers is an agency
 * running their own client sub-accounts, so under the old rule the first
 * stranger through the door could read every other customer's workspace by
 * naming its id.
 *
 * An agency now reaches a workspace it owns, and claims an unowned one the
 * first time it touches it. First-touch claiming is what lets an install that
 * predates `crm_workspaces` keep working — its rows were backfilled to the
 * original owner by the migration, and anything created after that is claimed
 * by whoever creates it — without a flag day where existing customers are
 * locked out of their own data.
 *
 * Reserved ids are already namespaced per agency by `storageWorkspace`, so by
 * the time one arrives here it carries its owner in the id and needs no lookup.
 */
export interface AccessResult {
  ok: boolean;
  /** Why not, when not. `plan_limit` is a different problem from `not_yours`. */
  code?: 'not_yours' | 'plan_limit';
  message?: string;
  /** The install owner, inside a customer's workspace on that customer's
      permission (crm_support_access) — not their own. */
  support?: boolean;
}

/**
 * Has this customer given the install owner access to their workspaces, and
 * is it still running?
 *
 * The only way the owner reaches a workspace that is not theirs. It is asked
 * here, at the one gate every route goes through, rather than in a route of
 * its own, so "the owner can help" and "the owner can read anything" can never
 * drift apart: no permission row, no access, whatever the route. Expiry is
 * read from the clock, not from the cron that later marks the row expired —
 * a cron running late must not stretch somebody's permission.
 */
export async function supportGrantActive(db: D1Database, customerEmail: string): Promise<boolean> {
  try {
    const row = await db.prepare(
      "SELECT 1 AS x FROM crm_support_access WHERE customer_email = ? AND mode = 'assist' AND status = 'active' AND expires_at > ? LIMIT 1",
    ).bind(customerEmail, nowIso()).first();
    return !!row;
  } catch { return false; /* before migration 0107: nobody has given permission */ }
}

/**
 * `allowReserved`: the route stores under `storageWorkspace()`, so the
 * reserved `__agency__` name becomes the caller's own bucket. Every other
 * route is refused it — they queried the raw id, so `__agency__` was one
 * bucket shared by every agency: A read B's projects there, and planted rows
 * the cron then ran.
 */
export interface AccessOptions { allowReserved?: boolean }

export async function workspaceAccess(
  db: D1Database,
  user: SessionUser | null,
  accountId: string,
  opts: AccessOptions = {},
): Promise<AccessResult> {
  if (!user) return { ok: false, code: 'not_yours', message: 'Sign in again.' };
  if (user.role !== 'agency') {
    return user.accountId === accountId
      ? { ok: true }
      : { ok: false, code: 'not_yours', message: 'That workspace is not yours.' };
  }

  if (accountId.startsWith(RESERVED_PREFIX)) {
    /* The caller may name the reserved bucket and nothing else; storageWorkspace
       then binds that name to them, so what they get is their own. An id that
       arrives already suffixed is someone naming another agency's bucket
       directly, which is the one thing this has to refuse. */
    if (accountId !== RESERVED_AGENCY) return { ok: false, code: 'not_yours', message: 'That workspace is not yours.' };
    return opts.allowReserved
      ? { ok: true }
      : { ok: false, code: 'not_yours', message: 'Open one of your workspaces first — this needs a workspace of your own.' };
  }

  const row = await db.prepare('SELECT owner_email FROM crm_workspaces WHERE account_id = ?')
    .bind(accountId).first<{ owner_email: string }>();
  if (row) {
    if (row.owner_email === user.email) return { ok: true };
    if (user.accountId == null && user.role === 'agency' && await supportGrantActive(db, row.owner_email)) {
      return { ok: true, support: true };
    }
    return { ok: false, code: 'not_yours', message: 'That workspace is not yours.' };
  }

  /*
   * Unowned, so this is a new workspace coming into existence — and the only
   * moment the server ever sees one being created.
   *
   * The browser has always checked the resale allowance before opening a
   * sub-account, and a check in the browser is a courtesy: the storage it reads
   * is the customer's own, and the id it would then use is just a string in a
   * request. So the boundary is enforced here, once, at the point of claiming.
   */
  /*
   * Unowned is not the same as empty. Workspaces from before ownership was
   * recorded, or written to by a browser before anybody claimed them, can hold
   * records with no owner row — and the first account to name one would have
   * claimed it, records and all. A workspace that already holds anything is
   * claimed only by the install owner (whose own old workspaces are the ones
   * this happens to); anybody else is refused, the same as for a foreign one.
   */
  const held = await db.prepare(
    `SELECT 1 AS x FROM crm_data WHERE account_id = ?1
     UNION ALL SELECT 1 FROM crm_projects WHERE account_id = ?1
     UNION ALL SELECT 1 FROM crm_portfolios WHERE account_id = ?1 LIMIT 1`,
  ).bind(accountId).first<{ x: number }>().catch(() => null);
  /* …or by the account it was issued to at sign-up (`crm_users.account_id`),
     for customers whose workspace predates ownership being recorded. */
  if (held && !(user.accountId == null && user.role === 'agency') && user.accountId !== accountId) {
    return { ok: false, code: 'not_yours', message: 'That workspace is not yours.' };
  }

  const limit = await resellLimitFor(db, user.email);
  if (limit >= 0) {
    const used = await workspacesOwned(db, user);
    if (used >= limit) {
      return {
        ok: false,
        code: 'plan_limit',
        message: limit === 0
          ? 'Your plan does not include sub-accounts. Upgrade to open one.'
          : `Your plan covers ${limit} sub-account${limit === 1 ? '' : 's'} and ${used} ${used === 1 ? 'is' : 'are'} already open. Upgrade, or close one first.`,
      };
    }
  }

  /* `INSERT OR IGNORE` rather than a plain insert because two requests from the
     same agency can race here, and losing that race is not a reason to refuse
     the second one. */
  await db.prepare('INSERT OR IGNORE INTO crm_workspaces (account_id, owner_email, created_at) VALUES (?, ?, ?)')
    .bind(accountId, user.email, nowIso()).run();
  const now = await db.prepare('SELECT owner_email FROM crm_workspaces WHERE account_id = ?')
    .bind(accountId).first<{ owner_email: string }>();
  return now?.owner_email === user.email
    ? { ok: true }
    : { ok: false, code: 'not_yours', message: 'That workspace is not yours.' };
}

/** The old shape, kept because most callers only need yes or no. */
export async function canAccess(
  db: D1Database,
  user: SessionUser | null,
  accountId: string,
  opts: AccessOptions = {},
): Promise<boolean> {
  return (await workspaceAccess(db, user, accountId, opts)).ok;
}

/**
 * How many workspaces this agency runs beyond its own.
 *
 * Their own is not a sub-account and must not count against the allowance —
 * somebody on the two-account plan would otherwise be able to open one.
 */
export async function workspacesOwned(db: D1Database, user: SessionUser): Promise<number> {
  const row = await db.prepare(
    'SELECT COUNT(*) AS n FROM crm_workspaces WHERE owner_email = ? AND account_id != ?',
  ).bind(user.email, user.accountId ?? '').first<{ n: number }>();
  return row?.n ?? 0;
}

/** Sub-accounts each plan allows, from the one plan table (lib/allowances.ts). -1 is unlimited. */
export const PLAN_RESELL: Record<string, number> = Object.fromEntries(PLAN_DEFS.map(p => [p.id, p.limits.sub_accounts]));

/**
 * The allowance, and what it means when there is no row.
 *
 * The install's original owner is unlimited: they are the person running this,
 * not a customer of it, and locking them out of their own product on a limit
 * nobody sold them would be absurd. Everybody who signed up afterwards gets the
 * entry plan until Stripe or the operator says otherwise — the safe direction
 * for a default to be wrong in, because it refuses rather than gives away.
 */
export async function resellLimitFor(db: D1Database, email: string): Promise<number> {
  const row = await db.prepare('SELECT resell_limit FROM crm_plans WHERE owner_email = ?')
    .bind(email).first<{ resell_limit: number }>();
  if (row) return row.resell_limit;

  const first = await db.prepare(
    "SELECT email FROM crm_users WHERE role = 'agency' ORDER BY created_at LIMIT 1",
  ).first<{ email: string }>();
  if (first?.email === email) return -1;

  return PLAN_RESELL.starter;
}

/** The plan id, for display. Mirrors resellLimitFor's defaults exactly. */
export async function planFor(db: D1Database, email: string): Promise<{ planId: string; limit: number; source: string }> {
  const row = await db.prepare('SELECT plan_id, resell_limit, source FROM crm_plans WHERE owner_email = ?')
    .bind(email).first<{ plan_id: string; resell_limit: number; source: string }>();
  if (row) return { planId: row.plan_id, limit: row.resell_limit, source: row.source };

  const first = await db.prepare(
    "SELECT email FROM crm_users WHERE role = 'agency' ORDER BY created_at LIMIT 1",
  ).first<{ email: string }>();
  if (first?.email === email) return { planId: 'agency', limit: -1, source: 'default' };

  return { planId: 'starter', limit: PLAN_RESELL.starter, source: 'default' };
}

const RESERVED_PREFIX = '__';
export const RESERVED_AGENCY = '__agency__';

/**
 * The id a workspace's rows are actually stored under.
 *
 * `__agency__` is the bucket the app keeps things that belong to an agency
 * rather than to one of its clients — billing statuses, the suppression list.
 * One install, one agency, one bucket. With sign-up open it has to be one
 * bucket *each*, or every new tenant reads the last one's billing, so a
 * reserved id is suffixed with the agency that owns it. The client still sends
 * the plain name and never has to know.
 */
export function storageWorkspace(user: SessionUser, accountId: string): string {
  if (!accountId.startsWith(RESERVED_PREFIX)) return accountId;
  const owner = user.role === 'agency' ? user.email : (user.accountId ?? user.email);
  return `${accountId}:${owner}`;
}

/**
 * The agency bucket for a workspace, for callers with no session of their own.
 *
 * A Stripe webhook arrives from Stripe, not from a browser, so there is no user
 * to namespace against — but the workspace it names has an owner, and that is
 * the same answer.
 */
export async function agencyBucketFor(db: D1Database, accountId: string): Promise<string> {
  const row = await db.prepare('SELECT owner_email FROM crm_workspaces WHERE account_id = ?')
    .bind(accountId).first<{ owner_email: string }>();
  return row ? `${RESERVED_AGENCY}:${row.owner_email}` : RESERVED_AGENCY;
}

/**
 * The gate for anything that opens an outbound socket to a host the caller
 * names — sending mail, testing a connection, fetching an inbox, probing
 * routes.
 *
 * Unauthenticated, those are a scanner for whatever this network can reach, a
 * way to test stolen mail credentials from Cloudflare's IPs, and an open relay
 * that sends mail with the customer's domain on it.
 *
 * A install with no accounts yet has nothing to protect and nobody to
 * authenticate against, so the setup wizard still works; the moment an owner
 * exists a valid session is required.
 */
export async function requireSessionForSocket(
  db: D1Database,
  token: string | undefined,
): Promise<{ user: SessionUser | null } | { denied: Response }> {
  if (!(await hasAnyUser(db))) return { user: null };
  const user = await userFromToken(db, token);
  if (!user) {
    return {
      denied: new Response(
        JSON.stringify({
          success: false,
          error: 'Sign in again — this action needs a current session.',
          message: 'Sign in again — this action needs a current session.',
          code: 'unauthorised',
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    };
  }
  return { user };
}

/** Drop expired rows. Cheap, and keeps the table from becoming a login log. */
export async function sweepSessions(db: D1Database): Promise<void> {
  await db.prepare('DELETE FROM crm_sessions WHERE expires_at <= ?')
    .bind(Math.floor(Date.now() / 1000)).run();
  /* The sign-up brake only ever asks about the last hour, so rows older than
     that are dead weight. Swept here rather than on its own schedule because
     this already runs on every sign-in and every registration. */
  await db.prepare('DELETE FROM crm_signup_attempts WHERE created_at <= ?')
    .bind(Math.floor(Date.now() / 1000) - 7200).run();
}

/**
 * The workspace a socket route acts for, checked.
 *
 * `requireSessionForSocket` proves a session exists and nothing more. Routes
 * that then took `accountId` from the body and loaded that workspace's stored
 * mailbox would read another customer's inbox, or send as them, for anyone
 * signed in who named the id — and workspace ids are not secrets. This is the
 * second half of that gate. `null` means go ahead.
 *
 * A null user is the first-run case `requireSessionForSocket` already allows:
 * no accounts exist yet, so there is no other tenant to reach.
 */
export async function denyForeignWorkspace(
  db: D1Database,
  user: SessionUser | null,
  accountId: string | undefined | null,
  opts: AccessOptions = {},
): Promise<Response | null> {
  const id = String(accountId ?? '').trim();
  if (!id || !user) return null;
  const access = await workspaceAccess(db, user, id, opts);
  if (access.ok) return null;
  return new Response(JSON.stringify({ success: false, error: access.message ?? 'That workspace is not yours.' }), {
    status: 403,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });
}

/**
 * Is this id taken by another workspace?
 *
 * Every save here is `INSERT … ON CONFLICT(id) DO UPDATE`, and the ids are the
 * whole primary key. Without a check, naming another tenant's product or
 * project id updated *their* row. The upserts now carry
 * `WHERE <table>.account_id = excluded.account_id`, so nothing is written; this
 * lets the route say so rather than report a save that did not happen.
 *
 * The table name is always a literal from the caller, never from a request.
 */
export async function foreignId(env: Env, table: string, id: string, accountId: string): Promise<boolean> {
  if (!/^crm_[a-z_]+$/.test(table)) throw new Error('foreignId: bad table');
  const row = await env.DB.prepare(`SELECT account_id FROM ${table} WHERE id = ?`).bind(id).first<{ account_id: string }>();
  return !!row && row.account_id !== accountId;
}
