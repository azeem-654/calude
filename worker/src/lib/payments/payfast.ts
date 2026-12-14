/**
 * PayFast (Pakistan; APPS, gopayfast.com) — a hosted checkout for a
 * subscriber's own clients paying milestone invoices in PKR
 * (docs/CONSTRUCTION-PLAN.md, Release 5; routes/payfast.ts uses it).
 *
 * ── Why this is not in PROVIDERS ──
 *
 * The PaymentProvider interface (types.ts) is a key, a checkout URL, a
 * subscription and a billing portal. PayFast is none of those shapes: its
 * credentials are three values, its checkout is an HTML form the buyer's
 * browser POSTs (with a token fetched a moment before), it takes PKR only and
 * has no subscriptions or portal. Listed in PROVIDERS it would be offered on
 * the operator's billing and the shop's connect screens, where every one of
 * those calls would fail in front of a customer. So it lives here, in the
 * payments library, and only the construction invoices reach it.
 *
 * ── What is and is not known ──
 *
 * PayFast's merchant integration guide is not public. The token call below
 * was checked against PayFast's sandbox (ipguat) on 2026-12-14; the form and
 * the callback follow what independent integrations use (the callback signed
 * as SHA-256 of basket_id|secured_key|merchant_id|err_code). It fails closed: a
 * callback whose hash does not match counts nothing, so a wrong guess here
 * means "nothing is marked paid", never "something is marked paid that was
 * not". The owner checks it once in PayFast's sandbox before going live
 * (docs/OWNER-CHECKLIST.md row 76).
 */

export type PayFastMode = 'sandbox' | 'live';

export interface PayFastCreds {
  merchantId: string;
  /** What PayFast shows the buyer as the merchant. */
  merchantName: string;
  securedKey: string;
  mode: PayFastMode;
}

const HOSTS: Record<PayFastMode, string> = {
  sandbox: 'https://ipguat.apps.net.pk',
  live: 'https://ipg1.apps.net.pk',
};
export const payfastBase = (mode: PayFastMode) => `${HOSTS[mode]}/Ecommerce/api/Transaction`;

/** Refuse obviously wrong values before the network sees them; '' when fine. */
export function payfastProblem(c: Partial<PayFastCreds>): { field: string; error: string } | null {
  if (!/^\d{3,20}$/.test(c.merchantId ?? '')) return { field: 'pf.merchantId', error: 'The Merchant ID is the number PayFast gave you (digits only).' };
  if (!(c.merchantName ?? '').trim()) return { field: 'pf.merchantName', error: 'Give the merchant name exactly as PayFast has it.' };
  if (!(c.securedKey ?? '').trim() || /\s/.test(c.securedKey ?? '')) return { field: 'pf.securedKey', error: 'Paste the Secured Key from your PayFast merchant portal.' };
  return null;
}

/** Rupees as PayFast takes them: whole rupees without decimals. Invoices here are whole rupees. */
export const pkrAmount = (rupees: number) => String(Math.round(rupees));

/** "YYYY-MM-DD HH:mm:ss" in Pakistan time (UTC+5, no daylight saving). */
export function pkOrderDate(at = Date.now()): string {
  return new Date(at + 5 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
}

export type TokenAnswer = { ok: true; token: string } | { ok: false; error: string; status: number; code?: string };

/**
 * Ask PayFast for a one-time token bound to this basket and amount. Also how
 * "Check with PayFast" proves the credentials: a token for a test basket
 * creates no transaction and charges nobody.
 */
export async function payfastToken(c: PayFastCreds, basketId: string, rupees: number, fetcher: typeof fetch = fetch): Promise<TokenAnswer> {
  const form = new URLSearchParams({
    MERCHANT_ID: c.merchantId, SECURED_KEY: c.securedKey, BASKET_ID: basketId, TXNAMT: pkrAmount(rupees), CURRENCY_CODE: 'PKR',
  });
  try {
    const r = await fetcher(`${payfastBase(c.mode)}/GetAccessToken`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form.toString(),
    });
    const text = await r.text();
    let data: Record<string, unknown> = {};
    try { data = JSON.parse(text) as Record<string, unknown>; } catch { /* PayFast answered with something other than JSON */ }
    const token = String(data.ACCESS_TOKEN ?? '');
    if (r.ok && token) return { ok: true, token };
    /* Seen from the sandbox (2026-12-14): HTTP 200 with {errorCode, errorDescription} —
       003 "Merchant SECRET KEY is not matched", 004 "Merchant does not exist or not activated". */
    const code = String(data.errorCode ?? '');
    const said = String(data.errorDescription ?? data.message ?? data.error ?? text).replace(/\s+/g, ' ').slice(0, 200);
    if (code === '003') return { ok: false, status: r.status, code, error: 'PayFast says the Secured Key does not match this Merchant ID.' };
    if (code === '004') return { ok: false, status: r.status, code, error: 'PayFast does not know this Merchant ID, or it is not activated (in this mode — sandbox and live have their own).' };
    return { ok: false, status: r.status, code, error: `PayFast did not issue a payment token (${code || r.status}${said ? `: ${said}` : ''}).` };
  } catch (e) {
    return { ok: false, status: 0, code: '', error: `PayFast could not be reached: ${String(e).slice(0, 160)}` };
  }
}

export interface CheckoutFields {
  basketId: string; rupees: number; token: string; description: string;
  email: string; mobile: string;
  /** Where PayFast calls back (server to server) and where it returns the buyer. */
  callbackUrl: string; successUrl: string; failureUrl: string;
}

/** The fields the buyer's browser posts to PayFast's checkout. */
export function checkoutFields(c: PayFastCreds, f: CheckoutFields, at = Date.now()): Record<string, string> {
  return {
    MERCHANT_ID: c.merchantId, MERCHANT_NAME: c.merchantName.slice(0, 100), TOKEN: f.token, PROCCODE: '00',
    TXNAMT: pkrAmount(f.rupees), CURRENCY_CODE: 'PKR', TRAN_TYPE: 'ECOMM_PURCHASE',
    CUSTOMER_MOBILE_NO: f.mobile.replace(/[^\d+]/g, '').slice(0, 20), CUSTOMER_EMAIL_ADDRESS: f.email.slice(0, 120),
    /* Not a signature PayFast checks (the token is the binding): an opaque per-basket value, as integrations send. */
    SIGNATURE: f.basketId, VERSION: 'PROTECTED-CENTRAL-1.0',
    TXNDESC: f.description.replace(/\p{Cc}/gu, ' ').slice(0, 200), BASKET_ID: f.basketId, ORDER_DATE: pkOrderDate(at),
    SUCCESS_URL: f.successUrl, FAILURE_URL: f.failureUrl, CHECKOUT_URL: f.callbackUrl,
  };
}

const escAttr = (s: string) => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));

/** A page that posts the checkout form at once — with a button for a browser that blocks scripts. */
export function checkoutPage(c: PayFastCreds, fields: Record<string, string>, label: string): string {
  const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${escAttr(k)}" value="${escAttr(v)}">`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Paying ${escAttr(label)}</title>`
    + '<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f8fafc;color:#17191c}main{max-width:420px;padding:24px;text-align:center}button{font:inherit;font-weight:700;padding:11px 22px;border:0;border-radius:8px;background:#17191c;color:#fff;cursor:pointer}</style></head>'
    + `<body><main><p>Taking you to PayFast to pay ${escAttr(label)}…</p><form id="pf" method="post" action="${escAttr(`${payfastBase(c.mode)}/PostTransaction`)}">${inputs}<button type="submit">Continue to PayFast</button></form></main>`
    + '<script>document.getElementById("pf").submit()</script></body></html>';
}

/* ── The callback ── */

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** What PayFast signs a callback with. */
export const callbackHash = (c: Pick<PayFastCreds, 'merchantId' | 'securedKey'>, basketId: string, errCode: string) =>
  sha256Hex(`${basketId}|${c.securedKey}|${c.merchantId}|${errCode}`);

/** True only when the callback was signed with this merchant's Secured Key. Constant time. */
export async function callbackSigned(c: Pick<PayFastCreds, 'merchantId' | 'securedKey'>, basketId: string, errCode: string, given: string): Promise<boolean> {
  if (!c.securedKey || !basketId || !given) return false;
  const want = await callbackHash(c, basketId, errCode);
  const got = given.trim().toLowerCase();
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/** PayFast's success code: integrations see "000" (and "00" in some versions). Anything else is not paid. */
export const payfastPaid = (errCode: string) => errCode === '000' || errCode === '00';

export interface PayFastCallback {
  basketId: string; errCode: string; errMsg: string; transactionId: string; hash: string;
  /** Present only when PayFast sends one; compared with the basket when it is. */
  amount: number | null;
}

/** Read a callback from its query string and/or form body; names vary in case between versions. */
export function readCallback(params: URLSearchParams): PayFastCallback {
  const get = (...names: string[]) => {
    for (const n of names) for (const [k, v] of params) if (k.toLowerCase() === n) return v.trim();
    return '';
  };
  const amt = get('transaction_amount', 'txnamt', 'amount');
  const n = amt ? Number(amt.replace(/,/g, '')) : NaN;
  return {
    basketId: get('basket_id', 'basketid').slice(0, 60), errCode: get('err_code', 'errcode').slice(0, 10), errMsg: get('err_msg', 'errmsg').slice(0, 300),
    transactionId: get('transaction_id', 'transactionid').slice(0, 80), hash: get('validation_hash').slice(0, 128),
    amount: Number.isFinite(n) ? n : null,
  };
}
