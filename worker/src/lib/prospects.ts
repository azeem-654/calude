/**
 * Finding businesses to sell to — the OpenStreetMap half, and the site read
 * both halves share.
 *
 * ── Two maps ──
 *
 * **Google Maps** (lib/googlePlaces.ts) is the default: one key, the install
 * owner's, serves every customer (Settings → Platform services). It was once
 * removed from here for two reasons that still hold and are now handled
 * rather than avoided. It costs money per search — so the owner's key has a
 * per-workspace budget and stops at the end of a trial. And Google's terms
 * restrict keeping what Places returns beyond the place id — so this server
 * caches nothing of a Google search, and the owner is told plainly what a
 * customer saving results to Contacts means (OWNER-CHECKLIST 16).
 *
 * **OpenStreetMap**, through Overpass, below. No key, no account, no bill,
 * and the data is ODbL — it may be kept and used, with attribution. Kept as
 * the second choice on the same screen, because it costs nobody anything and
 * its results are genuinely the customer's to keep. Coverage is the trade-off
 * and is stated plainly: excellent for a European high street, patchy for a
 * small trade in a suburb nobody has mapped — which is why Google's coverage
 * was what finally let this go live.
 *
 * What Overpass asks in return is restraint. The public instances serve roughly
 * ten thousand requests a day across every user on earth, with no guarantee and
 * a standing warning that commercial callers who lean on them lose access. So
 * every answer is cached, and the same question is never asked twice in a
 * fortnight.
 *
 * ── Where the email addresses come from ──
 *
 * OSM carries a phone and a website far more often than an address. So the
 * website is read — through `readSite`, which already refuses to fetch
 * anything on a private network — and published contact addresses are taken
 * off it. That is the business's own published address, not a guess at a
 * pattern: `firstname.lastname@` invented by a tool is how a sending domain
 * gets burned on bounces.
 *
 * Nothing here decides whether somebody may be emailed. That is clause 3 of the
 * acceptable use policy and it is the customer's judgement to make, which is
 * why the import step makes them say so rather than this quietly implying it.
 */
import { nowIso, type Env } from './db';
import { fetchPage, readable, urlProblem } from './readSite';
import { regionTowns, splitPlace } from './regions';

export interface Prospect {
  /** OSM element (`node/1`) or `google:<place id>`, so the same business found twice is recognisably the same. */
  ref: string;
  /** Which map it came from. Decides the attribution shown and the source stamp on an imported contact.
   *  'free' is OpenStreetMap's data served by Geoapify (lib/geoapify.ts). */
  source?: 'osm' | 'google' | 'free' | 'register';
  /** Google's place id — the one piece of a Places answer its terms let anybody keep. */
  placeId?: string;
  rating?: number | null;
  ratingCount?: number | null;
  mapsUrl?: string;
  temporarilyClosed?: boolean;
  name: string;
  phone: string;
  website: string;
  /** From OSM's own tags. Usually empty; the site read fills the rest in. */
  email: string;
  address: string;
  category: string;
  lat: number;
  lon: number;
  /** Two-letter country, when the source says: whose rules a cold email follows (src/services/emailRules.ts). */
  country?: string;
  /** From the business index: Overture doubts it still exists, or the address was last refreshed on `seen`. */
  doubt?: 'closed' | 'older';
  seen?: string;
  /** From the company register (lib/companiesHouse.ts): the company's number, its page, and its directors. */
  companyNumber?: string;
  registerUrl?: string;
  incorporated?: string;
  officers?: { name: string; role: string }[];
}

/*
 * Three instances, tried in order.
 *
 * Not redundancy for its own sake — the main instance is a volunteer service
 * that genuinely goes down, and the OSM wiki lists the mirrors precisely so
 * that callers spread out rather than all waiting on one host. A single
 * hardcoded endpoint makes an outage there look like a broken feature here.
 */
const OVERPASS_HOSTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

/* A fortnight. Shops do close, but not fast enough to justify asking a
   volunteer-run service the same question every day. */
const CACHE_SECONDS = 14 * 24 * 3600;

/**
 * Overpass wants a regex; this makes one that cannot break out of the query.
 *
 * An allow-list, not an escape. Everything that is not a letter, a digit or a
 * space is dropped — so there is no quote to close, no bracket to match and no
 * semicolon to end a statement with, whatever was typed. Exported because that
 * claim is worth testing rather than asserting in a comment.
 */
export const safeTerm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().slice(0, 40);

/*
 * OSM's own values for the trades people ask for most. Matching the typed word
 * against the tags finds "dentist" but not "real estate agents" (the tag is
 * `estate_agent`) nor "commercial property" (no tag says that at all), so
 * those searches came back empty, or ran long enough to time out. These are
 * constants from this file, never from the request, so they may carry `|`
 * and `_` that safeTerm would strip.
 */
const OSM_TAGS: [RegExp, string][] = [
  [/\b(estate agent|real estate|realtor|realty|letting|propert)/, 'estate_agent|property_management|real_estate'],
  [/\b(dentist|dental|orthodont)/, 'dentist|orthodontist'],
  [/\b(lawyer|solicitor|attorney|law firm|legal)/, 'lawyer|attorney|notary'],
  [/\b(accountant|accounting|bookkeep|tax advis)/, 'accountant|tax_advisor'],
  [/\b(insurance)/, 'insurance'],
  [/\b(mortgage|financial advis|wealth)/, 'financial|financial_advisor|mortgage'],
  [/\b(architect)/, 'architect'],
  [/\b(marketing|advertising)/, 'advertising_agency|marketing'],
  [/\b(it support|software|web design|tech company)/, 'it|computer|software'],
  [/\b(gym|fitness|personal train)/, 'fitness_centre|fitness_center|gym'],
  [/\b(cafe|café|coffee)/, 'cafe|coffee'],
  [/\b(restaurant)/, 'restaurant'],
  [/\b(hotel|motel|guest ?house|b&b)/, 'hotel|motel|guest_house'],
  [/\b(hair|barber|salon)/, 'hairdresser|barber|beauty'],
  [/\b(vet\b|vets\b|veterinar)/, 'veterinary'],
  [/\b(car repair|auto repair|mechanic|garage)/, 'car_repair'],
  [/\b(plumb)/, 'plumber'],
  [/\b(electrician)/, 'electrician'],
  [/\b(roof)/, 'roofer'],
  [/\b(photograph)/, 'photographer|photo'],
  [/\b(florist|flower)/, 'florist'],
  [/\b(baker)/, 'bakery'],
  [/\b(chiropract)/, 'chiropractor'],
  [/\b(pharmac|chemist)/, 'pharmacy|chemist'],
  [/\b(driving school)/, 'driving_school'],
  [/\b(wedding venue|event venue|events venue)/, 'events_venue'],
];

/** OSM tag values for a trade, as a vetted regex alternation — or null for the typed word. */
export function osmTagsFor(trade: string): string | null {
  const t = ` ${trade.toLowerCase()} `;
  return OSM_TAGS.find(([re]) => re.test(t))?.[1] ?? null;
}

/**
 * OSM does not have a "plumber" field — it has `craft`, `shop`, `office`,
 * `amenity`, `healthcare`, `leisure` and `tourism`, and a given trade lives in
 * a different one depending on who mapped it. So all of them are searched,
 * plus the business name, and anything with no business tag at all is left out.
 *
 * "Richmond, Virginia" is the town named Richmond *inside Virginia*: every
 * area called Richmond, intersected with the state — not the London borough or
 * the one in California, and not an area called "richmond virginia", which
 * does not exist and is what this used to ask for.
 */
export function overpassQuery(trade: string, place: string): string {
  const t = safeTerm(trade);
  const { town, region } = splitPlace(place);
  const p = safeTerm(town);
  const r = region ? safeTerm(region) : '';
  const tags = osmTagsFor(trade);
  const match = tags ? `"^(${tags})$"` : `"${t}"`;
  const inArea = r ? 'nwr(area.a)(area.r)' : 'nwr(area.a)';
  return `[out:json][timeout:20];
area["name"~"^${p}$",i]["boundary"="administrative"]->.a;${r ? `
area["name"~"^${r}$",i]["boundary"="administrative"]["admin_level"="4"]->.r;` : ''}
(
  ${inArea}["craft"~${match},i];
  ${inArea}["shop"~${match},i];
  ${inArea}["office"~${match},i];
  ${inArea}["healthcare"~${match},i];
  ${inArea}["amenity"~${match},i];
  ${inArea}["leisure"~${match},i];
  ${inArea}["tourism"~${match},i];
  ${inArea}["name"~"${t}",i]["website"];
);
out center tags 80;`;
}

export interface OsmElement {
  type: string;
  id: number;
  lat?: number; lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export function toProspect(el: OsmElement): Prospect | null {
  const t = el.tags ?? {};
  const name = (t.name ?? '').trim();
  /* An unnamed shop is a dot on a map, not a business anybody can contact. */
  if (!name) return null;

  const category = t.craft || t.shop || t.office || t.healthcare || t.amenity || t.leisure || t.tourism || '';
  /* A point tagged only with a name and a website is a guess; require that
     somebody classified it as a business of some kind. */
  if (!category) return null;

  const line = [t['addr:housenumber'], t['addr:street'], t['addr:city'], t['addr:postcode']]
    .filter(Boolean).join(' ').trim();

  return {
    ref: `${el.type}/${el.id}`,
    source: 'osm',
    name: name.slice(0, 160),
    /* OSM has three spellings for each of these and uses all three. */
    phone: (t.phone || t['contact:phone'] || t['contact:mobile'] || '').split(';')[0].trim().slice(0, 40),
    website: (t.website || t['contact:website'] || t.url || '').split(';')[0].trim().slice(0, 300),
    email: (t.email || t['contact:email'] || '').split(';')[0].trim().toLowerCase().slice(0, 160),
    address: line.slice(0, 200),
    category: category.replace(/_/g, ' ').slice(0, 60),
    lat: el.lat ?? el.center?.lat ?? 0,
    lon: el.lon ?? el.center?.lon ?? 0,
  };
}

export interface SearchResult {
  prospects: Prospect[];
  /** True when this came from the cache. Shown, because it explains the speed. */
  cached: boolean;
  error: string;
  /** Set when a whole region was asked for and its largest town searched instead — said, not hidden. */
  note?: string;
}

export async function searchProspects(env: Env, trade: string, place: string, fresh = false): Promise<SearchResult> {
  const t = safeTerm(trade);
  const p = safeTerm(place);
  if (t.length < 2) return { prospects: [], cached: false, error: 'Say what kind of business to look for.' };
  if (p.length < 2) return { prospects: [], cached: false, error: 'Say where to look — a town or a city.' };

  /* A whole state is too big for Overpass — it runs past its time limit and
     the customer is told the directory is unreachable. Its largest town is
     searched instead, and the answer says so; the daily finder works the rest
     of the region town by town (finders.ts `save` lists them). */
  const towns = regionTowns(place);
  if (towns) {
    const r = await searchProspects(env, trade, towns[0], fresh);
    return { ...r, note: `${place} is searched a town at a time, largest first — these are from ${towns[0]}.` };
  }

  const key = `${t}|${p}`;
  const now = Math.floor(Date.now() / 1000);

  const hit = fresh ? null : await env.DB.prepare('SELECT payload FROM crm_prospect_cache WHERE q = ? AND expires_at > ?')
    .bind(key, now).first<{ payload: string }>();
  if (hit) {
    try { return { prospects: JSON.parse(hit.payload) as Prospect[], cached: true, error: '' }; }
    catch { /* an unreadable row is asked again rather than trusted */ }
  }

  const body = `data=${encodeURIComponent(overpassQuery(t, p))}`;
  let data: { elements?: OsmElement[] } | null = null;
  let lastError = '';
  let busy = false;

  /*
   * ── Bounded, because trying three hosts is not free ──
   *
   * A host that is simply unreachable takes as long to fail as the connection
   * takes to give up, and three of those in series is a customer watching a
   * spinner for a minute before being told it did not work. Testing it that way
   * round is what surfaced this: the first version had no timeout at all.
   *
   * Twelve seconds each is generous — a city-sized Overpass query comes back in
   * one to five — and the overall budget stops the third attempt being started
   * when there is no time left to finish it.
   */
  const started = Date.now();
  const PER_HOST_MS = 12_000;
  const BUDGET_MS = 26_000;

  for (const host of OVERPASS_HOSTS) {
    /* Would this attempt still be running when the budget ran out? Then do not
       start it. Checking whether the budget has *already* gone lets a third
       12-second attempt begin at 24 seconds and finish at 36, which is the
       spinner this was meant to prevent. */
    if (Date.now() - started + PER_HOST_MS > BUDGET_MS) break;
    let res: Response;
    try {
      res = await fetch(host, {
        signal: AbortSignal.timeout(PER_HOST_MS),
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          /* Overpass asks callers to identify themselves, so an abusive one can
             be told apart from a busy one and spoken to rather than blocked. */
          'User-Agent': 'ProtectedCentral/1.0 (business search; contact via protectedcentral.com)',
        },
        body,
      });
    } catch (e) {
      /* A timeout and a refused connection are both "this one is no good, try
         the next", and the name of the error is the only thing that tells them
         apart afterwards. */
      lastError = e instanceof Error ? `${e.name === 'TimeoutError' ? 'timed out' : e.message}` : String(e);
      continue;
    }

    /* Their own words for "too many, or too slow". Worth trying the next
       instance for, and worth telling the customer to wait rather than
       reporting as a fault, because waiting genuinely fixes it. */
    if (res.status === 429 || res.status === 503 || res.status === 504) {
      busy = true;
      lastError = `busy (${res.status})`;
      continue;
    }
    if (!res.ok) { lastError = `answered ${res.status}`; continue; }

    try { data = await res.json(); break; }
    catch { lastError = 'sent something this could not read'; }
  }

  if (!data) {
    return {
      prospects: [], cached: false,
      error: busy
        ? 'OpenStreetMap is busy right now. Try again in a minute — searches you have already run are still here.'
        : `Could not reach OpenStreetMap (${lastError}). Searches you have already run are still here.`,
    };
  }

  const seen = new Set<string>();
  const prospects: Prospect[] = [];
  for (const el of data.elements ?? []) {
    const pr = toProspect(el);
    if (!pr) continue;
    /* The same business is often a point *and* a building outline. Same name at
       the same address is one lead, not two. */
    const dedupe = `${pr.name.toLowerCase()}|${pr.address.toLowerCase()}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    prospects.push(pr);
  }

  await env.DB.prepare(
    'INSERT OR REPLACE INTO crm_prospect_cache (q, payload, expires_at, created_at) VALUES (?,?,?,?)',
  ).bind(key, JSON.stringify(prospects), now + CACHE_SECONDS, nowIso()).run();

  return { prospects, cached: false, error: '' };
}

/* ── Contact details, from the business's own site ────────────────────────── */

export interface Contactable {
  emails: string[];
  /** true has MX, false has none, null the lookup did not run. */
  mx: boolean | null;
  /** Whether the site itself answered when it was read: the plainest sign a business is still trading. */
  live?: boolean;
  /** When the site was read. */
  checkedAt?: string;
  /** What the business says it does, in its own words (its page description) — read on a fresh visit only. */
  about?: string;
}

/*
 * Addresses that are on every page of every website and belong to nobody: the
 * theme author, the agency that built it, the image library. Filtering them is
 * the difference between a prospect list and a list of WordPress developers.
 */
const JUNK = /@(example|sentry|wordpress|wixpress|squarespace|shopify|godaddy|sentry\.io|cloudflare|googlemail\.test)\./i;
/** Inboxes for complaints and machines: never somebody to sell to. */
export const JUNK_LOCAL = /^(no-?reply|donotreply|postmaster|abuse|webmaster|hostmaster|privacy|dmca|hipaa|gdpr|dpo|unsubscribe)@/i;

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;

/*
 * Addresses a page publishes but does not spell out. Cloudflare's "email
 * protection" swaps every address on a site behind it for a hex string that
 * its script decodes in the visitor's browser (`data-cfemail`, or
 * `/cdn-cgi/l/email-protection#…`) — a very large share of small-business
 * sites, all of which read as "no address" to a plain fetch. HTML entities
 * (`info&#64;shop.com`) and "info [at] shop [dot] com" are the other common
 * disguises. Decoding them reads what the business published, nothing more.
 */
export function decodeCfEmail(hex: string): string {
  if (!/^[0-9a-f]{4,}$/i.test(hex) || hex.length % 2) return '';
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

export function unmask(html: string): string {
  const extra: string[] = [];
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) extra.push(decodeCfEmail(m[1]));
  for (const m of html.matchAll(/email-protection#([0-9a-f]+)/gi)) extra.push(decodeCfEmail(m[1]));
  const text = html
    .replace(/&#0*64;|&#x0*40;|&commat;|%40/gi, '@')
    .replace(/&#0*46;|&#x0*2e;|&period;/gi, '.')
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.');
  return `${text}\n${extra.filter(Boolean).join('\n')}`;
}

/*
 * The site's own way to its contact details, read off the home page: the
 * first links whose address or words say contact, about, team or impressum,
 * on the same site. Better than guessing "/contact" — a page called
 * "/get-in-touch" or "/kontakt" was never found that way.
 */
export function contactLinks(html: string, base: string): string[] {
  let origin = '';
  try { origin = new URL(base).origin; } catch { return []; }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
    const href = m[1].trim();
    const words = `${href} ${m[2].replace(/<[^>]+>/g, ' ')}`.toLowerCase();
    if (!/contact|get-in-touch|get in touch|reach us|about|team|impressum|kontakt|enquir|find-us|find us/.test(words)) continue;
    let u: URL;
    try { u = new URL(href, `${origin}/`); } catch { continue; }
    if (u.origin !== origin || /\.(pdf|jpe?g|png|gif|zip|docx?)$/i.test(u.pathname)) continue;
    const key = u.pathname.replace(/\/+$/, '') || '/';
    if (key === '/' || seen.has(key)) continue;
    seen.add(key);
    /* Contact pages before about pages: they are where an address is put. */
    if (/contact|touch|reach|kontakt|enquir/.test(words)) out.unshift(u.href); else out.push(u.href);
    if (out.length >= 6) break;
  }
  return out;
}

export function harvest(text: string, host: string, most = 5): string[] {
  const found = new Set<string>();
  for (const raw of text.match(EMAIL_RE) ?? []) {
    const e = raw.toLowerCase().replace(/[.,;:)]+$/, '');
    if (JUNK.test(e) || JUNK_LOCAL.test(e)) continue;
    /* Only addresses on the business's own domain. A site that links to its
       accountant should not put the accountant in somebody's prospect list. */
    const domain = e.split('@')[1] ?? '';
    const bare = host.replace(/^www\./, '');
    if (domain !== bare && !domain.endsWith(`.${bare}`)) continue;
    found.add(e);
    if (found.size >= most) break;
  }
  return [...found];
}

/** Does this domain accept mail at all? Free, no key, and it catches the dead ones. */
async function hasMx(domain: string): Promise<boolean | null> {
  try {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`, {
      headers: { accept: 'application/dns-json' },
    });
    if (!r.ok) return null;
    const d = await r.json<{ Status?: number; Answer?: { type: number }[] }>();
    if (d.Status !== 0) return false;
    return (d.Answer ?? []).some(a => a.type === 15);
  } catch {
    /* Null, not false. "We could not check" reported as "this will bounce" has
       customers deleting good leads. */
    return null;
  }
}

/**
 * Read one business's site for a published address.
 *
 * The home page first, then the pages its own links call contact, about or
 * team, and only then the usual guesses. Four fetches at most — eight sites a
 * request stays well inside a Worker's subrequest limit — because the point
 * is to find the address a business chose to publish, not to crawl anybody.
 */
export async function findContacts(env: Env, website: string, fresh = false): Promise<Contactable> {
  const blank: Contactable = { emails: [], mx: null };
  if (!website || urlProblem(website)) return blank;

  let host = '';
  try { host = new URL(website).hostname.toLowerCase(); } catch { return blank; }

  const now = Math.floor(Date.now() / 1000);
  /* AI Prospecting asks `fresh`: its lists are read the moment they are asked
     for, and stamped with that moment, so a fortnight-old read must not be
     passed off as one. The Contacts dialog still takes the cache. */
  if (!fresh) {
    const hit = await env.DB.prepare('SELECT emails, mx, created_at AS at FROM crm_prospect_contacts WHERE host = ? AND expires_at > ?')
      .bind(host, now).first<{ emails: string; mx: number; at: string }>();
    if (hit) {
      return { emails: hit.emails ? hit.emails.split(',') : [], mx: hit.mx === 1 ? true : hit.mx === 0 ? false : null, checkedAt: hit.at };
    }
  }

  const base = website.replace(/\/+$/, '');
  const emails = new Set<string>();
  let live = false;
  let about = '';
  const queue = [base];
  const tried = new Set<string>();
  const MAX_PAGES = 4;
  while (queue.length && tried.size < MAX_PAGES && !emails.size) {
    const url = queue.shift()!;
    if (tried.has(url)) continue;
    tried.add(url);
    /* The page as fetched, not `readSite`'s reading of it: that refuses a page
       under forty words, and a contact page is often exactly that short —
       the address it exists to publish was being thrown away with it. The
       HTML also carries `mailto:` links the visible text does not. */
    const page = await fetchPage(url).catch(() => null);
    if (!page?.ok) continue;
    if (url === base) {
      live = true;
      queue.push(...contactLinks(page.html, base), `${base}/contact`, `${base}/contact-us`, `${base}/about`);
    }
    const { title, text } = readable(page.html);
    if (url === base) about = aboutOf(page.html, text);
    for (const e of harvest(`${text}\n${title}\n${unmask(page.html.slice(0, 400_000))}`, host)) emails.add(e);
  }

  const mx = await hasMx(host.replace(/^www\./, ''));
  const at = nowIso();

  await env.DB.prepare(
    'INSERT OR REPLACE INTO crm_prospect_contacts (host, emails, mx, expires_at, created_at) VALUES (?,?,?,?,?)',
  ).bind(host, [...emails].join(','), mx === true ? 1 : mx === false ? 0 : -1, now + CACHE_SECONDS, at).run();

  return { emails: [...emails], mx, live, checkedAt: at, ...(about ? { about } : {}) };
}

/**
 * What a business says it does, in a line — for the AI Autopilot wizard's
 * first leads, so the customer can judge the kind of business without opening
 * every site. Its own words only: the page's description, else the first
 * sentence of its text that reads like one. Never written by a model, so it
 * cannot describe a business as something it is not.
 */
export function aboutOf(html: string, text: string): string {
  const meta = (name: string) => {
    const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']{20,400})["']`, 'i');
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']{20,400})["'][^>]*(?:name|property)=["']${name}["']`, 'i');
    return (re.exec(html)?.[1] ?? re2.exec(html)?.[1] ?? '').trim();
  };
  const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
  let line = decode(meta('description') || meta('og:description'));
  if (!line) {
    line = (text.split(/(?<=[.!?])\s+/).find(x => x.length >= 50 && x.length <= 260 && /\b(we|our|is|are|offer|provide|help|specialis|specializ)\b/i.test(x) && !/cookie|javascript|privacy|©/i.test(x)) ?? '').trim();
  }
  line = line.replace(/\s+/g, ' ').trim();
  return line.length > 200 ? `${line.slice(0, 199).replace(/\s+\S*$/, '')}…` : line;
}
