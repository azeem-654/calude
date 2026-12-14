/**
 * PayFast for milestone invoices (docs/CONSTRUCTION-PLAN.md, Release 5; the
 * gateway itself is lib/payments/payfast.ts).
 *
 *   /api/payfast.php          — signed-in POST: config_get, config_save, check
 *                               (the business owner only). Public GET
 *                               ?pay=1&t=<portal token>&i=<invoice id>: the
 *                               client's "Pay online" button — the portal
 *                               token is the permission, as on /c/<token>.
 *   /api/payfast-webhook.php  — PayFast's callback (CHECKOUT_URL) and the
 *                               buyer's return (SUCCESS_URL / FAILURE_URL),
 *                               GET or POST. "webhook" in the path lets PayFast
 *                               through the testing site's lock.
 *
 * ── The rules this file keeps ──
 *
 * - Whose money: the subscriber's own client paying the subscriber, on the
 *   subscriber's own merchant account (crm_payfast_config per workspace) —
 *   never the operator's billing, never another workspace's key.
 * - The amount is the invoice's outstanding balance read from its row when
 *   Pay is pressed, fixed on the basket, and bound into PayFast's token.
 * - Nothing counts unless the callback's hash verifies against this
 *   workspace's Secured Key and the code says paid. A basket moves to paid
 *   once (status in the WHERE) and its payment row is unique by basket, so
 *   the server callback and the buyer's return together count once.
 * - When PayFast names an amount that differs from the basket, or the
 *   invoice was paid another way meanwhile, the payment waits for a person
 *   (status 'suggested') and the business is told — never guessed.
 */
import { body, fail, json } from '../lib/http';
import { installSecret, nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import { decryptSecret, encryptSecret } from '../lib/crypto';
import { rateLimit } from '../lib/rateLimit';
import {
  callbackSigned, checkoutFields, checkoutPage, payfastBase, payfastPaid, payfastProblem, payfastToken, readCallback,
  type PayFastCreds,
} from '../lib/payments/payfast';
import { applyPayment, event, portalUrl, type InvoiceRow, type ProjectRow } from './siteProjects';
import { loadSettings, tellBusiness } from './quotes';

const SECRET_KEY = 'mailbox_key'; // the install key the other per-workspace credentials use
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);
const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
const money = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;
const ipOf = (req: Request) => req.headers.get('CF-Connecting-IP') ?? '';
type Rec = Record<string, unknown>;

interface ConfigRow { account_id: string; merchant_id: string; merchant_name: string; secured_key: string; mode: string; verified_at: string; updated_at: string }
interface Basket { id: string; account_id: string; project_id: string; invoice_id: string; amount: number; mode: string; status: string; transaction_id: string; payment_id: string }
export interface PayFastConfig extends PayFastCreds { verifiedAt: string }

export async function loadPayFast(env: Env, accountId: string): Promise<PayFastConfig | null> {
  const r = await env.DB.prepare('SELECT * FROM crm_payfast_config WHERE account_id = ?').bind(accountId).first<ConfigRow>();
  if (!r) return null;
  const key = await decryptSecret(await installSecret(env.DB, SECRET_KEY), r.secured_key).catch(() => '');
  return { merchantId: r.merchant_id, merchantName: r.merchant_name, securedKey: key, mode: r.mode === 'live' ? 'live' : 'sandbox', verifiedAt: r.verified_at };
}

/** Can this workspace's clients pay online right now? Connected and checked, nothing less. */
export async function payFastReady(env: Env, accountId: string): Promise<boolean> {
  const c = await loadPayFast(env, accountId);
  return !!c && !!c.verifiedAt && !!c.securedKey;
}

/** The client's pay link for one invoice. */
export const payLink = (origin: string, p: Pick<ProjectRow, 'portal_token'>, invoiceId: string) =>
  `${origin}/api/payfast.php?pay=1&t=${encodeURIComponent(p.portal_token)}&i=${encodeURIComponent(invoiceId)}`;

const page = (title: string, text: string, back = '', status = 200) => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>`
  + '<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f8fafc;color:#17191c}main{max-width:440px;padding:24px}a{color:#17191c;font-weight:700}</style></head>'
  + `<body><main><h1 style="font-size:18px">${esc(title)}</h1><p>${esc(text)}</p>${back ? `<p><a href="${esc(back)}">Back to your project page</a></p>` : ''}</main></body></html>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
);

/* ── /api/payfast.php ── */

export async function handlePayFast(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const origin = (env.APP_ORIGIN || url.origin).replace(/\/$/, '');
  if (req.method === 'GET') {
    if (url.searchParams.get('pay') !== '1') return fail('Unknown action.', 400);
    return startPayment(req, env, url, origin);
  }

  const d = await body<Rec>(req);
  const action = String(d.action ?? '');
  const user = await userFromToken(env.DB, d.token as string | undefined);
  if (!user) return fail('Sign in again.', 401, { code: 'signed_out' });
  const accountId = clip(d.accountId, 120);
  if (!accountId || !/^[\w.:@-]{1,120}$/.test(accountId)) return fail('Name the workspace.', 400);
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code ?? 'not_yours' });

  if (action === 'config_get') {
    const c = await loadPayFast(env, accountId);
    return json({
      success: true, callbackUrl: `${origin}/api/payfast-webhook.php`,
      /* Never the key, not even its tail: whether one is stored is all a screen needs. */
      config: c ? { merchantId: c.merchantId, merchantName: c.merchantName, mode: c.mode, hasKey: !!c.securedKey, verifiedAt: c.verifiedAt } : null,
    });
  }
  if (user.role !== 'agency') return fail('Only the business owner can change how clients pay.', 403, { code: 'not_allowed' });

  if (action === 'config_save') {
    const prev = await loadPayFast(env, accountId);
    const key = clip(d.securedKey, 200);
    const next: PayFastCreds = {
      merchantId: clip(d.merchantId, 20), merchantName: clip(d.merchantName, 100), securedKey: key || prev?.securedKey || '',
      mode: d.mode === 'live' ? 'live' : 'sandbox',
    };
    const bad = payfastProblem(next);
    if (bad) return fail(bad.error, 200, { field: bad.field });
    /* Any change of who gets paid, or where, needs a fresh check. */
    const same = !!prev && prev.merchantId === next.merchantId && prev.merchantName === next.merchantName && prev.securedKey === next.securedKey && prev.mode === next.mode;
    const enc = await encryptSecret(await installSecret(env.DB, SECRET_KEY), next.securedKey);
    await env.DB.prepare(
      `INSERT INTO crm_payfast_config (account_id, merchant_id, merchant_name, secured_key, mode, verified_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET merchant_id = excluded.merchant_id, merchant_name = excluded.merchant_name, secured_key = excluded.secured_key,
         mode = excluded.mode, verified_at = excluded.verified_at, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(accountId, next.merchantId, next.merchantName, enc, next.mode, same ? prev!.verifiedAt : '', nowIso(), user.email).run();
    return json({ success: true, verified: same && !!prev?.verifiedAt });
  }

  if (action === 'check') {
    const c = await loadPayFast(env, accountId);
    if (!c) return fail('Save the PayFast details first.', 200, { field: 'pf.merchantId' });
    /* A token for a test basket proves the Merchant ID and key; it creates no transaction and charges nobody. */
    const t = await payfastToken(c, `check${Date.now()}`, 1);
    if (!t.ok) return fail(t.error, 200, { field: t.code === '003' ? 'pf.securedKey' : t.code === '004' ? 'pf.merchantId' : 'pf.mode' });
    await env.DB.prepare('UPDATE crm_payfast_config SET verified_at = ? WHERE account_id = ?').bind(nowIso(), accountId).run();
    return json({ success: true, mode: c.mode });
  }

  if (action === 'disconnect') {
    await env.DB.prepare('DELETE FROM crm_payfast_config WHERE account_id = ?').bind(accountId).run();
    return json({ success: true });
  }

  return fail('Unknown action.', 400);
}

/** The client pressed "Pay online": a basket for what is owed now, a token, and the form to PayFast. */
async function startPayment(req: Request, env: Env, url: URL, origin: string): Promise<Response> {
  const token = clip(url.searchParams.get('t'), 40).toLowerCase();
  const invoiceId = clip(url.searchParams.get('i'), 40);
  if (!/^[0-9a-f]{32}$/.test(token) || !invoiceId) return page('Link not valid', 'This payment link is not valid. Open your project page and press Pay online there.', '', 404);
  const v = await rateLimit(env, { what: 'payfast-pay', who: ipOf(req) || token, max: 20, windowSeconds: 3600 });
  if (!v.allowed) return page('Too many tries', 'Too many payment attempts from here. Try again in a while.', '', 429);
  const p = await env.DB.prepare("SELECT * FROM crm_site_projects WHERE portal_token = ? AND status != 'cancelled'").bind(token).first<ProjectRow>();
  if (!p) return page('Link not valid', 'This payment link is not valid.', '', 404);
  const back = portalUrl(origin, p);
  const inv = await env.DB.prepare("SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ? AND project_id = ? AND status IN ('issued', 'part_paid')").bind(invoiceId, p.account_id, p.id).first<InvoiceRow>();
  const owed = inv ? inv.amount - inv.paid_amount : 0;
  if (!inv || owed <= 0) return page('Nothing to pay', 'This invoice is not open for payment — it may already be paid.', back);
  const c = await loadPayFast(env, p.account_id);
  if (!c?.verifiedAt || !c.securedKey) return page('Online payment is not available', 'Pay by bank transfer or Raast with the details on your project page.', back);

  const basketId = `PC${crypto.randomUUID().replace(/-/g, '').slice(0, 18).toUpperCase()}`;
  await env.DB.prepare('INSERT INTO crm_payfast_baskets (id, account_id, project_id, invoice_id, amount, mode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(basketId, p.account_id, p.id, inv.id, owed, c.mode, nowIso()).run();
  const t = await payfastToken(c, basketId, owed);
  if (!t.ok) {
    await env.DB.prepare("UPDATE crm_payfast_baskets SET status = 'failed', err_msg = ? WHERE id = ? AND status = 'pending'").bind(t.error, basketId).run();
    return page('PayFast is not answering', `${t.error} Nothing was charged. Try again later, or pay by bank transfer or Raast.`, back, 502);
  }
  const s = await loadSettings(env, p.account_id);
  const hook = `${origin}/api/payfast-webhook.php`;
  const fields = checkoutFields(c, {
    basketId, rupees: owed, token: t.token, description: `${inv.number} ${inv.label} — ${s.company.name || p.title}`,
    email: p.client_email, mobile: p.client_phone,
    callbackUrl: hook, successUrl: `${hook}?return=ok&b=${basketId}`, failureUrl: `${hook}?return=fail&b=${basketId}`,
  });
  return new Response(checkoutPage(c, fields, `${inv.number} (${money(owed)})`), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action ${new URL(payfastBase(c.mode)).origin}; frame-ancestors 'none'`,
    },
  });
}

/* ── /api/payfast-webhook.php ── */

type Settled = 'paid' | 'held' | 'failed' | 'already' | 'unsigned' | 'unknown';

/** Count a signed callback once. Exported for the tests' sake; the route is the only caller. */
export async function settle(env: Env, params: URLSearchParams, origin: string): Promise<Settled> {
  const cb = readCallback(params);
  if (!cb.basketId) return 'unknown';
  const b = await env.DB.prepare('SELECT * FROM crm_payfast_baskets WHERE id = ?').bind(cb.basketId).first<Basket>();
  if (!b) return 'unknown';
  const c = await loadPayFast(env, b.account_id);
  if (!c || !(await callbackSigned(c, b.id, cb.errCode, cb.hash))) return 'unsigned';
  const now = nowIso();

  if (!payfastPaid(cb.errCode)) {
    await env.DB.prepare("UPDATE crm_payfast_baskets SET status = 'failed', err_code = ?, err_msg = ?, transaction_id = ?, settled_at = ? WHERE id = ? AND status = 'pending'")
      .bind(cb.errCode, cb.errMsg, cb.transactionId, now, b.id).run();
    return 'failed';
  }
  /* An amount PayFast names must be the basket's; when it is not, a person decides. */
  const amountOff = cb.amount !== null && Math.round(cb.amount) !== b.amount;
  const claim = await env.DB.prepare("UPDATE crm_payfast_baskets SET status = ?, err_code = ?, err_msg = ?, transaction_id = ?, settled_at = ? WHERE id = ? AND status IN ('pending', 'failed')")
    .bind(amountOff ? 'held' : 'paid', cb.errCode, cb.errMsg, cb.transactionId, now, b.id).run();
  if (!claim.meta?.changes) return 'already';

  const pid = `pm_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const counted = amountOff ? Math.round(cb.amount as number) : b.amount;
  const ins = await env.DB.prepare(
    "INSERT OR IGNORE INTO crm_site_payments (id, account_id, project_id, invoice_id, amount, received_on, method, reference, source, status, why, line_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 'PayFast', ?, 'payfast', 'suggested', ?, ?, 'PayFast', ?)",
  ).bind(pid, b.account_id, b.project_id, b.invoice_id, counted, now.slice(0, 10), cb.transactionId ? `PayFast ${cb.transactionId}` : `PayFast basket ${b.id}`,
    amountOff ? `PayFast reported ${money(counted)} against a basket of ${money(b.amount)}.` : '', `payfast:${b.id}`, now).run();
  if (!ins.meta?.changes) return 'already';
  await env.DB.prepare('UPDATE crm_payfast_baskets SET payment_id = ? WHERE id = ?').bind(pid, b.id).run();

  const s = await loadSettings(env, b.account_id);
  const inv = await env.DB.prepare('SELECT number FROM crm_site_invoices WHERE id = ? AND account_id = ?').bind(b.invoice_id, b.account_id).first<{ number: string }>();
  const appLink = `${origin}/project-tracker?payments=1`;
  if (amountOff) {
    await event(env, b.account_id, b.project_id, 'payment_review', `PayFast reported ${money(counted)} for ${inv?.number ?? 'an invoice'} but the basket was ${money(b.amount)}. Waiting for you to confirm.`, 'PayFast');
    await tellBusiness(env, b.account_id, s, `Check a PayFast payment for ${inv?.number ?? 'an invoice'}`,
      `<p>PayFast reported <strong>${esc(money(counted))}</strong> for ${esc(inv?.number ?? 'an invoice')}, but the client was asked for ${esc(money(b.amount))}. Nothing is counted until you check it in your PayFast portal and <a href="${esc(appLink)}">confirm it</a>.</p>`);
    return 'held';
  }
  const r = await applyPayment(env, b.account_id, pid, b.invoice_id, 'PayFast', origin);
  if (!r.ok) {
    await event(env, b.account_id, b.project_id, 'payment_review', `PayFast payment of ${money(counted)} for ${inv?.number ?? 'an invoice'} not counted: ${r.error} Waiting for you.`, 'PayFast');
    await tellBusiness(env, b.account_id, s, `A PayFast payment needs you`,
      `<p>The client paid <strong>${esc(money(counted))}</strong> through PayFast for ${esc(inv?.number ?? 'an invoice')}, but it could not be counted: ${esc(r.error)}</p><p><a href="${esc(appLink)}">Place it or set it aside</a> (a refund is made in your PayFast portal).</p>`);
    return 'held';
  }
  return 'paid';
}

export async function handlePayFastWebhook(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const origin = (env.APP_ORIGIN || url.origin).replace(/\/$/, '');
  const params = new URLSearchParams(url.search);
  if (req.method === 'POST') {
    const raw = (await req.text()).slice(0, 20_000);
    const ct = req.headers.get('Content-Type') ?? '';
    if (ct.includes('json')) {
      try { for (const [k, v] of Object.entries(JSON.parse(raw) as Rec)) params.set(k, String(v ?? '')); } catch { /* not JSON after all */ }
    } else for (const [k, v] of new URLSearchParams(raw)) params.set(k, v);
  } else if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });

  const ret = params.get('return');
  /* The buyer's return carries the basket in our own `b`; PayFast's fields may or may not ride along. */
  const basket = clip(params.get('basket_id') || params.get('BASKET_ID') || params.get('b'), 60);
  if (!params.get('basket_id') && !params.get('BASKET_ID') && basket) params.set('basket_id', basket);
  const outcome = params.get('validation_hash') ? await settle(env, params, origin).catch(e => { console.log(`[payfast] ${String(e)}`); return 'unknown' as Settled; }) : 'unknown';

  if (!ret) return json({ success: true, outcome });
  /* Back to the client's project page, which shows what really happened (paid or not) from the rows. */
  const b = basket ? await env.DB.prepare('SELECT b.status, p.portal_token FROM crm_payfast_baskets b JOIN crm_site_projects p ON p.id = b.project_id AND p.account_id = b.account_id WHERE b.id = ?')
    .bind(basket).first<{ status: string; portal_token: string }>() : null;
  if (!b) return page('Payment', 'We could not find this payment. Open your project page to see your invoices.', '', 404);
  const state = b.status === 'paid' ? 'paid' : b.status === 'failed' || ret === 'fail' ? 'failed' : 'pending';
  return Response.redirect(`${origin}/c/${b.portal_token}?payment=${state}`, 303);
}
