/**
 * The trade pages' served head (see industryPages.ts for why). Kept apart from
 * that file because HTMLRewriter exists only in the Worker, and the app's
 * build compiles industryPages.ts for its tab titles.
 */
import { SITE_ORIGIN, industryJsonLd, type IndustryMeta } from './industryPages';

/** index.html, with its head describing the trade page instead of the home page. */
export function rewriteIndustryHead(res: Response, m: IndustryMeta): Response {
  const url = `${SITE_ORIGIN}${m.path}`;
  return new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(m.title); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute('content', m.description); } })
    .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', url); } })
    .on('meta[property="og:url"]', { element(el) { el.setAttribute('content', url); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute('content', m.title); } })
    .on('meta[property="og:description"]', { element(el) { el.setAttribute('content', m.description); } })
    .on('head', {
      element(el) {
        el.append(`<script type="application/ld+json">${industryJsonLd(m)}</script>`, { html: true });
      },
    })
    .transform(res);
}

/**
 * A public page's own title and description (PUB-4), and for an address the
 * site does not have, a 404 that tells crawlers not to index it. The body is
 * still the app, which draws its own "not found" screen.
 */
export function rewritePageHead(res: Response, h: { title: string; description: string }, path: string, notFound = false): Response {
  const url = `${SITE_ORIGIN}${path}`;
  const out = notFound ? new Response(res.body, { status: 404, headers: res.headers }) : res;
  return new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(h.title); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute('content', h.description); } })
    .on('link[rel="canonical"]', { element(el) { if (notFound) el.remove(); else el.setAttribute('href', url); } })
    .on('meta[property="og:url"]', { element(el) { el.setAttribute('content', url); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute('content', h.title); } })
    .on('meta[property="og:description"]', { element(el) { el.setAttribute('content', h.description); } })
    .on('head', { element(el) { if (notFound) el.append('<meta name="robots" content="noindex">', { html: true }); } })
    .transform(out);
}

/**
 * What the site's own home and pricing pages carry besides their head: a
 * share picture, structured data, and the page's words inside #root.
 *
 * The app draws those pages with script, so what arrived was the word
 * "Loading…" — all that Bing, a link preview or an AI assistant ever read. The
 * words are the drawn page's own (lib/seo/render.ts) and React replaces them
 * when it mounts. Only for our own site: never a white label or a customer.
 */
export function withSiteWords(res: Response, o: { words?: string; jsonLd?: string }): Response {
  return new HTMLRewriter()
    .on('head', {
      element(el) {
        el.append(`<meta property="og:image" content="${SITE_ORIGIN}/site/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">${o.jsonLd ?? ''}`, { html: true });
      },
    })
    .on('#root', { element(el) { if (o.words) el.setInnerContent(o.words, { html: true }); } })
    .transform(res);
}

/**
 * The app's own address is not a page to search for: Google listed
 * app.protectedcentral.com/appsumo under the home page's title. A copy of a
 * page the public site has points at that page; any other screen says noindex.
 */
export function rewriteAppHead(res: Response, h: { title: string; description: string } | null, path: string): Response {
  if (h) return rewritePageHead(res, h, path);
  const out = new Response(res.body, res);
  out.headers.set('X-Robots-Tag', 'noindex');
  /* The served canonical names the home page; beside a noindex the two contradict each other. */
  return new HTMLRewriter().on('link[rel="canonical"]', { element(el) { el.remove(); } }).transform(out);
}

/**
 * The head for a page on a customer's own domain: their title, description
 * and canonical address. Unlike rewritePageHead the canonical is *their*
 * address — pointing it at protectedcentral.com would hand their search
 * ranking to us, the reason they connected a domain at all.
 */
export function rewriteHostHead(res: Response, h: { title: string; description: string }, url: string): Response {
  return new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(h.title); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute('content', h.description); } })
    .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', url); } })
    .on('meta[property="og:url"]', { element(el) { el.setAttribute('content', url); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute('content', h.title); } })
    .on('meta[property="og:description"]', { element(el) { el.setAttribute('content', h.description); } })
    .on('meta[property="og:site_name"]', { element(el) { el.setAttribute('content', h.title); } })
    .transform(res);
}
