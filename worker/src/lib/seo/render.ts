/**
 * The written pages as finished HTML (content.ts holds the words), and the
 * words of the home and pricing pages for a reader that runs no script.
 *
 * Pure strings, no Worker globals, so `npm run test:seo` can read exactly what
 * a crawler reads. The look is the public site's own (Site/site.css: near-black
 * ground, lime accent, Inter) in one small inline sheet, because these pages
 * never load the app's bundle or its stylesheet.
 */
import { CREDIT, INCLUDED, PLAN_DEFS, SOLD_PLANS, TRIAL_LIMITS, creditMoney, isUnlimited, plansOnSale, type Limits } from '../allowances';
import { HERO, HOME_FAQ, PRICE_LINES, PROMISES, STEPS, agencyLines, paygLines, priceFaq, type QA } from '../finderWords';
import { SITE_ORIGIN } from '../industryPages';
import { FINDER_RELEASED } from '../publicPages';
import { SEO_PAGES, seoPageAt, type Block, type SeoPage } from './content';
import { seoPath } from '../seoPaths';

const APP = 'https://app.protectedcentral.com';
const NAME = 'Protected Central';
const OG_IMAGE = `${SITE_ORIGIN}/site/og.jpg`;

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** **bold**, `code` and [words](address), after everything else is escaped. */
export const inline = (s: string): string => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/\[([^\]]+)\]\((\/[^)\s]*|https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');

/** The plain words, for structured data. */
export const plain = (s: string): string => s.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

const ld = (data: unknown): string => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const ORG = { '@type': 'Organization', '@id': `${SITE_ORIGIN}/#organization`, name: NAME, url: `${SITE_ORIGIN}/`, logo: `${SITE_ORIGIN}/app-icons/icon-512.png` };

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

function block(b: Block): string {
  if ('h' in b) return `<h2 id="${slug(b.h)}">${inline(b.h)}</h2>`;
  if ('h3' in b) return `<h3>${inline(b.h3)}</h3>`;
  if ('p' in b) return `<p>${inline(b.p)}</p>`;
  if ('ul' in b) return `<ul>${b.ul.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`;
  if ('ol' in b) return `<ol>${b.ol.map(x => `<li>${inline(x)}</li>`).join('')}</ol>`;
  if ('table' in b) {
    const [head, ...rows] = b.table;
    return `<div class="tw" tabindex="0" role="region" aria-label="Table"><table><thead><tr>${head.map(c => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead><tbody>${
      rows.map(r => `<tr>${r.map((c, i) => (i ? `<td>${inline(c)}</td>` : `<th scope="row">${inline(c)}</th>`)).join('')}</tr>`).join('')
    }</tbody></table></div>${b.note ? `<p class="fine">${inline(b.note)}</p>` : ''}`;
  }
  if ('copy' in b) return `<figure class="copy"><figcaption>${inline(b.title)}</figcaption><pre>${esc(b.copy)}</pre></figure>`;
  if ('note' in b) return `<p class="fine">${inline(b.note)}</p>`;
  return `<figure class="shot"><img src="/site/clips/${b.clip}-poster.webp" alt="${esc(b.alt)}" width="1280" height="800" fetchpriority="high"><figcaption>${inline(b.cap)}</figcaption></figure>`;
}

/** The site's own near-black and lime, and the client finder's light (Finder/finder.css). */
const DARK = ':root{color-scheme:dark;--g:#04060a;--bar:rgba(4,6,10,.92);--ink:#f2f5f1;--s1:#d5ddd5;--s2:#c3cdc3;--s3:#b6c1b6;--m:#9aa79a;--a:#c8f24d;--on:#04060a;--btn:linear-gradient(135deg,#d6f96f,#c8f24d);--card:#0e1318;--edge:rgba(200,242,77,.35);--l:255 255 255}';
const LIGHT = ':root{color-scheme:light;--g:#fff;--bar:rgba(255,255,255,.94);--ink:#16201f;--s1:#33403e;--s2:#5a6664;--s3:#5a6664;--m:#5a6664;--a:#0c6b62;--on:#fff;--btn:#0c6b62;--card:#f5f7f7;--edge:#e3e8e7;--l:22 32 31}';
const CSS = `*{box-sizing:border-box}html{scroll-padding-top:76px;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--g);color:var(--ink);font:400 17px/1.7 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--a);text-underline-offset:3px}a:focus-visible,summary:focus-visible,.tw:focus-visible{outline:2px solid var(--a);outline-offset:3px;border-radius:4px}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;z-index:9;background:var(--a);color:var(--on);padding:8px 14px;border-radius:8px}
header.top{position:sticky;top:0;z-index:5;background:var(--bar);border-bottom:1px solid rgb(var(--l)/.1)}
.bar{max-width:1120px;margin:auto;padding:10px 20px;display:flex;align-items:center;gap:22px}
.brand{display:flex;align-items:center;gap:9px;font-weight:700;color:var(--ink);text-decoration:none;white-space:nowrap}.brand img{width:26px;height:26px}
.bar nav{display:flex;gap:20px;flex:1}.bar nav a{color:var(--s2);text-decoration:none;font-size:15px;padding:8px 0}.bar nav a:hover{color:var(--a)}
.btn{display:inline-block;background:var(--btn);color:var(--on);font-weight:700;text-decoration:none;border-radius:10px;padding:11px 18px;font-size:15px;line-height:1.3;white-space:nowrap}
.btn.line{background:none;color:var(--ink);box-shadow:inset 0 0 0 1px rgb(var(--l)/.22)}
main{max-width:760px;margin:auto;padding:38px 20px 70px}main.wide{max-width:1120px}
.crumb{font-size:14px;color:var(--m);margin:0 0 14px}.crumb a{color:var(--m)}
h1{font-size:clamp(30px,5.2vw,46px);line-height:1.14;letter-spacing:-.025em;margin:0 0 18px;font-weight:800;text-wrap:balance}
h2{font-size:clamp(22px,3vw,28px);line-height:1.25;letter-spacing:-.015em;margin:46px 0 12px;font-weight:750}
h3{font-size:19px;line-height:1.35;margin:0 0 6px}article>h3{margin:30px 0 8px}p{margin:0 0 16px}.lead{font-size:19px;line-height:1.62;color:var(--s1)}
ul,ol{margin:0 0 18px;padding-left:24px}li{margin:0 0 9px}li::marker{color:var(--a)}
.meta,.fine{font-size:14px;line-height:1.6;color:var(--m)}.meta{margin:0 0 22px}
code{font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:rgb(var(--l)/.09);padding:2px 5px;border-radius:5px;overflow-wrap:anywhere}
.tw{overflow-x:auto;margin:6px 0 12px;border:1px solid rgb(var(--l)/.13);border-radius:12px}
table{border-collapse:collapse;width:100%;font-size:15.5px;line-height:1.5}th,td{text-align:left;vertical-align:top;padding:11px 14px;border-top:1px solid rgb(var(--l)/.1);min-width:118px}
thead th{border-top:0;background:rgb(var(--l)/.06);font-weight:700}tbody th{font-weight:600;color:var(--s1)}
figure{margin:22px 0}figcaption{font-size:14px;color:var(--m)}.shot img{width:100%;height:auto;display:block;border-radius:14px;border:1px solid rgb(var(--l)/.13)}.shot figcaption{margin-top:8px}
.copy{border:1px solid rgb(var(--l)/.13);border-radius:12px;background:var(--card);overflow:hidden}.copy figcaption{padding:9px 16px;border-bottom:1px solid rgb(var(--l)/.1);font-weight:600}
.copy pre{margin:0;padding:14px 16px;font:15.5px/1.62 Inter,-apple-system,"Segoe UI",sans-serif;white-space:pre-wrap;overflow-wrap:anywhere}
details{border-top:1px solid rgb(var(--l)/.12);padding:14px 0}summary{cursor:pointer;font-weight:650}details p{margin:10px 0 0;color:var(--s1)}
.cta{margin:48px 0 0;padding:26px;border-radius:16px;background:var(--card);border:1px solid var(--edge)}.cta p{color:var(--s1)}.row{display:flex;flex-wrap:wrap;gap:12px}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:16px;margin:18px 0 0;padding:0;list-style:none}
.cards li{margin:0}.cards a{display:block;height:100%;padding:20px;border-radius:14px;background:var(--card);border:1px solid rgb(var(--l)/.12);color:var(--ink);text-decoration:none}.cards a:hover{border-color:var(--a)}.cards p{margin:0;font-size:15.5px;line-height:1.55;color:var(--s3)}
footer{border-top:1px solid rgb(var(--l)/.1);color:var(--m);font-size:14.5px}.foot{max-width:1120px;margin:auto;padding:30px 20px 46px;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:24px}
.foot b{display:block;color:var(--ink);margin-bottom:8px}.foot a{display:block;color:var(--s3);text-decoration:none;padding:5px 0}.foot a:hover{color:var(--a)}
@media(max-width:640px){body{font-size:16.5px}.bar{gap:12px;padding:9px 16px}.bar nav{gap:14px;justify-content:flex-end}.bar nav a{font-size:14px}.bar nav a.x,.brand span{display:none}.btn{padding:10px 14px;font-size:14px}main{padding:26px 16px 56px}}`;

const nav = (finder: boolean): string => `<a class="skip" href="#main">Skip to the content</a><header class="top"><div class="bar"><a class="brand" href="/" aria-label="${NAME}, home"><img src="/favicon.svg" alt="" width="26" height="26"><span>${NAME}</span></a><nav aria-label="Main">${finder ? '<a class="x" href="/#how">How it works</a><a href="/pricing">Pricing</a><a class="x" href="/#questions">Questions</a><a href="/guides">Guides</a>' : '<a href="/features">Features</a><a href="/guides">Guides</a><a href="/pricing">Pricing</a><a class="x" href="/security">Security</a>'}</nav><a class="btn" href="${APP}/signup">Start free</a></div></header>`;

const links = (kinds: SeoPage['kind'][]): string => SEO_PAGES.filter(p => kinds.includes(p.kind)).map(p => `<a href="${p.path}">${esc(short(p))}</a>`).join('');

/** What a page is called in a list of links: its heading, shortened where a list needs it. */
const SHORT: Record<string, string> = {
  '/features/ai-prospecting': 'AI Prospecting', '/features/ai-autopilot': 'AI Autopilot', '/features/email-campaigns': 'Email campaigns',
  '/features/booking-pages': 'Booking pages', '/features/white-label-crm': 'White-label CRM',
  '/compare/crm-and-lead-generation-tools': 'Explee alternatives',
  '/guides/uk-company-lists-with-contact-details': 'Free UK company lists',
  '/guides/find-businesses-without-a-website': 'Businesses without a website', '/guides/newly-registered-companies-uk': 'Newly registered UK companies',
  '/guides/cold-email-rules-uk': 'UK cold email rules', '/guides/introduction-email-to-property-managers': 'Emails to property managers',
  '/guides/check-before-ai-sends-email': 'Checking AI-written emails', '/guides/quote-follow-up-emails': 'Quote follow-up emails',
  '/guides/missed-appointment-messages': 'Missed appointment messages',
  '/guides/cold-email-rules-canada': 'Canadian cold email rules', '/guides/commercial-cleaning-introduction-email': 'Emails for cleaning companies',
  '/guides/subcontractor-introduction-email': 'Subcontractor introductions', '/guides/what-to-charge-for-white-label-crm': 'Pricing a white-label CRM',
  '/guides/cold-email-to-restaurants': 'Emails to restaurants', '/guides/introduction-email-to-real-estate-agents': 'Emails to real estate agents',
  '/guides/accountant-introduction-email': 'Emails for accountants', '/guides/catering-introduction-email-to-offices': 'Emails for caterers',
  '/guides/landscaping-introduction-email-to-hoa': 'Emails for landscapers', '/guides/hvac-maintenance-contract-email': 'HVAC contract emails',
  '/guides/vending-machine-introduction-email': 'Vending location emails', '/guides/find-new-businesses-us': 'New businesses in the US',
};
const short = (p: SeoPage): string => SHORT[p.path] ?? p.h1;

/** How the guides are sorted, on the guides page. `npm run test:seo` fails if one is in no group, or in two. */
export const GUIDE_GROUPS: { name: string; paths: string[] }[] = [
  { name: 'Find new customers', paths: ['/guides/find-businesses-without-a-website', '/guides/newly-registered-companies-uk', '/guides/uk-company-lists-with-contact-details', '/guides/find-new-businesses-us'] },
  { name: 'Introduction emails for your trade', paths: [
    '/guides/introduction-email-to-property-managers', '/guides/commercial-cleaning-introduction-email', '/guides/landscaping-introduction-email-to-hoa',
    '/guides/hvac-maintenance-contract-email', '/guides/subcontractor-introduction-email', '/guides/introduction-email-to-real-estate-agents',
    '/guides/cold-email-to-restaurants', '/guides/catering-introduction-email-to-offices', '/guides/vending-machine-introduction-email', '/guides/accountant-introduction-email'] },
  { name: 'Follow up', paths: ['/guides/quote-follow-up-emails', '/guides/missed-appointment-messages'] },
  { name: 'Rules and checks', paths: ['/guides/cold-email-rules-uk', '/guides/cold-email-rules-canada', '/guides/check-before-ai-sends-email'] },
  { name: 'For agencies', paths: ['/guides/what-to-charge-for-white-label-crm'] },
];
const at = (paths: string[]): SeoPage[] => paths.map(seoPageAt).filter((p): p is SeoPage => !!p);
/** The foot of every page: two or three from each group, then the full list. Nineteen links there read as noise on a phone. */
const FOOT_GUIDES = GUIDE_GROUPS.flatMap(g => g.paths.slice(0, g.paths.length > 3 ? 3 : 2));

const foot = (finder: boolean): string => `<footer><div class="foot">${finder ? '<div><b>Product</b><a href="/#how">How it works</a><a href="/pricing">Pricing</a><a href="/#questions">Questions</a></div>' : `<div><b>Features</b>${links(['feature', 'compare'])}</div>`}<div><b>Guides</b>${at(FOOT_GUIDES).map(p => `<a href="${p.path}">${esc(short(p))}</a>`).join('')}<a href="/guides">All guides</a></div><div><b>${NAME}</b><a href="/">Home</a><a href="/pricing">Pricing</a><a href="/changelog">What’s new</a><a href="/security">Security and privacy</a><a href="/privacy">Privacy policy</a><a href="/terms-of-service">Terms of service</a><a href="mailto:support@protectedcentral.com">support@protectedcentral.com</a></div></div></footer>`;

function shell(o: { path: string; title: string; description: string; type: 'article' | 'website'; data: unknown[]; main: string; wide?: boolean }, finder: boolean): string {
  const url = `${SITE_ORIGIN}${o.path}`;
  const t = `${o.title} | ${NAME}`;
  /* The brand is added only where the result still fits a search page. */
  const title = t.length <= 65 ? t : o.title;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(o.description)}"><link rel="canonical" href="${url}"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><meta name="theme-color" content="${finder ? '#ffffff' : '#04060a'}"><meta property="og:type" content="${o.type}"><meta property="og:site_name" content="${NAME}"><meta property="og:url" content="${url}"><meta property="og:title" content="${esc(o.title)}"><meta property="og:description" content="${esc(o.description)}"><meta property="og:image" content="${OG_IMAGE}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><style>${finder ? LIGHT : DARK}${CSS}</style>${o.data.map(ld).join('')}</head><body>${nav(finder)}<main id="main"${o.wide ? ' class="wide"' : ''}>${o.main}</main>${foot(finder)}<script src="/site/partner.js" defer></script></body></html>`;
}

const crumbs = (items: [string, string][]) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE_ORIGIN}${path}` })),
});

const card = (p: SeoPage): string => `<li><a href="${p.path}"><h3>${esc(short(p))}</h3><p>${esc(p.card)}</p></a></li>`;
const day = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

export const FINDER_CTA = `<section class="cta"><h2 style="margin-top:0">See who would buy from you</h2><p>Paste your website and see real businesses and an example email before you decide anything. Nothing is sent without your yes. 7 days free, no card.</p><div class="row"><a class="btn" href="${APP}/signup">Start free</a><a class="btn line" href="/pricing">See the prices</a></div></section>`;
const CTA = `<section class="cta"><h2 style="margin-top:0">Try it on your own business</h2><p>7 days free, no card. Describe what you want, read the plan, and approve it before anything is sent.</p><div class="row"><a class="btn" href="${APP}/signup">Start free</a><a class="btn line" href="/pricing">See the prices</a></div></section>`;

/** Said once, above the first message to copy: an example is only honest once it is true of the person sending it. */
const FILL_IN = '<p class="fine">Words in [brackets] are yours to fill in. Take out any line that is not true of your business.</p>';

function article(p: SeoPage, finder: boolean): string {
  const firstCopy = p.kind === 'guide' ? p.blocks.findIndex(b => 'copy' in b && !b.data) : -1;
  const hub: [string, string] = p.kind === 'guide' ? ['Guides', '/guides'] : ['Features', '/features'];
  const next = p.next.map(seoPageAt).filter((x): x is SeoPage => !!x);
  const main = `<nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="${hub[1]}">${hub[0]}</a></nav><article><h1>${esc(p.h1)}</h1>${
    p.intro.map((x, i) => `<p${i ? '' : ' class="lead"'}>${inline(x)}</p>`).join('')
  }<p class="meta">By ${NAME}. Updated <time datetime="${p.updated}">${day(p.updated)}</time>.</p>${p.blocks.map((b, i) => (i === firstCopy ? FILL_IN : '') + block(b)).join('')}${
    p.faq?.length ? `<h2 id="questions">Questions</h2>${p.faq.map(f => `<details><summary>${esc(f.q)}</summary><p>${inline(f.a)}</p></details>`).join('')}` : ''
  }${p.sources?.length ? `<h2 id="sources">Sources</h2><ul>${p.sources.map(s => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a></li>`).join('')}</ul>` : ''}</article>${finder ? FINDER_CTA : CTA}<h2>Read next</h2><ul class="cards">${next.map(card).join('')}</ul>`;
  const url = `${SITE_ORIGIN}${p.path}`;
  const data: unknown[] = [crumbs([['Home', '/'], hub, [short(p), p.path]])];
  if (p.kind === 'guide') {
    data.push({
      '@context': 'https://schema.org', '@type': 'Article', headline: p.h1, description: p.description, image: OG_IMAGE,
      datePublished: p.published, dateModified: p.updated, author: ORG, publisher: ORG, mainEntityOfPage: url,
    });
  } else data.push({ '@context': 'https://schema.org', '@type': 'WebPage', '@id': `${url}#page`, url, name: p.title, description: p.description, dateModified: p.updated, publisher: ORG, about: { '@id': `${SITE_ORIGIN}/#software` } });
  return shell({ path: p.path, title: p.title, description: p.description, type: p.kind === 'guide' ? 'article' : 'website', data, main }, finder);
}

export const HUBS = {
  '/features': {
    title: 'CRM, Email, Prospecting and White-Label Features', kinds: ['feature', 'compare'] as SeoPage['kind'][], name: 'Features',
    description: 'What Protected Central does: finds prospects, sends email from your own mailbox, takes bookings, builds workflows from a sentence, and resells under your name.',
    h1: 'What Protected Central does', lead: 'One place to find new customers, write to them, book them in and follow up. The AI drafts the work and you approve it.',
  },
  '/guides': {
    title: 'Guides: Finding Clients, Cold Email and Follow-Up', kinds: ['guide'] as SeoPage['kind'][], name: 'Guides',
    description: 'Plain guides for small businesses and agencies: find new clients, email them within the rules, follow up quotes and rebook missed appointments. Messages to copy.',
    h1: 'Guides for finding clients and following up', lead: 'Short, practical guides with messages that you can copy. You do not need our software to use them.',
  },
} as const;

function hub(path: keyof typeof HUBS, finder: boolean): string {
  const h = HUBS[path];
  const list = SEO_PAGES.filter(p => (h.kinds as readonly string[]).includes(p.kind));
  const main = `<nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> / ${h.name}</nav><h1>${h.h1}</h1><p class="lead">${h.lead}</p>${
    path === '/guides' ? GUIDE_GROUPS.map(g => `<h2>${esc(g.name)}</h2><ul class="cards">${at(g.paths).map(card).join('')}</ul>`).join('') : `<ul class="cards">${list.map(card).join('')}</ul>`
  }${finder ? FINDER_CTA : CTA}`;
  return shell({ path, title: h.title, description: h.description, type: 'website', wide: true, main, data: [crumbs([['Home', '/'], [h.name, path]]),
    { '@context': 'https://schema.org', '@type': 'CollectionPage', url: `${SITE_ORIGIN}${path}`, name: h.h1, description: h.description, publisher: ORG,
      mainEntity: { '@type': 'ItemList', itemListElement: list.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_ORIGIN}${p.path}`, name: p.h1 })) } }] }, finder);
}

/** The finished page for one of our written addresses, or null. */
export function seoHtml(pathname: string, finder = FINDER_RELEASED): string | null {
  const path = seoPath(pathname);
  if (path === '/features' || path === '/guides') return hub(path, finder);
  const p = seoPageAt(path);
  return p ? article(p, finder) : null;
}

/** The day each written page last changed, for the sitemap. */
export const seoLastmod = (path: string): string => {
  if (path in HUBS) return SEO_PAGES.reduce((a, p) => (p.updated > a ? p.updated : a), '');
  return seoPageAt(path)?.updated ?? '';
};

/* ── The home and pricing pages, for a reader that runs no script ────────── */

const money = (c: number): string => `$${(c / 100).toLocaleString('en-US')}`;

/** The plans as the client finder sells them: pay as you go, then the agency plans under their own names. */
const FINDER_PLANS = plansOnSale(PLAN_DEFS, true);
const PAYG = FINDER_PLANS.filter(p => p.kind === 'usage');

/** Who we are and what the software costs, from the plan table. No rating: there is none to state. */
export function homeJsonLd(finder = FINDER_RELEASED): string {
  return ld({
    '@context': 'https://schema.org',
    '@graph': [
      { ...ORG, email: 'support@protectedcentral.com' },
      { '@type': 'WebSite', '@id': `${SITE_ORIGIN}/#website`, url: `${SITE_ORIGIN}/`, name: NAME, publisher: { '@id': `${SITE_ORIGIN}/#organization` } },
      {
        '@type': 'SoftwareApplication', '@id': `${SITE_ORIGIN}/#software`, name: NAME, url: `${SITE_ORIGIN}/`, applicationCategory: 'BusinessApplication', operatingSystem: 'Web',
        description: finder ? 'Finds businesses that could buy from you and writes to them. AI reads your website, finds and checks the businesses and writes the emails, and nothing is sent before you approve it.'
          : 'A CRM and marketing platform. AI finds prospects, drafts workflows, emails and posts, and waits for approval before anything is sent.',
        publisher: { '@id': `${SITE_ORIGIN}/#organization` },
        offers: [...(finder ? PAYG.map(p => ({ '@type': 'Offer', name: p.name, price: (CREDIT.email / 100).toFixed(2), priceCurrency: 'USD', url: `${SITE_ORIGIN}/pricing`,
          priceSpecification: { '@type': 'UnitPriceSpecification', price: (CREDIT.email / 100).toFixed(2), priceCurrency: 'USD', unitText: 'email sent' } })) : []),
        ...SOLD_PLANS(finder ? FINDER_PLANS : PLAN_DEFS).map(p => ({ '@type': 'Offer', name: p.name, price: (p.monthlyCents / 100).toFixed(2), priceCurrency: 'USD', url: `${SITE_ORIGIN}/pricing`,
          priceSpecification: { '@type': 'UnitPriceSpecification', price: (p.monthlyCents / 100).toFixed(2), priceCurrency: 'USD', billingDuration: 'P1M', unitCode: 'MON' } }))],
      },
    ],
  });
}

/* Drawn until the app replaces it, so it is dressed like the page that follows
   and holds that page's own words — the same claims, never different ones. */
const FIRST = `<style>.pc0{min-height:100vh;background:#04060a;color:#f2f5f1;font:400 17px/1.65 Inter,-apple-system,"Segoe UI",sans-serif;padding:96px 20px 60px}.pc0>div{max-width:860px;margin:auto}.pc0 h1{font-size:clamp(32px,5.4vw,54px);line-height:1.1;letter-spacing:-.03em;margin:0 0 18px;font-weight:800}.pc0 h2{font-size:24px;margin:40px 0 8px}.pc0 a{color:#c8f24d}.pc0 p,.pc0 li{color:#c3cdc3}.pc0 li{margin:6px 0}</style>`;
const list = (paths: SeoPage['kind'][]): string => `<ul>${SEO_PAGES.filter(p => paths.includes(p.kind)).map(p => `<li><a href="${p.path}">${esc(short(p))}</a>: ${esc(p.card)}</li>`).join('')}</ul>`;
/** What the pricing page's description promises to compare, said for each plan in the words that arrive first. The same numbers as the price cards. */
const allowed = (n: number, one: string, many: string): string => (isUnlimited(n) ? `unlimited ${many}` : `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`);
const holds = (L: Limits): string => ` Includes ${allowed(L.autopilot_projects, 'AI Autopilot business workspace', 'AI Autopilot business workspaces')}, ${allowed(L.sub_accounts, 'client sub-account', 'client sub-accounts')}, ${allowed(L.ai_requests, 'AI credit', 'AI credits')} a month and ${allowed(L.prospects_found, 'prospect', 'prospects')} found for you a month.`;
const plans = (each = false): string => `<ul>${SOLD_PLANS().map(p => `<li><b>${esc(p.name)}, ${money(p.monthlyCents)} a month.</b> ${esc(p.tagline)}${each ? holds(p.limits) : ''}</li>`).join('')}<li><b>Custom.</b> For more than Scale allows, agreed with you.</li></ul>`;

/* The client finder's two pages: their own colours, and finderWords.ts, which the pages draw too. */
const FIRST_LIGHT = FIRST.replace('background:#04060a;color:#f2f5f1', 'background:#fff;color:#16201f').replace('.pc0 a{color:#c8f24d}', '.pc0 a{color:#0c6b62}').replace('.pc0 p,.pc0 li{color:#c3cdc3}', '.pc0 p,.pc0 li,.pc0 dd{color:#5a6664}.pc0 dt,.pc0 h3{font-size:17px;font-weight:700;margin:14px 0 2px}.pc0 dd{margin:0}');
const asked = (qs: QA[]): string => qs.map(f => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('');
const finderEnd = `<p><a href="/">Home</a> · <a href="/pricing">Pricing</a> · <a href="/guides">Guides</a> · <a href="/security">Security and privacy</a> · <a href="/terms-of-service">Terms</a> · <a href="${APP}/login">Sign in</a></p></div></div>`;

function finderHome(): string {
  return `${FIRST_LIGHT}<div class="pc0"><div><h1>${esc(HERO.h1)}</h1><p>${esc(HERO.lead)}</p><p><a href="${APP}/signup">Start free</a>. ${esc(HERO.free)}</p><h2>From your website to an answer</h2><ol>${STEPS.map(x => `<li><b>${esc(x.title)}.</b> ${esc(x.text)}</li>`).join('')}</ol><h2>You stay in charge</h2><dl>${PROMISES.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl><h2>${creditMoney(CREDIT.email)} an email. No monthly fee.</h2>${PRICE_LINES.map(t => `<p>${esc(t)}</p>`).join('')}<p><a href="/pricing">See all prices</a></p><h2>Questions</h2>${asked(HOME_FAQ)}<h2>Guides</h2>${list(['guide'])}${finderEnd}`;
}

function finderPrices(): string {
  const sold = SOLD_PLANS(FINDER_PLANS);
  return `${FIRST_LIGHT}<div class="pc0"><div><h1>Pay for the emails you send</h1><p>No monthly fee for one business. Monthly plans for agencies that run it for their clients.</p>${
    PAYG.map(p => `<h2>${esc(p.name)}: ${creditMoney(CREDIT.email)} an email sent</h2><ul>${paygLines(p).map(t => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')
  }<h2>For agencies</h2>${sold.map(p => `<h3>${esc(p.name)}, ${money(p.monthlyCents)} a month${p.annualCents ? ` or ${money(p.annualCents)} a year` : ''}</h3><ul>${agencyLines(p).map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`).join('')}</ul>`).join('')}<h2>About paying</h2>${asked(priceFaq(TRIAL_LIMITS, sold, sold.some(p => p.annualCents > 0)))}<p><a href="${APP}/signup">Start free</a></p>${finderEnd}`;
}

export function homeFirstPaint(finder = FINDER_RELEASED): string {
  if (finder) return finderHome();
  return `${FIRST}<div class="pc0"><div><h1>Describe the outcome. AI builds the system.</h1><p>Tell Protected Central what you want your business to accomplish — more leads, daily content, follow-up that never slips — and it builds the workflows, shows you every step, and runs them for you.</p><p><a href="${APP}/signup">Start free</a>. 7 days free, no card required. Nothing sends until you approve it.</p><h2>What it does</h2>${list(['feature', 'compare'])}<h2>Software pricing</h2>${plans()}<p><a href="/pricing">Compare the plans</a></p><h2>Guides</h2>${list(['guide'])}<p><a href="/security">Security and privacy</a> · <a href="/changelog">What’s new</a> · <a href="${APP}/login">Sign in</a></p></div></div>`;
}

export function pricingFirstPaint(finder = FINDER_RELEASED): string {
  if (finder) return finderPrices();
  return `${FIRST}<div class="pc0"><div><h1>Advanced, Scale, or Custom.</h1><p>Every plan is white-label. 7 days free, no card required.</p>${plans(true)}<h2>Included on every plan</h2><ul>${INCLUDED.filter(x => !/shop/i.test(x)).map(x => `<li>${esc(x)}</li>`).join('')}<li>Funnels, websites and forms</li></ul><h2>The trial</h2><p>${TRIAL_LIMITS.autopilot_projects} AI Autopilot business workspaces, ${TRIAL_LIMITS.social_posts} social posts and ${TRIAL_LIMITS.prospects_found} prospects found.</p><p><a href="${APP}/signup">Start free</a> · <a href="/">Home</a> · <a href="/features">Features</a></p></div></div>`;
}

/** The booking page before its free times are read. No length or host here: both are the owner's settings. */
export function bookingFirstPaint(): string {
  return `${FIRST}<div class="pc0"><div><h1>Book a call</h1><p>Pick a date and time for a call with Protected Central. Times are shown in your own time zone, and you can move or cancel the booking afterwards.</p><p>Rather write? <a href="/#enquire">Send a message</a> and a person will reply by email.</p><p><a href="/">Home</a> · <a href="/pricing">Pricing</a> · <a href="/features">Features</a></p></div></div>`;
}
