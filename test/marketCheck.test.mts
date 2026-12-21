/** lib/marketCheck.ts: reading a listing's public page, with a stand-in fetch (no network). */
import { checkListing, marketOf } from '../worker/src/lib/marketCheck.ts';
const pages: Record<string, { status: number; html: string; loc?: string }> = {
  'https://www.etsy.com/listing/1': { status: 200, html: `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Oak &amp; walnut board","offers":{"@type":"Offer","price":"45.00","priceCurrency":"GBP","availability":"https://schema.org/InStock"}}</script></head></html>` },
  'https://www.ebay.co.uk/itm/2': { status: 200, html: `<meta property="og:title" content="Blue kettle"><meta property="product:price:amount" content="19.99"><meta property="product:price:currency" content="GBP">` },
  'https://www.amazon.co.uk/dp/3': { status: 200, html: `<script type="application/ld+json">[{"@graph":[{"@type":"Product","name":"Lamp","offers":[{"price":12,"priceCurrency":"GBP","availability":"http://schema.org/OutOfStock"}]}]}]</script>` },
  'https://www.amazon.com/dp/4': { status: 503, html: 'Robot Check' },
  'https://www.ebay.com/itm/5': { status: 301, html: '', loc: 'https://evil.example/' },
  'https://www.ebay.com/itm/6': { status: 301, html: '', loc: '/itm/7' },
  'https://www.ebay.com/itm/7': { status: 200, html: '<title>Moved item</title><meta itemprop="price" content="5.50">' },
};
globalThis.fetch = (async (u: string) => { const p = pages[u] ?? { status: 404, html: '' }; return new Response(p.html, { status: p.status, headers: p.loc ? { location: p.loc } : {} }); }) as typeof fetch;
let bad = 0; const ok = (n: string, c: boolean, d = '') => { if (!c) bad++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' — ' + d}`); };
let r = await checkListing('https://www.etsy.com/listing/1', 4500); ok('JSON-LD product, price matches → live', r.status === 'live' && r.priceCents === 4500 && r.title === 'Oak & walnut board' && r.currency === 'GBP', JSON.stringify(r));
r = await checkListing('https://www.ebay.co.uk/itm/2', 2500); ok('meta tags; price differs → price_changed', r.status === 'price_changed' && r.priceCents === 1999, JSON.stringify(r));
r = await checkListing('https://www.amazon.co.uk/dp/3', 0); ok('@graph, offers array, out of stock', r.status === 'out_of_stock' && r.priceCents === 1200, JSON.stringify(r));
r = await checkListing('https://www.amazon.com/dp/4', 0); ok('robot check → refused, no price', r.status === 'refused' && r.priceCents === null, JSON.stringify(r));
r = await checkListing('https://www.ebay.com/itm/5', 0); ok('redirect off the list is not followed', r.status === 'refused', JSON.stringify(r));
r = await checkListing('https://www.ebay.com/itm/6', 0); ok('redirect on the same site is followed', r.status === 'live' && r.priceCents === 550, JSON.stringify(r));
r = await checkListing('https://www.ebay.com/itm/404', 0); ok('404 → gone', r.status === 'gone', JSON.stringify(r));
ok('http refused', marketOf('http://www.ebay.com/itm/1') === null);
ok('look-alike host refused', marketOf('https://ebay.com.evil.example/itm/1') === null && marketOf('https://notebay.com/itm/1') === null);
ok('sub-domain accepted', marketOf('https://m.ebay.co.uk/itm/1')?.id === 'ebay');
console.log(bad ? `${bad} failed` : 'all passed');
if (bad) process.exit(1);
