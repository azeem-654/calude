/**
 * Creem — a merchant of record, which is not the same thing as Stripe.
 *
 * ── The difference that shapes this file ──
 *
 * Stripe is a gateway: you hand it an amount and it charges a card. Creem sells
 * the thing *for* you — it is the seller of record, it handles the tax, and it
 * pays out to the merchant afterwards. Practically that means a checkout must
 * name a **product that already exists**; there is no arbitrary-amount call.
 *
 * The obvious way to satisfy that is to create a product for every order, and
 * it is wrong: a shop doing thirty sales a day would have thirty new entries a
 * day in its Creem catalogue, for ever. So each workspace gets **one** reusable
 * one-time product, and every order is a checkout against it with
 * `custom_price` set to that order's total. That is exactly what `custom_price`
 * is for, and the customer's catalogue stays a catalogue.
 *
 * ── Two limits that are Creem's, not ours, and are said out loud ──
 *
 *  - Products are **EUR or USD only**. A workspace trading in pounds cannot be
 *    paid through Creem, and is told so when connecting rather than when a
 *    buyer meets a broken link.
 *  - `custom_price` has a floor of 100 minor units. An order under one whole
 *    unit cannot be charged.
 *
 * ── Replay ──
 *
 * The webhook signature is an HMAC over the body with no timestamp in it, so
 * unlike Stripe there is nothing here that expires. A captured delivery stays
 * valid for ever, and the only thing standing between that and a double credit
 * is the caller's own idempotency — which is why the order is moved only when
 * it is still `pending`. Worth knowing before anyone relaxes that check.
 */
import type { PaymentEvent, PaymentProvider, PlanProduct, PlanSpec, ProviderContext } from './types';

/** Test keys carry the mode in the key, so the customer cannot point a live key
 *  at the sandbox by mistake, or the reverse. */
const isTest = (key: string) => key.startsWith('creem_test_');
const base = (key: string) => (isTest(key) ? 'https://test-api.creem.io' : 'https://api.creem.io');

interface CreemError { status?: number; message?: string | string[]; error?: string }

async function call<T>(
  key: string, path: string, init: RequestInit = {},
): Promise<{ ok: boolean; data?: T; error: string; status: number }> {
  try {
    const r = await fetch(`${base(key)}${path}`, {
      ...init,
      headers: { 'x-api-key': key, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    const text = await r.text();
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { parsed = undefined; }
    if (!r.ok) {
      const e = (parsed ?? {}) as CreemError;
      const msg = Array.isArray(e.message) ? e.message.join('; ') : (e.message || e.error || '');
      return { ok: false, error: msg || `Creem answered HTTP ${r.status}.`, status: r.status };
    }
    return { ok: true, data: parsed as T, error: '', status: r.status };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Creem could not be reached.', status: 0 };
  }
}

function remedy(error: string, status: number): string[] {
  const m = error.toLowerCase();

  /*
   * A malformed request is our fault, and must not be dressed up as theirs.
   *
   * This is not hypothetical tidiness: `/v1/products?page_size=1` was the wrong
   * endpoint, Creem answered "page_size should not exist; product_id should not
   * be empty", the word "product" matched the rule below, and a customer with a
   * perfectly good live key was told to go and check their key. They rotated a
   * working credential because this text sent them to the wrong problem.
   *
   * Creem rejects a bad request with 400/422 and names the offending fields.
   * Nothing the customer can type causes that — the request shape is entirely
   * ours — so say so.
   */
  const validation = status === 400 || status === 422
    || m.includes('should not exist') || m.includes('should not be empty')
    || m.includes('must be a string') || m.includes('must be a number');
  if (validation) {
    return [
      'This is a fault in Protected Central, not in your Creem account or your key.',
      `Creem rejected the request itself: “${error}”.`,
      'Nothing you can change here will fix it, and your key is almost certainly fine.',
      'Report it with that message — it names exactly which field was wrong.',
    ];
  }

  if (status === 401 || status === 403 || m.includes('unauthor') || m.includes('api key') || m.includes('api-key')) {
    return [
      'Sign in at creem.io and open the dashboard.',
      'Go to Developers → API keys and copy the key.',
      'A key starting creem_test_ is the sandbox one and only takes test payments; the live key takes real ones.',
      'Paste it above and press Test again.',
    ];
  }
  if (m.includes('product')) {
    return [
      'Creem could not use this workspace’s order product.',
      'Press Test again — that recreates it if it was deleted in the Creem dashboard.',
      'If it keeps failing, check the key still belongs to the same Creem account.',
    ];
  }
  if (status === 429) {
    return ['Creem is rate-limiting this account. Wait a minute and try again — nothing was charged.'];
  }
  return [
    'Check the key was copied whole, with no spaces at either end.',
    'Confirm the Creem account is activated and able to accept payments.',
    'If Creem is reporting an outage, wait and try again — nothing here is saved as broken.',
  ];
}

interface ProductEntity { id?: string; name?: string; status?: string; price?: number; currency?: string; billing_period?: string }
interface CheckoutEntity { id?: string; checkout_url?: string; status?: string }

/**
 * Fetch one product, or null.
 *
 * ── Why this is not simply `GET /v1/products/{id}` ──
 *
 * The published reference says the id is a path segment. The live API says
 * otherwise, and says it clearly: calling `/v1/products` with no id at all
 * answers "product_id should not be empty; product_id must be a string", which
 * is a query parameter complaining, not a missing route. That answer came from
 * the real endpoint, so it is the one trusted here.
 *
 * The path form is still tried as a fallback, because the two disagreeing is
 * exactly the situation where hard-coding one guess breaks quietly later. Only
 * a genuine answer counts as existing: getting this wrong means recreating the
 * order product on every sale, which is the catalogue-filling this whole design
 * exists to avoid.
 */
async function fetchProduct(key: string, id: string): Promise<ProductEntity | null> {
  if (!id) return null;
  const byQuery = await call<ProductEntity>(key, `/v1/products?product_id=${encodeURIComponent(id)}`);
  if (byQuery.ok && byQuery.data?.id) return byQuery.data;
  const byPath = await call<ProductEntity>(key, `/v1/products/${encodeURIComponent(id)}`);
  if (byPath.ok && byPath.data?.id) return byPath.data;
  return null;
}

/**
 * What this provider remembers, as a map.
 *
 * One string is handed back and forth, so it holds JSON: the order product
 * under 'order', and one entry per subscription plan. A value written before
 * this was a map is read as the order product, so an account connected
 * yesterday keeps working.
 */
function readRefs(raw: string): Record<string, string> {
  const v = (raw ?? '').trim();
  if (!v) return {};
  if (!v.startsWith('{')) return { order: v };
  try { return JSON.parse(v) as Record<string, string>; } catch { return {}; }
}
const writeRefs = (m: Record<string, string>) => JSON.stringify(m);

/** The one product every order in a workspace is charged against. */
async function orderProduct(key: string, ctx: ProviderContext, currency: string): Promise<{ id: string; error: string; steps: string[] }> {
  const refs = readRefs(ctx.providerRef);
  if (refs.order) {
    /* Trust the remembered one, but confirm it is still there — a customer who
       tidied their Creem catalogue would otherwise get a failed checkout with
       no explanation. */
    const got = await fetchProduct(key, refs.order);
    if (got?.id) return { id: got.id, error: '', steps: [] };
  }

  const name = `${ctx.companyName || 'Order'}`.slice(0, 100);
  const made = await call<ProductEntity>(key, '/v1/products', {
    method: 'POST',
    body: JSON.stringify({
      name,
      description: 'Orders taken through this business’s own system. The amount is set per order.',
      /* The floor Creem enforces. Every real charge overrides it with
         `custom_price`, so this number is never what anybody pays. */
      price: 100,
      currency,
      billing_type: 'onetime',
    }),
  });
  if (!made.ok || !made.data?.id) {
    return { id: '', error: made.error || 'Creem would not create the order product.', steps: remedy(made.error, made.status) };
  }
  await ctx.remember(writeRefs({ ...refs, order: made.data.id }));
  return { id: made.data.id, error: '', steps: [] };
}

/** A Creem order or transaction, as far as the money in it goes. */
interface Txn { id?: string; amount?: number; amount_paid?: number; tax_amount?: number; currency?: string }

/**
 * What the seller earned on a payment, in minor units.
 *
 * Creem is the merchant of record and adds the buyer's sales tax or VAT on
 * top of a product's price. The tax is Creem's to remit, not the operator's
 * revenue: counted in, a $97 plan paid from Germany read as $115.43 — no plan
 * has that price, and an affiliate's 40% would have been paid on the VAT.
 * `amount_paid` less `tax_amount` is what was actually paid for the plan,
 * after any discount; `amount` is the fallback when only that is given.
 */
function netOf(t: Txn): number {
  const tax = Number(t.tax_amount ?? 0) || 0;
  if (typeof t.amount_paid === 'number') return Math.max(0, t.amount_paid - tax);
  return Number(t.amount ?? 0) || 0;
}

/**
 * The recurring product for one plan at one price, made once and remembered.
 *
 * Remembered by name, amount, currency and interval (`plan:<name>:<cents>:
 * <currency>[:year]`), so selling the same plan again reuses it and a price
 * change makes a new product rather than repricing everybody already on the
 * old one. A remembered product is used only while Creem still has it at the
 * same price and currency — one deleted or edited in the dashboard is made
 * again rather than sold at whatever it now says.
 *
 * The caller must hand in a context read fresh from the database: two plans
 * made in a row from one stale snapshot would each write the map without the
 * other, and the first product would be forgotten and made again on its
 * first sale.
 */
async function ensureCreemPlan(key: string, req: PlanSpec, ctx: ProviderContext): Promise<PlanProduct> {
  const no = (error: string, steps: string[] = []): PlanProduct => ({ ok: false, error, steps, productId: '', created: false });
  const currency = req.currency.toUpperCase();
  if (!['USD', 'EUR'].includes(currency)) {
    return no(`Creem can only bill in US dollars or euros, and this plan is priced in ${currency}.`,
      ['Price the plan in USD or EUR, or bill through Stripe instead.']);
  }
  const yearly = req.interval === 'year';
  /* Monthly slots keep the name they always had, so a product already made for one is found again. */
  const slot = `plan:${req.planName}:${req.amountCents}:${currency}${yearly ? ':year' : ''}`;
  const remembered = readRefs(ctx.providerRef);
  const known = remembered[slot] ?? '';
  if (known) {
    const got = await fetchProduct(key, known);
    const samePrice = got?.id
      && (got.price === undefined || got.price === Math.max(req.amountCents, 100))
      && (!got.currency || got.currency.toUpperCase() === currency);
    if (samePrice) return { ok: true, error: '', steps: [], productId: got!.id!, created: false };
  }
  const made = await call<ProductEntity>(key, '/v1/products', {
    method: 'POST',
    body: JSON.stringify({
      name: req.planName.slice(0, 100) || 'Subscription',
      description: `${req.planName} — billed ${yearly ? 'yearly' : 'monthly'}.`.slice(0, 500),
      price: Math.max(req.amountCents, 100),
      currency,
      billing_type: 'recurring',
      billing_period: yearly ? 'every-year' : 'every-month',
    }),
  });
  if (!made.ok || !made.data?.id) {
    return no(made.error || 'Creem would not create the plan.', remedy(made.error, made.status));
  }
  await ctx.remember(writeRefs({ ...remembered, [slot]: made.data.id }));
  return { ok: true, error: '', steps: [], productId: made.data.id, created: true };
}

export const creem: PaymentProvider = {
  id: 'creem',
  label: 'Creem',
  /* Creem's own limit on product currency, not ours. Anything else is refused
     at connect time rather than at the checkout a buyer is looking at. */
  currencies: ['USD', 'EUR'],
  keyHint: 'creem.io → Developers → API keys',

  validateKey(key) {
    const k = key.trim();
    if (!k) return 'Paste your Creem API key.';
    if (!k.startsWith('creem_')) {
      return 'That does not look like a Creem API key. They start creem_ — creem_test_ for the sandbox.';
    }
    if (k.length < 16) return 'That Creem key looks truncated. Copy the whole thing.';
    return '';
  },

  modeOf(key) {
    return isTest(key) ? 'test' : 'live';
  },

  async verify(key) {
    /*
     * `/v1/products/search` is the list endpoint. `/v1/products` is retrieve
     * *one* and takes a product_id, so asking it for a page answered
     * "page_size should not exist; product_id should not be empty" — a
     * validation complaint about a malformed request, which the customer then
     * saw as advice to check their perfectly good API key.
     *
     * Listing reads the account and creates nothing, so pressing Test twice
     * leaves the customer's Creem exactly as it was.
     */
    const r = await call<unknown>(key, '/v1/products/search?page_size=1');
    if (!r.ok) {
      return { ok: false, error: r.error, steps: remedy(r.error, r.status), name: '', mode: isTest(key) ? 'test' : 'live', chargesEnabled: false };
    }
    return {
      ok: true, error: '', steps: [],
      name: 'your Creem account',
      mode: isTest(key) ? 'test' : 'live',
      /* Creem is a merchant of record: if the key works, it can sell. There is
         no separate "charges enabled" to read, and inventing one would be a
         reassurance with nothing behind it. */
      chargesEnabled: true,
    };
  },

  async checkout(key, req, ctx) {
    const no = (error: string, steps: string[] = []) =>
      ({ ok: false, url: '', sessionId: '', expiresNote: '', error, steps });

    const currency = req.currency.toUpperCase();
    if (!['USD', 'EUR'].includes(currency)) {
      return no(
        `Creem can only take payments in US dollars or euros, and this order is in ${currency}.`,
        [
          'Change this workspace’s currency to USD or EUR under “Getting paid”, or',
          'connect Stripe instead, which takes most currencies.',
        ],
      );
    }
    if (req.amountCents < 100) {
      return no(
        `Creem will not take a payment under 1.00 ${currency}, and this order is ${(req.amountCents / 100).toFixed(2)}.`,
        ['Combine it with something else, or take this one by hand.'],
      );
    }

    const product = await orderProduct(key, ctx, currency);
    if (!product.id) return no(product.error, product.steps);

    const r = await call<CheckoutEntity>(key, '/v1/checkouts', {
      method: 'POST',
      body: JSON.stringify({
        product_id: product.id,
        units: 1,
        custom_price: req.amountCents,
        /* Both, because the webhook has to find this order again: request_id is
           echoed back, and metadata survives flows where it is not. */
        request_id: req.reference,
        metadata: { orderId: req.reference, description: req.description.slice(0, 200) },
        ...(req.email ? { customer: { email: req.email } } : {}),
        ...(req.successUrl ? { success_url: req.successUrl } : {}),
      }),
    });
    if (!r.ok || !r.data?.checkout_url) {
      return no(r.error || 'Creem did not return a checkout link.', remedy(r.error, r.status));
    }
    return {
      ok: true, error: '', steps: [],
      url: r.data.checkout_url,
      sessionId: String(r.data.id ?? ''),
      /* Creem does not publish a fixed expiry the way Stripe does, so this says
         what is known rather than inventing a number. */
      expiresNote: 'Send this to the buyer. If it stops working, generate another.',
    };
  },

  /**
   * A subscription.
   *
   * `custom_price` is one-time only, so unlike an order this cannot reuse a
   * single product with the amount varied — each plan is genuinely its own
   * recurring product in Creem. They are created once and remembered by name
   * and price, so re-billing the same plan does not make a second one, and
   * changing a plan's price makes a new product rather than silently repricing
   * everybody already on the old one.
   */
  async subscribe(key, req, ctx) {
    const no = (error: string, steps: string[] = []) =>
      ({ ok: false, url: '', sessionId: '', expiresNote: '', error, steps });

    const currency = req.currency.toUpperCase();
    if (!['USD', 'EUR'].includes(currency)) {
      return no(`Creem can only bill in US dollars or euros, and this plan is priced in ${currency}.`,
        ['Price the plan in USD or EUR, or bill through Stripe instead.']);
    }

    /* The product is always this app's own, found by its plan, amount and
       currency. A product id from the caller once let anybody buy the $1
       order product while naming Scale. */
    const plan = await ensureCreemPlan(key, req, ctx);
    if (!plan.ok) return no(plan.error, plan.steps);
    const productId = plan.productId;

    const r = await call<CheckoutEntity>(key, '/v1/checkouts', {
      method: 'POST',
      body: JSON.stringify({
        product_id: productId,
        units: 1,
        request_id: req.reference,
        metadata: { accountId: req.reference, plan: req.planName.slice(0, 120) },
        ...(req.email ? { customer: { email: req.email } } : {}),
        ...(req.successUrl ? { success_url: req.successUrl } : {}),
      }),
    });
    if (!r.ok || !r.data?.checkout_url) {
      return no(r.error || 'Creem did not return a checkout link.', remedy(r.error, r.status));
    }
    return {
      ok: true, error: '', steps: [],
      url: r.data.checkout_url,
      sessionId: String(r.data.id ?? ''),
      expiresNote: '',
    };
  },

  ensurePlan(key, req, ctx) {
    return ensureCreemPlan(key, req, ctx);
  },

  async verifySignature(secret, rawBody, headers) {
    const given = headers.get('creem-signature') ?? '';
    if (!given || !secret) return false;
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
    );
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
    const expected = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('');
    /* Constant time, and length-safe: a plain === on hex leaks how much of a
       guess was right through timing. */
    if (given.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  },

  async portal(key, customerId, _returnUrl) {
    /* Creem's portal has no return address of its own; it is a page the
       customer leaves when they are done. */
    const r = await call<{ customer_portal_link?: string }>(key, '/v1/customers/billing', {
      method: 'POST', body: JSON.stringify({ customer_id: customerId }),
    });
    if (!r.ok || !r.data?.customer_portal_link) {
      const error = r.error || 'Creem did not return a portal link.';
      return { ok: false, error, steps: remedy(error, r.status), url: '' };
    }
    return { ok: true, error: '', steps: [], url: r.data.customer_portal_link };
  },

  readEvent(rawBody) {
    let ev: {
      id?: string;
      eventType?: string;
      object?: {
        id?: string; request_id?: string; metadata?: Record<string, string>; order?: Txn;
        customer?: { id?: string; email?: string } | string; product?: { price?: number; currency?: string };
        last_transaction?: Txn; last_transaction_id?: string; status?: string;
        transaction?: { id?: string; amount?: number } | string; refund_amount?: number; amount?: number;
        checkout?: { id?: string } | string;
      };
    };
    try { ev = JSON.parse(rawBody); } catch { return null; }

    const o = ev.object ?? {};
    const customerId = (typeof o.customer === 'string' ? o.customer : o.customer?.id) || undefined;
    /*
     * Each payment of a subscription — the first and every renewal — is
     * `subscription.paid`, carrying the subscription with the metadata given
     * at checkout. `checkout.completed` for the same first payment is not
     * counted as a subscription payment, so nothing earned on it is counted
     * twice.
     */
    if (ev.eventType === 'subscription.paid') {
      const amount = o.last_transaction ? netOf(o.last_transaction) : Number(o.product?.price ?? 0);
      return {
        kind: 'paid', reference: String(o.metadata?.accountId || o.request_id || ''), sessionId: String(o.id ?? ''),
        eventId: String(ev.id ?? ''), amountCents: amount,
        currency: String(o.last_transaction?.currency ?? o.product?.currency ?? '').toUpperCase(),
        subscriptionPayment: amount > 0,
        customerId,
        /* Creem's subscription carries `last_transaction_id`, and only
           sometimes the expanded `last_transaction`. Reading the object alone
           stored no payment ref, so a refund — which names the transaction —
           never found the commission it should reverse (M-5). */
        paymentRef: String(o.last_transaction?.id || o.last_transaction_id || ''),
      };
    }
    /* A renewal that could not be charged. Creem retries it; until then the
       subscription is behind, not ended — `expired` follows if it never pays. */
    if (ev.eventType === 'subscription.past_due') {
      return {
        kind: 'failed', reference: String(o.metadata?.accountId || o.request_id || ''), sessionId: String(o.id ?? ''),
        eventId: String(ev.id ?? ''), customerId,
      };
    }
    /* A subscription that has ended: cancelled now, or at the end of a
       period already paid for (Creem sends `expired` then). A cancellation
       that only takes effect at the period's end arrives with status
       `scheduled_cancel`: the subscriber has paid up to that date, so it
       ends nothing yet — the event that ends it comes when the period does. */
    if (ev.eventType === 'subscription.canceled' && o.status === 'scheduled_cancel') {
      return { kind: 'other', reference: '', sessionId: String(o.id ?? ''), eventId: String(ev.id ?? ''), customerId };
    }
    if (ev.eventType === 'subscription.canceled' || ev.eventType === 'subscription.expired') {
      return {
        kind: 'cancelled', reference: String(o.metadata?.accountId || o.request_id || ''), sessionId: String(o.id ?? ''),
        eventId: String(ev.id ?? ''), customerId,
      };
    }
    const reference = String(o.request_id || o.metadata?.orderId || '');
    const sessionId = String(o.id ?? '');
    const type = String(ev.eventType ?? '');

    const kind: PaymentEvent['kind'] =
      type === 'checkout.completed' ? 'paid'
        : type === 'refund.created' ? 'refunded'
          : type === 'dispute.created' ? 'refunded'
            : 'other';

    /* Creem is the merchant of record and collects the buyer's address itself
       for tax purposes; it is not handed back on the checkout event in a shape
       this app can post a parcel to. So no shipping is claimed — the supplier
       path will say the address is missing, which is true, rather than posting
       to a half-read one. */
    /* A refund or dispute names the transaction it reverses (M-5); a
       commission is matched on that, and on nothing looser. */
    const txn = typeof o.transaction === 'string' ? o.transaction : o.transaction?.id ?? '';
    const reversal = type === 'refund.created' || type === 'dispute.created'
      ? {
        why: type === 'refund.created' ? 'refund' as const : 'dispute' as const,
        ofCents: Number((typeof o.transaction === 'object' ? o.transaction?.amount : undefined) ?? o.order?.amount ?? 0),
        reversedCents: Number(o.refund_amount ?? o.amount ?? (typeof o.transaction === 'object' ? o.transaction?.amount : undefined) ?? 0),
        invoiceRef: '',
        /* Named so a refunded credit purchase is found: a checkout.completed
           event carries no transaction id to have stored (lib/credit.ts). */
        checkoutRef: String((typeof o.checkout === 'string' ? o.checkout : o.checkout?.id) ?? ''),
      }
      : undefined;
    return {
      kind, reference, sessionId, eventId: String(ev.id ?? ''), customerId,
      ...(reversal ? { reversal, paymentRef: txn } : {}),
      amountCents: typeof o.order?.amount === 'number' || typeof o.order?.amount_paid === 'number' ? netOf(o.order!) : undefined,
      currency: o.order?.currency ? String(o.order.currency).toUpperCase() : undefined,
    };
  },
};
