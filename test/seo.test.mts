/** The written pages (worker/src/lib/seo) as a crawler reads them. `npm run test:seo` */
import { existsSync, readFileSync } from 'node:fs';
import { SOLD_PLANS } from '../worker/src/lib/allowances';
import { SEO_PAGES } from '../worker/src/lib/seo/content';
import { GUIDE_GROUPS, bookingFirstPaint, homeFirstPaint, homeJsonLd, pricingFirstPaint, seoHtml, seoLastmod } from '../worker/src/lib/seo/render';
import { SEO_HUBS, SEO_PATHS } from '../worker/src/lib/seoPaths';
import { brandNameFree, headFor, isAppOnlyPath, isKnownPublicPath } from '../worker/src/lib/publicPages';
import { robotsTxt, sitemapXml } from '../worker/src/lib/industryPages';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d)}`}`); };
const html = (p: string) => seoHtml(p) ?? '';
const words = (h: string) => h.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ');

ok('the address list and the content agree', JSON.stringify([...SEO_HUBS, ...SEO_PAGES.map(p => p.path)].sort()) === JSON.stringify([...SEO_PATHS].sort()));
ok('every page is drawn, once, with one h1', SEO_PATHS.every(p => (html(p).match(/<h1>/g) ?? []).length === 1));
ok('an address that is not one is not', seoHtml('/guides/nope') === null && !isKnownPublicPath('/guides/nope', 'protectedcentral.com'));
const heads = SEO_PATHS.map(p => ({ p, t: /<title>(.*?)<\/title>/.exec(html(p))![1], d: /name="description" content="(.*?)"/.exec(html(p))![1] }));
ok('titles and descriptions are all different', new Set(heads.map(h => h.t)).size === heads.length && new Set(heads.map(h => h.d)).size === heads.length);
ok('titles fit a search result', heads.every(h => h.t.length >= 30 && h.t.length <= 68), heads.filter(h => h.t.length > 68));
ok('descriptions fit one', heads.every(h => h.d.length >= 100 && h.d.length <= 170), heads.filter(h => h.d.length > 170 || h.d.length < 100));
ok('each names its own address as canonical', SEO_PATHS.every(p => html(p).includes(`<link rel="canonical" href="https://protectedcentral.com${p}">`)));
const dead = SEO_PATHS.flatMap(p => [...html(p).matchAll(/href="(\/[^"#]*)"/g)].map(m => m[1]).filter(l => !isKnownPublicPath(l, 'protectedcentral.com')).map(l => `${p} → ${l}`));
ok('no link leads to a page the live site does not have', dead.length === 0, dead);
const pics = SEO_PATHS.flatMap(p => [...html(p).matchAll(/src="(\/[^"]+)"/g)].map(m => m[1])).filter(s => !existsSync(`public${s}`));
ok('every picture exists, and the share picture', pics.length === 0 && existsSync('public/site/og.jpg'), pics);
ok('structured data is readable', SEO_PATHS.every(p => [...html(p).matchAll(/ld\+json">([\s\S]*?)<\/script>/g)].every(m => { try { JSON.parse(m[1]); return true; } catch { return false; } })) && /SoftwareApplication/.test(homeJsonLd()));
ok('no rating, review or customer count is claimed', !/aggregateRating|"review"/i.test(homeJsonLd() + SEO_PATHS.map(html).join('')));
ok('no markup is left unread', SEO_PATHS.every(p => !/\*\*|\]\(/.test(words(html(p).replace(/<pre>[\s\S]*?<\/pre>/g, '')))));
ok('"Read next" names real pages', SEO_PAGES.every(p => p.next.length > 0 && p.next.every(x => x !== p.path && SEO_PATHS.includes(x))));
const grouped = GUIDE_GROUPS.flatMap(g => g.paths);
ok('every guide is in one group on the guides page', JSON.stringify([...grouped].sort()) === JSON.stringify(SEO_PAGES.filter(p => p.kind === 'guide').map(p => p.path).sort()), grouped);
/* Links in the words and under "Read next", not the menu or the foot. */
const inbound = (to: string) => SEO_PAGES.filter(p => p.path !== to && ((html(p.path).split('<main')[1] ?? '').split('</main>')[0]).includes(`href="${to}"`)).length;
ok('every written page is linked from two others', SEO_PAGES.every(p => inbound(p.path) >= 2), SEO_PAGES.map(p => [p.path, inbound(p.path)]).filter(x => (x[1] as number) < 2));
ok('a message to copy says once to fill it in', SEO_PAGES.filter(p => p.kind === 'guide' && p.blocks.some(b => 'copy' in b && !b.data)).every(p => html(p.path).split('Take out any line that is not true').length === 2));
ok('a partner code survives a written page', SEO_PATHS.every(p => html(p).includes('src="/site/partner.js"')) && ['pc_ref', '60 * 86400000', "action: 'click'"].every(x => readFileSync('public/site/partner.js', 'utf8').includes(x)));
/* docs/INCUBATOR.md: none of these may be offered on a public page. */
const ours = SEO_PAGES.filter(p => p.kind === 'feature').map(p => words(html(p.path))).join(' ') + words(homeFirstPaint()) + words(pricingFirstPaint());
ok('nothing in the incubator is offered', !/office mode|AI Shorts|online shop|WhatsApp|talk live/i.test(ours), ours.match(/office mode|AI Shorts|online shop|WhatsApp|talk live/gi));
ok('GoHighLevel is not named as a competitor (owner, 2026-12-26)', !/high\s?level/i.test([...SEO_PATHS.map(html), homeFirstPaint(), pricingFirstPaint(), homeJsonLd()].join('')));
ok('the home page is readable with no script', /<h1>/.test(homeFirstPaint()) && homeFirstPaint().includes('/features/ai-prospecting') && words(homeFirstPaint()).split(/\s+/).length > 150);
ok('the sitemap lists them with their dates', SEO_PATHS.every(p => sitemapXml(false, seoLastmod).includes(`<loc>https://protectedcentral.com${p}</loc><lastmod>20`)));
ok('no customer can take these names', !brandNameFree('guides') && !brandNameFree('features'));
ok('home and pricing have their own heads', !!headFor('/') && headFor('/')!.title !== headFor('/pricing')!.title);
ok('what the pricing description names is said for each plan', SOLD_PLANS().length > 1 && SOLD_PLANS().every(p => [p.limits.ai_requests, p.limits.prospects_found, p.limits.sub_accounts].every(v => v < 0 || pricingFirstPaint().includes(`${v.toLocaleString('en-US')} `))) && /AI credits/.test(headFor('/pricing')!.description) && /AI credits a month/.test(pricingFirstPaint()));
ok('the booking page has its own head and words', !!headFor('/book/strategy-call') && headFor('/book/strategy-call')!.title !== headFor('/')!.title && /<h1>/.test(bookingFirstPaint()) && words(bookingFirstPaint()).split(/\s+/).length > 40);
ok('a crawler may read what the booking page loads, and nothing else signed in', /Disallow: \/api\/\n/.test(robotsTxt()) && robotsTxt().includes('Allow: /api/strategy-call.php\n') && !/Allow: \/api\/(auth|admin|ai)/.test(robotsTxt()));
ok('customers’ pages on the app address stay findable; our screens do not', ['/s/a/b', '/book/x', '/shop/tees', '/f/form', '/a.js'].every(p => !isAppOnlyPath(p)) && ['/', '/login', '/contacts', '/appsumo'].every(isAppOnlyPath));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
