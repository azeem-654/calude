/**
 * Reads one marketplace listing's public page: is it live, what price does it show, is it in stock.
 *
 * Only addresses on a fixed list of marketplace sites are fetched (MARKETS), and every redirect hop
 * is checked against the same list, so a listing address cannot be used to make the Worker fetch
 * anything else. Nothing signs in: what a visitor sees is what is read, from the page's own product
 * data (schema.org JSON-LD, then Open Graph / product meta tags, then itemprop markup).
 *
 * Marketplaces often refuse automatic reads (Amazon especially). That is recorded as `refused`, in
 * those words, never as "gone" and never with a guessed price: "Nothing pretends to work".
 */
import type { Env } from './db';

/** The sites a listing may be on, by registrable domain, with the name shown for them. */
export const MARKETS: { id: string; name: string; domains: string[] }[] = [
  { id: 'amazon', name: 'Amazon', domains: ['amazon.com', 'amazon.co.uk', 'amazon.de', 'amazon.fr', 'amazon.it', 'amazon.es', 'amazon.ca', 'amazon.com.au', 'amazon.in', 'amazon.ae', 'amazon.sa', 'amazon.nl'] },
  { id: 'ebay', name: 'eBay', domains: ['ebay.com', 'ebay.co.uk', 'ebay.de', 'ebay.fr', 'ebay.it', 'ebay.es', 'ebay.ca', 'ebay.com.au'] },
  { id: 'etsy', name: 'Etsy', domains: ['etsy.com'] },
  { id: 'walmart', name: 'Walmart', domains: ['walmart.com', 'walmart.ca'] },
  { id: 'autotrader', name: 'AutoTrader', domains: ['autotrader.co.uk', 'autotrader.com'] },
  { id: 'gumtree', name: 'Gumtree', domains: ['gumtree.com', 'gumtree.com.au'] },
  { id: 'daraz', name: 'Daraz', domains: ['daraz.pk', 'daraz.com.bd', 'daraz.lk'] },
  { id: 'olx', name: 'OLX', domains: ['olx.com.pk', 'olx.in'] },
  { id: 'pakwheels', name: 'PakWheels', domains: ['pakwheels.com'] },
  { id: 'noon', name: 'noon', domains: ['noon.com'] },
  { id: 'aliexpress', name: 'AliExpress', domains: ['aliexpress.com'] },
  { id: 'shopify', name: 'Shop app', domains: ['shop.app'] },
];

/** The marketplace an address is on, or null when it is not one we read. https only. */
export function marketOf(raw: string): { id: string; name: string; url: URL } | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  for (const m of MARKETS) if (m.domains.some(d => host === d || host.endsWith(`.${d}`))) return { id: m.id, name: m.name, url: u };
  return null;
}

export type ListingStatus = 'live' | 'price_changed' | 'out_of_stock' | 'gone' | 'refused' | 'unreadable';
export interface CheckResult { status: ListingStatus; title: string; priceCents: number | null; currency: string; availability: string; note: string }

const MAX_BYTES = 1_500_000;
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const meta = (html: string, prop: string): string => {
  const a = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html);
  const b = a ?? new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name|itemprop)=["']${prop}["']`, 'i').exec(html);
  return b ? decode(b[1]) : '';
};
const cents = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

/** The first schema.org Product in the page's JSON-LD, with its first offer. */
function productLd(html: string): { name?: string; price?: number | null; currency?: string; availability?: string } | null {
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    let v: unknown;
    try { v = JSON.parse(m[1].trim()); } catch { continue; }
    const stack: unknown[] = [v];
    while (stack.length) {
      const x = stack.pop();
      if (!x || typeof x !== 'object') continue;
      if (Array.isArray(x)) { stack.push(...x); continue; }
      const o = x as Record<string, unknown>;
      if (o['@graph']) stack.push(o['@graph']);
      const t = o['@type'];
      if (t === 'Product' || t === 'Vehicle' || t === 'Car' || (Array.isArray(t) && t.some(y => y === 'Product' || y === 'Vehicle' || y === 'Car'))) {
        const off = Array.isArray(o.offers) ? o.offers[0] : o.offers;
        const of = (off && typeof off === 'object' ? off : {}) as Record<string, unknown>;
        return {
          name: typeof o.name === 'string' ? decode(o.name) : undefined,
          price: cents(of.price ?? of.lowPrice),
          currency: typeof of.priceCurrency === 'string' ? of.priceCurrency : undefined,
          availability: typeof of.availability === 'string' ? of.availability.replace(/^https?:\/\/schema\.org\//i, '') : undefined,
        };
      }
    }
  }
  return null;
}

/** Fetches the page, following at most three redirects, each one checked against MARKETS. */
async function fetchPage(url: URL): Promise<{ status: number; html: string } | { refused: string }> {
  let at = url;
  for (let hop = 0; hop < 4; hop++) {
    const r = await fetch(at.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
      /* a plain client name: no customer's details go to the marketplace */
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ListingMonitor/1.0)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en' },
    });
    if (r.status >= 300 && r.status < 400) {
      const next = r.headers.get('location');
      const n = next ? marketOf(new URL(next, at).toString()) : null;
      if (!n) return { refused: 'The page sent us to another site, so it was not followed.' };
      at = n.url;
      continue;
    }
    const reader = r.body?.getReader();
    let html = '', got = 0;
    if (reader) {
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.byteLength;
        html += dec.decode(value, { stream: true });
        if (got > MAX_BYTES) { await reader.cancel(); break; }
      }
    }
    return { status: r.status, html };
  }
  return { refused: 'Too many redirects.' };
}

export async function checkListing(rawUrl: string, myPriceCents: number): Promise<CheckResult> {
  const m = marketOf(rawUrl);
  const none = { title: '', priceCents: null, currency: '', availability: '' };
  if (!m) return { ...none, status: 'unreadable', note: 'That address is not on a marketplace we read.' };
  let page: Awaited<ReturnType<typeof fetchPage>>;
  try { page = await fetchPage(m.url); } catch { return { ...none, status: 'unreadable', note: `${m.name} did not answer in time.` }; }
  if ('refused' in page) return { ...none, status: 'refused', note: page.refused };
  const { status, html } = page;
  if (status === 404 || status === 410) return { ...none, status: 'gone', note: `${m.name} says this listing no longer exists (${status}).` };
  if (status === 403 || status === 429 || status === 503 || /captcha|robot check|are you a human|unusual traffic|access denied/i.test(html.slice(0, 20000))) {
    return { ...none, status: 'refused', note: `${m.name} refused an automatic read just now, so nothing is known from today.` };
  }
  if (status >= 400) return { ...none, status: 'unreadable', note: `${m.name} answered ${status}.` };

  const ld = productLd(html);
  const title = (ld?.name || meta(html, 'og:title') || decode(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '')).slice(0, 200);
  const priceCents = ld?.price ?? cents(meta(html, 'product:price:amount') || meta(html, 'og:price:amount') || meta(html, 'price'));
  const currency = (ld?.currency || meta(html, 'product:price:currency') || meta(html, 'og:price:currency') || meta(html, 'priceCurrency')).slice(0, 8).toUpperCase();
  const availability = (ld?.availability || meta(html, 'product:availability') || meta(html, 'og:availability')).slice(0, 40);
  if (!title && priceCents === null) return { ...none, status: 'unreadable', note: `The ${m.name} page had no product details we could read.` };
  if (/outofstock|out of stock|soldout|sold out|discontinued/i.test(availability)) {
    return { status: 'out_of_stock', title, priceCents, currency, availability, note: `Live on ${m.name}, but showing as out of stock.` };
  }
  if (myPriceCents > 0 && priceCents !== null && priceCents !== myPriceCents) {
    const f = (c: number) => (c / 100).toFixed(2);
    return { status: 'price_changed', title, priceCents, currency, availability, note: `The page shows ${f(priceCents)}${currency ? ` ${currency}` : ''}; you set ${f(myPriceCents)}.` };
  }
  return { status: 'live', title, priceCents, currency, availability, note: priceCents !== null ? `Live on ${m.name}.` : `Live on ${m.name}; the page shows no price we could read.` };
}

/** Checks one stored listing and records it (row and history). */
export async function checkAndRecord(env: Env, row: { id: string; account_id: string; url: string; my_price_cents: number }): Promise<CheckResult> {
  const r = await checkListing(row.url, row.my_price_cents);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`UPDATE crm_market_listings SET status = ?, seen_title = CASE WHEN ? <> '' THEN ? ELSE seen_title END, seen_price_cents = ?, seen_currency = ?, availability = ?, note = ?, checked_at = ?, updated_at = ? WHERE id = ? AND account_id = ?`)
      .bind(r.status, r.title, r.title, r.priceCents, r.currency, r.availability, r.note, now, now, row.id, row.account_id),
    env.DB.prepare('INSERT INTO crm_market_checks (listing_id, account_id, at, status, price_cents) VALUES (?, ?, ?, ?, ?)').bind(row.id, row.account_id, now, r.status, r.priceCents),
    env.DB.prepare('DELETE FROM crm_market_checks WHERE listing_id = ? AND id NOT IN (SELECT id FROM crm_market_checks WHERE listing_id = ? ORDER BY at DESC LIMIT 60)').bind(row.id, row.id),
  ]);
  return r;
}

/**
 * The cron's share: listings not checked for 20 hours, oldest first, 24 a tick, four at a time.
 * Never throws (a marketplace being slow must not hold up the tick behind it).
 */
export async function runMarketChecks(env: Env): Promise<{ checked: number; notes: string[] }> {
  const since = new Date(Date.now() - 20 * 3600_000).toISOString();
  const rows = (await env.DB.prepare(`SELECT id, account_id, url, my_price_cents FROM crm_market_listings WHERE checked_at IS NULL OR checked_at < ? ORDER BY checked_at IS NOT NULL, checked_at LIMIT 24`)
    .bind(since).all<{ id: string; account_id: string; url: string; my_price_cents: number }>().catch(() => ({ results: [] }))).results ?? [];
  let checked = 0;
  const notes: string[] = [];
  for (let i = 0; i < rows.length; i += 4) {
    await Promise.all(rows.slice(i, i + 4).map(r => checkAndRecord(env, r).then(() => { checked++; }).catch(e => { notes.push(String(e).slice(0, 80)); })));
  }
  return { checked, notes };
}
