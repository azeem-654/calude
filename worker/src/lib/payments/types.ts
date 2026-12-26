/**
 * One shape for every payment processor this app can charge through.
 *
 * ── Why an interface rather than an `if (provider === 'stripe')` ──
 *
 * Two processors is where a branch looks cheapest and is already wrong: the
 * branches spread. Creating a checkout, verifying a key, checking a webhook
 * signature and reading an event are four places that would each need one, in
 * two files, and the fifth is the one somebody forgets. Behind this interface a
 * new processor is a file, and every caller keeps working by construction.
 *
 * ── What the interface deliberately does not hide ──
 *
 * Processors differ in ways a customer has to know about, and papering over
 * them produces a screen that lies. Creem is a merchant of record and sells in
 * EUR or USD only; Stripe is a gateway and sells in most currencies. So
 * `currencies` is part of the contract, and the caller refuses an order in a
 * currency the connected processor cannot take, by name, before anybody clicks
 * a dead link.
 */

/** Every processor's answer to "did that work", with steps when it did not. */
export interface Outcome {
  ok: boolean;
  error: string;
  /** What to do about it, in order. Empty when there is nothing useful to say. */
  steps: string[];
}

export interface Connected extends Outcome {
  /** What the processor calls this account, for the screen to show back. */
  name: string;
  /** 'live' or 'test'. Getting this wrong costs somebody a real charge. */
  mode: 'live' | 'test';
  /** False when the account exists but cannot yet take money. */
  chargesEnabled: boolean;
}

export interface CheckoutRequest {
  /** Our own order id. Comes back on the webhook, and is how it is matched. */
  reference: string;
  /** Minor units — pence, cents. Never a float. */
  amountCents: number;
  currency: string;
  /** What the buyer sees they are paying for. */
  description: string;
  email: string;
  successUrl: string;
  cancelUrl: string;
  /** True when the order contains something that has to be posted. */
  needsShipping: boolean;
}

/**
 * A recurring charge — what this app bills its own subscribers with.
 *
 * Separate from CheckoutRequest because the two are genuinely different
 * purchases, not one with a flag: a subscription needs an interval, cannot use
 * Creem's `custom_price` (which is one-time only), and on Stripe is a different
 * checkout mode. Folding them together would mean every caller passing a
 * `recurring: false` that most of them do not mean.
 */
export interface SubscriptionRequest {
  /** Our own reference — the workspace being billed. */
  reference: string;
  /** What the plan is called, as the subscriber will see it. */
  planName: string;
  amountCents: number;
  currency: string;
  email: string;
  successUrl: string;
  cancelUrl: string;
  /** How often `amountCents` is charged. Monthly when absent. */
  interval?: 'month' | 'year';
}

/** One plan at one price and interval — what a recurring product is. */
export type PlanSpec = Pick<SubscriptionRequest, 'planName' | 'amountCents' | 'currency' | 'interval'>;

export interface PlanProduct extends Outcome {
  /** The processor's id for it. Never shown to a customer. */
  productId: string;
  /** True when it was made just now; false when it already existed. */
  created: boolean;
}

export interface CheckoutResult extends Outcome {
  /** Where to send the buyer. */
  url: string;
  /** The processor's own id for the session, stored against the order. */
  sessionId: string;
  /** How long the link lasts, in the customer's words. Processors differ. */
  expiresNote: string;
}

/** What a webhook turned out to be, once its signature checked out. */
export interface PaymentEvent {
  /** 'paid' is the only one that moves money in this app's model.
   *  'cancelled' is a subscription ending — no money moves, but what it paid
   *  for stops. One-time checkouts never produce it. */
  kind: 'paid' | 'failed' | 'refunded' | 'cancelled' | 'other';
  /** Our order id, when the processor gave it back. */
  reference: string;
  /** The processor's session id, as a fallback way to find the order. */
  sessionId: string;
  /** The processor's own id for this event — what anything counted per
   *  payment (an affiliate commission) is keyed on, so a retry counts once. */
  eventId?: string;
  /** True when the event is about one checkout session (Stripe
   *  `checkout.session.*`) rather than a subscription's invoices. A failure
   *  of one fails that session's order only — never a subscription's status. */
  checkout?: boolean;
  /** Money that actually moved on this event, in minor units, when the
   *  processor says. */
  amountCents?: number;
  currency?: string;
  /** The processor's id for the payer (Stripe `cus_…`, Creem `cust_…`),
   *  when the event names one — what a billing portal is opened for. */
  customerId?: string;
  /** True for one payment of a subscription — the first and every renewal.
   *  A subscription checkout completing is *not* one: on Stripe its first
   *  invoice arrives as its own event, and counting both would pay twice. */
  subscriptionPayment?: boolean;
  /** The processor's id for the money itself (a Stripe payment intent) —
   *  stored when a payment lands, so a later refund or dispute finds the
   *  payment it reverses even when it carries none of our metadata (M-5). */
  paymentRef?: string;
  /** A refund or a dispute of an earlier payment: how much of how much, and
   *  the invoice it was for when the processor says. */
  reversal?: {
    why: 'refund' | 'dispute'; reversedCents: number; ofCents: number; invoiceRef: string;
    /** The processor's id for the checkout it was paid through, when the event names it (Creem). */
    checkoutRef?: string;
  };
  /** The delivery address, when the processor collected one. */
  shipping?: {
    name: string; line1: string; line2: string; city: string;
    state: string; postcode: string; country: string; phone: string;
  };
}

export interface PaymentProvider {
  readonly id: string;
  /** What a customer calls it. */
  readonly label: string;
  /** ISO codes this processor will take, uppercase. Empty means "most". */
  readonly currencies: string[];
  /** Where the key is found, said once, for the screen and for errors. */
  readonly keyHint: string;
  /** Refuses an obviously wrong key before the network sees it. */
  validateKey(key: string): string;
  /** Live or sandbox, from the key alone — no network call, so a screen can
   *  say it every time it loads. A customer left in test mode takes no real
   *  money, and finds out from a bank statement that never arrives. */
  modeOf(key: string): 'live' | 'test';
  /** Reads the account. Must not create anything — pressing Test twice should
   *  leave no trace in the customer's dashboard. */
  verify(key: string): Promise<Connected>;
  /** A link a buyer can pay through, once. */
  checkout(key: string, req: CheckoutRequest, ctx: ProviderContext): Promise<CheckoutResult>;
  /** A link somebody can start a subscription through. */
  subscribe(key: string, req: SubscriptionRequest, ctx: ProviderContext): Promise<CheckoutResult>;
  /**
   * Make sure the plan exists at the processor, ahead of the first sale — for
   * a processor where a checkout must name a product made beforehand (Creem).
   * Absent where every checkout carries its own price (Stripe's `price_data`):
   * there is nothing to make.
   */
  ensurePlan?(key: string, req: PlanSpec, ctx: ProviderContext): Promise<PlanProduct>;
  /** True only when the body genuinely came from this processor. */
  verifySignature(secret: string, rawBody: string, headers: Headers): Promise<boolean>;
  /** What the (already verified) body means. */
  readEvent(rawBody: string): PaymentEvent | null;
  /** A link where the payer named by `customerId` manages their own
   *  subscription — card, invoices, cancelling — on the processor's page. */
  portal(key: string, customerId: string, returnUrl: string): Promise<Outcome & { url: string }>;
}

/**
 * Per-workspace state a processor may need to keep between calls.
 *
 * Creem needs one: a checkout must name a product that already exists, so the
 * workspace's reusable "order" product id is remembered rather than a new
 * product being created for every order — which would fill the customer's Creem
 * catalogue with one entry per sale. Stripe needs nothing and ignores it.
 */
export interface ProviderContext {
  /**
   * Whatever the provider stored last time, or ''.
   *
   * Opaque to everything except the provider that wrote it. Creem keeps JSON
   * here — one product id for orders and one per subscription plan — because a
   * checkout must name a product and creating a fresh one per charge would fill
   * the account's catalogue. Stripe writes nothing.
   */
  providerRef: string;
  /** Called when the provider has something new worth remembering. */
  remember(ref: string): Promise<void>;
  /** The trading name, for anything the processor shows a buyer. */
  companyName: string;
}
