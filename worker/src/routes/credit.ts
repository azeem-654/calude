/**
 * /api/credit.php — pay as you go, and credit (lib/credit.ts has the rules).
 *
 *   status         session + workspaceAccess. The plan, the wallet, what the
 *                  free start still needs, the packs, the last 30 days.
 *   start          the subscriber. Moves them to pay as you go, from a trial or
 *                  no plan. Never over a plan paid for, given or redeemed.
 *   free           the subscriber. The $30, once per person or business.
 *   buy            the subscriber. A checkout for one pack, on the operator's
 *                  processor; the credit arrives with its signed webhook.
 *   budget         the subscriber. What a day may spend.
 *   gift           install owner. Credit given by hand.
 *   overview       install owner. Who is on it, and what the free starts cost.
 *   test_customer  install owner, testing site only. A customer to try it as.
 *
 * Refused as a whole unless `env.PAYG` is "on": live leaves it unset until the
 * owner releases the `payg` incubator switch.
 *
 * ── Why no card is checked ──
 *
 * The model (Explee) checks a card before the free $30. The operator's
 * processor is Creem, a merchant of record: it sells a product or nothing, so
 * a card can only be "checked" by charging it. What stands in its place is a
 * mailbox that has really signed in, which every customer needs anyway: one
 * claim per sign-in address, per mailbox and per company domain, the free
 * start's own pace and end (FREE_START), and a ceiling for the whole install.
 */
import { body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env, type SessionUser } from '../lib/db';
import { CREDIT, FREE_START, PLAN_CURRENCY, creditMoney } from '../lib/allowances';
import { standingOf } from '../lib/allowanceStore';
import {
  claimedAlready, creditOn, freeStartsToday, gift, grantFreeStart, identitiesOf, setBudget, walletOf, ensureWallet,
} from '../lib/credit';
import { addressFacts, isFreeMail } from '../lib/emailVerify';
import { rateLimit } from '../lib/rateLimit';
import { hashPassword } from '../lib/crypto';
import { providerFor } from '../lib/payments';
import { origin as auditOrigin, recordAuthEvent } from '../lib/audit';
import type { PaymentEvent } from '../lib/payments';

/** What a credit checkout's reference starts with, for the billing webhook. */
export const CREDIT_REFERENCE = 'credit-order-';

const isInstallOwner = (u: SessionUser) => u.accountId === null && u.role === 'agency';
/** The same test as the testing site's password lock. */
const isTestingSite = (env: Env) => !!(env.STAGING_GATE_HASH || env.STAGING_GATE);

interface Req {
  token?: string; action?: string; accountId?: string;
  /** buy: a pack's price in US cents, one of CREDIT.packs. */
  pack?: number;
  /** budget and gift, in whole dollars. */
  dollars?: number;
  email?: string;
}

async function planRow(env: Env, email: string) {
  return env.DB.prepare('SELECT plan_id AS planId, source FROM crm_plans WHERE owner_email = ?').bind(email).first<{ planId: string; source: string }>();
}

/** Pay as you go for somebody with no plan of their own. False when they have one. */
async function putOnPayg(env: Env, email: string): Promise<boolean> {
  const r = await env.DB.prepare(
    `INSERT INTO crm_plans (owner_email, plan_id, resell_limit, source, updated_at) VALUES (?, 'payg', 0, 'payg', ?)
     ON CONFLICT(owner_email) DO UPDATE SET plan_id = 'payg', resell_limit = 0, source = 'payg', updated_at = excluded.updated_at
     WHERE crm_plans.source = 'default'`,
  ).bind(email, nowIso()).run();
  return (r.meta?.changes ?? 0) > 0;
}

/** A monthly plan has ended (routes/billing.ts): whoever bought credit keeps the use of it. */
export async function fallToPayg(env: Env, email: string): Promise<void> {
  if (!creditOn(env)) return;
  const w = await walletOf(env, email);
  if (w.state === 'paid' && w.balance > 0) await putOnPayg(env, email);
}

/** The mailboxes of this subscriber that have really signed in and can send. */
async function provenMailboxes(env: Env, email: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT LOWER(m.from_email) AS e FROM crm_mailbox_accounts m
      WHERE m.out_verified_at IS NOT NULL AND m.from_email <> ''
        AND m.account_id IN (SELECT account_id FROM crm_workspaces WHERE owner_email = ?) LIMIT 20`,
  ).bind(email).all<{ e: string }>();
  return (results ?? []).map(r => r.e).filter(e => addressFacts(e).syntax);
}

/** Addresses many businesses share: a page there names nobody. */
const SHARED = /(^|\.)(facebook|instagram|linkedin|tiktok|youtube|twitter|x|linktr|google|yelp|etsy|amazon|ebay|wixsite|weebly|blogspot|wordpress|godaddysites|square|myshopify|webflow|carrd|notion|github|netlify|vercel|pages|workers)\.[a-z.]+$/;
/**
 * The websites of the businesses set up in this subscriber's own workspaces.
 * The client finder sends from our domains, so its customers have no mailbox
 * to prove; what names their business is its website.
 */
async function ownSites(env: Env, email: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT json_extract(p.profile, '$.website') AS w FROM crm_portfolios p
      WHERE json_valid(p.profile) AND p.account_id IN (SELECT account_id FROM crm_workspaces WHERE owner_email = ?) LIMIT 20`,
  ).bind(email).all<{ w: string | null }>();
  const names = (results ?? []).map(r => { try { const w = String(r.w ?? '').trim(); return new URL(/^https?:/i.test(w) ? w : `https://${w}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } });
  return [...new Set(names.filter(h => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) && !/^[\d.]+$/.test(h) && !SHARED.test(h)))];
}

type FreeStart = { given: boolean; ready: boolean; why: string; need: '' | 'mailbox' | 'plan' };

/** Whether the free start can be had now, or the one thing in the way. */
async function freeStart(env: Env, email: string, onPayg: boolean): Promise<FreeStart & { identities: string[] }> {
  const had = await env.DB.prepare("SELECT 1 AS x FROM crm_credit_ledger WHERE kind = 'free' AND ref = ?").bind(`free:${email}`).first();
  const no = (why: string, need: FreeStart['need'] = '', given = false) => ({ given, ready: false, why, need, identities: [] as string[] });
  if (had) return no('', '', true);
  if (!onPayg) return no('Free credit comes with pay as you go.', 'plan');
  const [boxes, sites, known] = await Promise.all([provenMailboxes(env, email), ownSites(env, email),
    env.DB.prepare('SELECT 1 AS x FROM crm_users WHERE email = ? AND email_verified_at IS NOT NULL').bind(email).first()]);
  if (!boxes.length && !sites.length) return no('Set up your business with its website, or connect the mailbox you send from. That is how we know there is one real business behind each free start.', 'mailbox');
  if (!boxes.length && !known) return no('Confirm your sign-in address first: sign out, then sign in with a code we email you. Or connect the mailbox you send from.', 'mailbox');
  if ([email, ...boxes].some(e => addressFacts(e).disposable)) return no('Free credit is not given to a temporary email address. Connect your own mailbox, or add credit below.');
  const identities = [...new Set([...identitiesOf([email, ...boxes], isFreeMail), ...sites.map(h => `domain:${h}`)])];
  if (await claimedAlready(env, identities)) return no('This address, mailbox or company has already had its free credit. It is given once to each person or business. You can add credit below.');
  if (await freeStartsToday(env) >= FREE_START.installPerDay) return no('Today’s free starts have all been given. Try again tomorrow, or add credit below and start now.');
  return { given: false, ready: true, why: '', need: '', identities };
}

async function processorFor(env: Env) {
  /* Loaded here: billing.ts reads this file's reference, so each names the other. */
  const { billingContext, billingProcessor } = await import('./billing');
  const p = await billingProcessor(env);
  const provider = p ? providerFor(p.id) : undefined;
  if (!p || !provider) return { ok: false as const, why: 'Credit cannot be bought here yet: no payment company is connected to this app.' };
  /* The testing site must never take real money: a live key there would charge
     a real card for a rehearsal. */
  if (isTestingSite(env) && provider.modeOf(p.key) !== 'test') return { ok: false as const, why: 'This testing site is connected to the payment company with a live key. Connect its test key first, so no real card is charged.' };
  if (provider.currencies.length && !provider.currencies.includes(PLAN_CURRENCY)) return { ok: false as const, why: `Credit is sold in ${PLAN_CURRENCY}, which the connected payment company does not take.` };
  return { ok: true as const, key: p.key, provider, context: await billingContext(env) };
}

async function statusFor(env: Env, user: SessionUser, accountId: string) {
  const st = await standingOf(env, accountId);
  const sub = st.subscriber;
  const onPayg = st.kind === 'plan' && st.planId === 'payg';
  const [w, row, pay] = [await walletOf(env, sub), st.email ? await planRow(env, st.email) : null, await processorFor(env)];
  const free = st.email ? await freeStart(env, st.email, onPayg) : { given: false, ready: false, why: '', need: '' as const, identities: [] };
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT day, kind, CASE WHEN kind = 'reversal' THEN '' ELSE what END AS what, COUNT(*) AS n, SUM(delta) AS credits FROM crm_credit_ledger
      WHERE subscriber = ? AND day >= ? AND delta <> 0 GROUP BY day, kind, 3 ORDER BY day DESC, kind LIMIT 200`,
  ).bind(sub, since).all<{ day: string; kind: string; what: string; n: number; credits: number }>();
  const canStart = !onPayg && st.kind !== 'owner' && (!row || row.source === 'default') && st.trial?.kind !== 'paid';
  return {
    onPayg, canStart, kind: st.kind, planId: st.planId, planName: st.planName,
    isPayer: !!st.email && user.email.toLowerCase() === st.email.toLowerCase(),
    wallet: { ...w, balance: w.balance }, free: { given: free.given, ready: free.ready, why: free.why, need: free.need },
    buy: pay.ok ? { ok: true, why: '' } : { ok: false, why: pay.why },
    history: results ?? [],
  };
}

export async function handleCredit(req: Request, env: Env): Promise<Response> {
  const d = await body<Req>(req);
  const act = String(d.action ?? '');
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this needs a current session.', 401, { code: 'unauthorised' });
  if (!creditOn(env)) return fail('Pay as you go is not switched on here yet.', 200, { code: 'payg_off' });

  /* ── The install owner's ── */
  if (act === 'gift' || act === 'overview' || act === 'test_customer') {
    if (!isInstallOwner(user)) return fail('Only the owner of this installation can do that.', 403, { code: 'not_owner' });

    if (act === 'gift') {
      const email = String(d.email ?? '').trim().toLowerCase();
      const dollars = Math.round(Number(d.dollars));
      const who = await env.DB.prepare("SELECT email FROM crm_users WHERE email = ? AND role = 'agency' AND account_id IS NOT NULL").bind(email).first<{ email: string }>();
      if (!who) return fail('That address is not a customer here.', 200, { field: 'credit.email' });
      if (!Number.isFinite(dollars) || dollars < 1 || dollars > 500) return fail('A whole number of dollars, from 1 to 500.', 200, { field: 'credit.gift' });
      await gift(env, who.email, dollars * 100, user.email);
      await recordAuthEvent(env, { email: user.email, kind: 'operator_credit_given', detail: `Gave ${email} $${dollars} of credit`, ...auditOrigin(req) });
      return json({ success: true, wallet: await walletOf(env, who.email) });
    }

    if (act === 'overview') {
      const { results } = await env.DB.prepare(
        `SELECT w.subscriber AS email, w.balance, w.paid_at AS paidAt, w.free_until AS freeUntil, w.created_at AS startedAt,
                (SELECT COALESCE(-SUM(delta), 0) FROM crm_credit_ledger l WHERE l.subscriber = w.subscriber AND l.kind IN ('spend', 'back')) AS spent,
                (SELECT COALESCE(SUM(amount_cents), 0) FROM crm_credit_orders o WHERE o.subscriber = w.subscriber AND o.status = 'paid') AS boughtCents
           FROM crm_credit_wallets w ORDER BY w.created_at DESC LIMIT 200`,
      ).all();
      const held = await env.DB.prepare("SELECT id, subscriber AS email, amount_cents AS amountCents, created_at AS at FROM crm_credit_orders WHERE status = 'held' ORDER BY created_at DESC LIMIT 50").all();
      return json({ success: true, customers: results ?? [], held: held.results ?? [], freeToday: await freeStartsToday(env), freeLimit: FREE_START.installPerDay, testing: isTestingSite(env) });
    }

    /* Sign-up is shut on the testing site, so this is how the owner sees what
       a new customer sees. A new trial, no plan, nothing given. */
    if (!isTestingSite(env)) return fail('Test customers are made on the testing site only.', 403, { code: 'testing_only' });
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_users WHERE email LIKE 'payg-test-%'").first<{ n: number }>();
    if (Number(n?.n ?? 0) >= 20) return fail('There are already 20 test customers. Use one of those.');
    const email = `payg-test-${crypto.randomUUID().slice(0, 6)}@${user.email.split('@')[1] ?? 'example.com'}`.toLowerCase();
    const raw = [...crypto.getRandomValues(new Uint8Array(12))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
    const password = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}7A`;
    const accountId = crypto.randomUUID(), at = nowIso();
    const { trialEndFromNow } = await import('../lib/trial');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO crm_users (email, name, role, account_id, hash, created_at, trial_ends_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(email, 'Test customer', 'agency', accountId, await hashPassword(password), at, trialEndFromNow()),
      env.DB.prepare('INSERT OR IGNORE INTO crm_workspaces (account_id, owner_email, created_at) VALUES (?, ?, ?)').bind(accountId, email, at),
    ]);
    return json({ success: true, email, password });
  }

  const accountId = String(d.accountId ?? '').trim();
  if (!/^[A-Za-z0-9_.\-]{1,64}$/.test(accountId)) return fail('A valid workspace is required.', 400, { code: 'no_workspace' });
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code });

  if (act === 'status') return json({ success: true, credit: await statusFor(env, user, accountId) });
  if (!['start', 'free', 'buy', 'budget'].includes(act)) return fail(`"${act}" is not something this endpoint does.`);

  /* Everything below spends or commits the subscriber's money, so it is theirs
     alone — not a client login's, and not the owner's on a support visit. */
  const st = await standingOf(env, accountId);
  if (!st.email || user.email.toLowerCase() !== st.email.toLowerCase()) return fail('Only the person who pays for this account can do that.', 403, { code: 'not_payer' });
  if (st.kind === 'owner') return fail('You run this installation, so nothing you do is charged.', 200, { code: 'owner' });
  const onPayg = st.kind === 'plan' && st.planId === 'payg';

  if (act === 'start') {
    if (onPayg) return json({ success: true, credit: await statusFor(env, user, accountId) });
    /* `paid` covers a subscription the processor reports that has no row of its own. */
    if (st.trial?.kind === 'paid' || !(await putOnPayg(env, st.email))) return fail(`You are on ${st.planName}. Pay as you go is for accounts with no plan, and it would replace the one you have.`, 200, { code: 'has_plan' });
    await ensureWallet(env, st.subscriber);
    await recordAuthEvent(env, { email: user.email, kind: 'payg_started', detail: 'Started pay as you go', ...auditOrigin(req) });
    return json({ success: true, credit: await statusFor(env, user, accountId) });
  }

  if (act === 'free') {
    const f = await freeStart(env, st.email, onPayg);
    if (f.given) return fail('You have already had your free credit.', 200, { code: 'given' });
    if (!f.ready) return fail(f.why, 200, { code: f.need || 'not_eligible' });
    const ip = req.headers.get('CF-Connecting-IP') ?? '';
    if (ip) {
      const v = await rateLimit(env, { what: 'free-credit', who: ip, max: FREE_START.perAddress, windowSeconds: 30 * 86_400 });
      if (!v.allowed) return fail('Free credit has already been given to accounts on this internet connection. You can add credit below, or write to us and a person will look.', 200, { code: 'not_eligible' });
    }
    if (!(await grantFreeStart(env, st.subscriber, accountId, f.identities))) return fail('This address, mailbox or company has already had its free credit.', 200, { code: 'not_eligible' });
    await recordAuthEvent(env, { email: user.email, kind: 'free_credit', detail: `${creditMoney(FREE_START.credits)} of free credit`, ...auditOrigin(req) });
    return json({ success: true, credit: await statusFor(env, user, accountId) });
  }

  if (act === 'budget') {
    const credits = Math.round(Number(d.dollars)) * 100;
    if (!Number.isFinite(credits) || credits < CREDIT.minBudget || credits > CREDIT.maxBudget) {
      return fail(`A whole number of dollars, from ${CREDIT.minBudget / 100} to ${CREDIT.maxBudget / 100}.`, 200, { field: 'credit.budget' });
    }
    await setBudget(env, st.subscriber, credits);
    return json({ success: true, credit: await statusFor(env, user, accountId) });
  }

  /* buy — for pay as you go, and for the monthly plans whose extra emails are
     paid from credit. The price is the pack's own, never a figure from the request. */
  if (!onPayg && !(st.kind === 'plan' && (st.planId === 'growth' || st.planId === 'scale'))) return fail('Start pay as you go first. Credit is for that plan, and for extra AI emails on a monthly plan.', 200, { code: 'no_plan' });
  const cents = (CREDIT.packs as readonly number[]).find(p => p === Number(d.pack));
  if (!cents) return fail('Choose one of the amounts.', 200, { field: 'credit.pack' });
  const pay = await processorFor(env);
  if (!pay.ok) return fail(pay.why, 200, { code: 'no_payments' });
  const id = crypto.randomUUID();
  const site = (env.APP_ORIGIN || new URL(req.url).origin).replace(/\/$/, '');
  await env.DB.prepare('INSERT INTO crm_credit_orders (id, subscriber, workspace, credits, amount_cents, currency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, st.subscriber, accountId, cents, cents, PLAN_CURRENCY, nowIso()).run();
  const r = await pay.provider.checkout(pay.key, {
    reference: `${CREDIT_REFERENCE}${id}`, amountCents: cents, currency: PLAN_CURRENCY,
    description: `${creditMoney(cents)} of credit`, email: user.email, needsShipping: false,
    successUrl: `${site}/billing?credit=paid`, cancelUrl: `${site}/billing?credit=cancelled`,
  }, pay.context);
  if (!r.ok) return json({ success: false, error: r.error, message: r.error });
  await env.DB.prepare('UPDATE crm_credit_orders SET session_id = ? WHERE id = ?').bind(r.sessionId.slice(0, 200), id).run();
  return json({ success: true, url: r.url });
}

/** A credit payment that did not match its order: nothing was added, and the owner is told. */
export async function creditHeld(env: Env, orderId: string, event: PaymentEvent): Promise<void> {
  try {
    const o = await env.DB.prepare("SELECT email FROM crm_users WHERE account_id IS NULL AND role = 'agency' LIMIT 1").first<{ email: string }>();
    if (!o?.email) return;
    const { notify } = await import('../lib/office');
    await notify(env, o.email, 'Check a credit payment',
      `A payment for credit order ${orderId} came in as ${event.amountCents ?? '?'} ${event.currency || ''}, which is not what the order was for. No credit was added; check it at the payment company.`, '/signups', 'Open Sign-ups & trials');
  } catch { /* it is on the overview as held either way */ }
}
