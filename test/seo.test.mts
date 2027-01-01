/** The written pages (worker/src/lib/seo) as a crawler reads them. `npm run test:seo` */
import { existsSync, readFileSync } from 'node:fs';
import { CREDIT, PLAN_DEFS, SOLD_PLANS, creditMoney, plansOnSale } from '../worker/src/lib/allowances';
import { HERO, HOME_FAQ, PROMISES, STEPS } from '../worker/src/lib/finderWords';
import { FINDER_STYLE, HOUSE_STYLE, houseFacts } from '../worker/src/lib/houseKnowledge';
import { SEO_PAGES } from '../worker/src/lib/seo/content';
import { FINDER_CTA, GUIDE_GROUPS, bookingFirstPaint, esc, homeFirstPaint, homeJsonLd, pricingFirstPaint, seoHtml, seoLastmod } from '../worker/src/lib/seo/render';
import { SEO_HUBS, SEO_PATHS } from '../worker/src/lib/seoPaths';
import { FINDER_RELEASED, PUBLIC_HEADS, brandNameFree, headFor, isAppOnlyPath, isKnownPublicPath } from '../worker/src/lib/publicPages';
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

/* The client finder's versions (publicPages.ts FINDER_RELEASED): written ahead, served on testing, and on live only with the release. */
const fin = (p: string) => seoHtml(p, true) ?? '', home = homeFirstPaint(true), prices = pricingFirstPaint(true);
ok('the Worker and the app agree on whether the client finder is released', FINDER_RELEASED === !/^\s*'client-finder',/m.test(readFileSync('src/services/features.ts', 'utf8')), FINDER_RELEASED);
ok('the client finder is not released before pay as you go', !FINDER_RELEASED || !/^\s*'payg',/m.test(readFileSync('src/services/features.ts', 'utf8')));
ok('its pages have heads of their own that fit a search result', ['/', '/pricing'].every(p => { const h = headFor(p, true)!; return h.title !== PUBLIC_HEADS[p].title && h.title.length >= 30 && h.title.length <= 68 && h.description.length >= 100 && h.description.length <= 170; }), ['/', '/pricing'].map(p => { const h = headFor(p, true)!; return [h.title.length, h.description.length]; }));
ok('the other pages keep theirs', headFor('/privacy', true) === headFor('/privacy', false) && headFor('/nope', true) === null);
ok('its home page is readable with no script, in the page’s own words', (home.match(/<h1>/g) ?? []).length === 1 && [HERO.lead, ...STEPS.map(s => s.text), ...PROMISES.map(p => p[1]), ...HOME_FAQ.map(f => f.a)].every(t => home.includes(esc(t))));
ok('its prices are the plan table’s', prices.includes(`${creditMoney(CREDIT.email)} an email sent`) && plansOnSale(PLAN_DEFS, true).filter(p => p.kind === 'self').every(p => prices.includes(p.name) && prices.includes((p.monthlyCents / 100).toLocaleString('en-US'))) && !/Advanced|Scale/.test(prices), prices.length);
ok('it offers nothing that is hidden', !/social post|blog|funnel|video|white.label|shop|AI Autopilot|\bworkspace/i.test(words(home.split('<h2>Guides')[0]) + words(prices) + FINDER_CTA), (words(home.split('<h2>Guides')[0]) + words(prices) + FINDER_CTA).match(/social post|blog|funnel|video|white.label|shop|AI Autopilot|\bworkspace/gi));
ok('its structured data is readable, with the price of an email', (() => { const d = JSON.parse(homeJsonLd(true).replace(/<[^>]+>/g, '')); const o = d['@graph'].find((x: { offers?: unknown }) => x.offers).offers; return o.length === 3 && o[0].price === (CREDIT.email / 100).toFixed(2) && !/aggregateRating|"review"/i.test(homeJsonLd(true)); })());
ok('the guides take its look and menu, and keep their words', SEO_PATHS.every(p => fin(p).includes('color-scheme:light') && !fin(p).includes('color-scheme:dark') && !/<header[\s\S]*?href="\/features"[\s\S]*?<\/header>/.test(fin(p))) && words(fin('/guides/cold-email-rules-uk').split('<article>')[1].split('</article>')[0]) === words(html('/guides/cold-email-rules-uk').split('<article>')[1].split('</article>')[0]));
ok('live is as it was', FINDER_RELEASED || (html('/guides').includes('color-scheme:dark') && homeFirstPaint().includes('Describe the outcome')));
const facts = await houseFacts({ APP_ORIGIN: 'https://testing.protectedcentral.com' } as never), old = await houseFacts({ APP_ORIGIN: 'https://app.protectedcentral.com' } as never);
ok('the help assistant on testing knows the client finder, and no other product', facts.includes(STEPS[0].text) && facts.includes(creditMoney(CREDIT.email)) && !/AI Prospecting|pipeline board|WordPress|Advanced|Scale —/.test(facts) && FINDER_STYLE !== HOUSE_STYLE && !/funnels/.test(FINDER_STYLE), facts.match(/AI Prospecting|pipeline board|WordPress|Advanced|Scale —/g));
ok('the help assistant on live knows what live has', FINDER_RELEASED || (old.includes('AI Prospecting') && !/\$0\.04/.test(old)));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
