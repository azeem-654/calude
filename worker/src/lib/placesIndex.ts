/**
 * The worldwide business index: Overture Maps' open Places data, packed into
 * R2 by scripts/places/build.py and searched here.
 *
 * ── Why it exists ──
 *
 * Every other free directory is asked live, one town at a time, inside
 * somebody else's daily allowance, and none has a category for a plumber.
 * This is about 67 million businesses that can be reached, held by us: a
 * search is a few range reads of a few kilobytes, with no per-search fee and
 * no quota, and the ones that publish an email address come first.
 *
 * ── How a search runs ──
 *
 *  1. `matchTrade`   "estate agents" → the category paths that mean it
 *  2. `resolvePlace` "Leeds" → a country and a boundary, from our own name list
 *  3. the country's records for those categories → the members whose box
 *     touches the boundary, email tier first, then websites, then the addresses
 *     with a doubt about them, then phones
 *  4. members read four at a time until there is a page; each row is tested
 *     against the boundary itself
 *
 * The file formats are described at the top of build.py. Change one, change both.
 *
 * ── What it never does ──
 *
 * Answer when it does not know. No bucket, a country not loaded yet, a trade
 * with no category, a place it cannot find: each returns a code and the
 * caller asks the older directories, which is what happened before this.
 *
 * ── How old it is ──
 *
 * Overture publishes monthly, so a row is as of the release and the answer
 * says so (`asOf`). Websites and addresses are still read and checked at the
 * time of the search, by the same code as every other source.
 */
import type { Env } from './db';
import type { Prospect } from './prospects';

/* The places are CDLA-Permissive and Apache (Foursquare's asks to be named); the
   names and boundaries a search is matched against are OpenStreetMap's. */
export const PLACES_ATTRIBUTION = 'Overture Maps Foundation, Foursquare, © OpenStreetMap contributors';

/** A page stops growing at this many rows. A member holds up to 80. */
const PAGE = 60;
/** Members one request will read. A narrow trade over a wide area misses often. */
const MAX_READS = 48;
/** Records one search will look through: 28 bytes each, so about 4 MB. */
const MAX_RECORDS = 150_000;
const SHARDS = 16_384;
const ENTRY = 28;

/* ── Reading the bucket ── */

export interface PlacesBucket {
  get(key: string, opts?: { range?: { offset: number; length: number } }): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
}

interface Current { release: string; prefix: string; countries: Record<string, { rows: number; emails: number; websites: number }> }
type Group = [path: string, tier: number, start: number, n: number, rows: number];

/* Kept per isolate. Everything under a release's prefix never changes, so
   only current.json has an age; the map is bounded because a manifest is a
   few hundred kilobytes and there are two hundred countries. */
const memo = new Map<string, { at: number; value: unknown }>();
async function remembered<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  const value = await load();
  if (value === null) return value;
  memo.delete(key);
  memo.set(key, { at: Date.now(), value });
  if (memo.size > 24) memo.delete(memo.keys().next().value!);
  return value;
}
/** Tests swap the bucket under one isolate. */
export const forgetPlaces = () => memo.clear();

const text = new TextDecoder();
async function whole<T>(b: PlacesBucket, key: string): Promise<T | null> {
  const o = await b.get(key);
  return o ? JSON.parse(text.decode(await o.arrayBuffer())) as T : null;
}
async function part(b: PlacesBucket, key: string, offset: number, length: number): Promise<ArrayBuffer> {
  const o = await b.get(key, { range: { offset, length } });
  if (!o) throw new Error(`missing ${key}`);
  return o.arrayBuffer();
}
async function gunzip(buf: ArrayBuffer): Promise<string> {
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

const current = (b: PlacesBucket) => remembered('current', 60_000, () => whole<Current>(b, 'current.json'));

/** What is loaded, for the owner's screen and for tests. Null when nothing is. */
export async function placesStatus(env: Env): Promise<{ release: string; countries: number; businesses: number; emails: number } | null> {
  if (!env.PLACES) return null;
  const c = await current(env.PLACES).catch(() => null);
  if (!c) return null;
  const all = Object.values(c.countries);
  return { release: c.release, countries: all.length, businesses: all.reduce((n, x) => n + x.rows, 0), emails: all.reduce((n, x) => n + x.emails, 0) };
}

/* ── The trade ── */

const singular = (w: string) =>
  /(ss|us|is)$/.test(w) || w.length < 4 ? w
    : /ies$/.test(w) ? `${w.slice(0, -3)}y`
      : /(ch|sh|x|ss|z)es$/.test(w) ? w.slice(0, -2)
        : /s$/.test(w) ? w.slice(0, -1) : w;
const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(singular);

/* Said by almost every trade and by almost every category, so they decide nothing. */
const FILLER = new Set(['company', 'business', 'firm', 'service', 'provider', 'professional', 'specialist', 'local', 'small', 'independent', 'the', 'a', 'of', 'and', 'or', 'for', 'all', 'any', 'office', 'store', 'shop', 'or', 'b2b', 'contractor', 'owner', 'industry', 'sector', 'dealer', 'near', 'me']);
/* What a business works on, not what it is. Left alone once the filler is gone, "commercial contractors" became every printer and refrigeration firm. */
const VAGUE = new Set(['commercial', 'industrial', 'residential', 'general', 'licensed', 'large', 'big', 'regional', 'national', 'private', 'public', 'mobile', 'custom']);

/*
 * What people call a trade, where that is not what the category is called.
 * Every code is a real one in the release this was written against
 * (`placesIndex.test.mts` checks them against the committed list), and a code
 * brings everything beneath it: `restaurant` is every kind of restaurant. With
 * a `$` it is that category alone: a food factory is never filed under textiles.
 */
export const SAID: [RegExp, string][] = [
  [/\bcommercial (real estate|propert|estate)/, 'commercial_real_estate'],
  [/\bproperty (manag|management)/, 'property_management'],
  [/\b(real estate|realtor|realty|estate agen|letting|property (agen|dealer|compan))/, 'real_estate_agent'],
  [/\bproperty develop/, 'builder'],
  [/\b(orthodont)/, 'orthodontics'],
  [/\b(dentist|dental)/, 'dental_clinic'],
  [/\b(personal injury)/, 'personal_injury_law'],
  [/\b(immigration)/, 'immigration_law'],
  [/\b(divorce|family law)/, 'divorce_and_family_law'],
  [/\b(lawyer|solicitor|attorney|law firm|law office|barrister|advocate)/, 'attorney_or_law_firm'],
  [/\b(bookkeep)/, 'bookkeeper'],
  [/\b(accountant|accounting|cpa\b|chartered)/, 'accountant'],
  [/\b(tax (advis|prepar|consult|agent))/, 'tax_service'],
  [/\b(insurance)/, 'insurance_agency'],
  [/\b(mortgage)/, 'mortgage_broker,mortgage_lender'],
  [/\b(financial (advis|plann|adviser)|wealth)/, 'financial_advising'],
  [/\b(architect)/, 'architect,architectural_designer'],
  [/\b(digital marketing|seo\b|ppc\b|internet marketing|online marketing)/, 'internet_marketing_service,marketing_agency,social_media_agency'],
  [/\b(marketing|advertising|creative agenc)/, 'marketing_agency,advertising_agency,internet_marketing_service,social_media_agency'],
  [/\b(web ?(site)? ?(design|develop|agenc))/, 'web_designer'],
  [/\b(software|saas\b|app develop|tech compan|startup)/, 'software_development,information_technology_company'],
  [/\b(it support|it service|it compan|managed service|msp\b|computer repair)/, 'it_service_and_computer_repair'],
  [/\b(recruit|staffing|employment agen|headhunt)/, 'employment_agency'],
  [/\b(business|management) consult/, 'business_consulting'],
  [/\b(roof)/, 'ceiling_and_roofing_repair_and_service'],
  [/\b(plumb)/, 'plumbing'],
  [/\b(hvac|heating|air ?con|boiler|furnace)/, 'hvac_service'],
  [/\b(electrician|electrical contract)/, 'electrician'],
  [/\b(general contract|(commercial|industrial|residential|civil|main|prime|licensed) contractor|builder|building compan|construction)/, 'building_contractor,builder,building_or_construction_service,contractor'],
  [/\b(remodel|renovat|home improvement)/, 'altering_and_remodeling_contractor,kitchen_remodeling,bathroom_remodeling'],
  [/\b(landscap|gardener|lawn care)/, 'landscaping'],
  [/\b(painter|decorator|painting contract)/, 'painting'],
  [/\b(carpenter|joiner|cabinet)/, 'carpenter,cabinet_sales_service'],
  [/\b(locksmith)/, 'key_and_locksmith'],
  [/\b(pest|extermin)/, 'pest_control_service'],
  [/\b(solar)/, 'solar_installation'],
  [/\b(handym)/, 'handyman'],
  [/\b(mover|moving compan|removal compan|removals)/, 'mover'],
  [/\b(house|home|domestic|maid).{0,6}clean|\bmaid/, 'home_cleaning'],
  [/\b(clean|janitor)/, 'cleaning_service,home_cleaning'],
  [/\b(interior design)/, 'interior_design'],
  [/\b(gym|fitness)/, 'gym,fitness_studio'],
  [/\b(yoga)/, 'yoga_studio'],
  [/\b(personal train)/, 'fitness_trainer'],
  [/\b(spa\b|spas\b|med ?spa)/, 'spa'],
  [/\b(nail)/, 'nail_salon'],
  [/\b(barber)/, 'barber'],
  [/\b(hair)/, 'hair_salon'],
  [/\b(beaut|salon)/, 'beauty_salon,hair_salon,nail_salon,skin_care_and_makeup'],
  [/\b(tattoo)/, 'tattoo_and_piercing'],
  [/\b(massage)/, 'massage_therapy'],
  [/\b(vet\b|vets\b|veterinar)/, 'veterinary_care'],
  [/\b(dog groom|pet groom)/, 'pet_groomer'],
  [/\b(auto|car|vehicle).{0,5}(repair|service|garage|mechanic)|\bmechanic|\bgarages?\b/, 'automotive_repair'],
  [/\b(body ?shop|collision|panel beat)/, 'auto_body_shop'],
  [/\b(car wash|valeting|detailing)/, 'car_wash,auto_detailing'],
  [/\b(car dealer|auto dealer|used car|car showroom)/, 'auto_dealer'],
  [/\b(car (hire|rental))/, 'car_rental_service'],
  [/\b(trucking|haulage)/, 'motor_freight_trucking'],
  [/\b(logistic|freight)/, 'freight_and_cargo_service'],
  [/\b(coffee|cafe)/, 'cafe,coffee_shop'],
  [/\b(takeaway|take ?out|fast food)/, 'fast_food_restaurant'],
  [/\b(restaurant|eater(y|ies))\b/, 'restaurant'],
  [/\b(pub|pubs|bar|bars)\b/, 'bar'],
  [/\b(caterer|catering)/, 'caterer'],
  [/\b(b ?& ?b\b|bed and breakfast)/, 'bed_and_breakfast'],
  [/\b(guest ?house)/, 'guest_house'],
  [/\b(hotel|motel)/, 'hotel'],
  [/\b(baker)/, 'bakery'],
  [/\b(pharmac|chemist|drug ?store)/, 'pharmacy_and_drug_store'],
  [/\b(chiropract)/, 'chiropractic'],
  [/\b(physio|physical therap)/, 'physical_therapy'],
  [/\b(psychologist|psychiatr|therapist|counsell?or|mental health)/, 'behavioral_or_mental_health_clinic'],
  [/\b(optician|optometr|eye (care|doctor|clinic))/, 'vision_or_eye_care_clinic,eyewear_store'],
  [/\b(dermatolog|skin clinic)/, 'medical_skin_care'],
  [/\b(plastic surg|cosmetic surg|cosmetic clinic)/, 'plastic_and_reconstructive_surgery'],
  [/\b(home health|home care|care agenc)/, 'home_health_care'],
  [/\b(care home|nursing home|assisted living|senior living|retirement)/, 'senior_living_facility'],
  [/\b(medical billing)/, 'medical_billing'],
  [/\b(doctor|physician|gp\b|gps\b|medical practice|clinic|family practice)/, 'primary_care_or_general_clinic,doctors_office'],
  [/\b(nurser(y|ies)|day ?care|child ?care|kindergarten|preschool)/, 'child_care_and_day_care,preschool'],
  [/\b(driving (school|instructor))/, 'driving_school'],
  [/\b(tutor|tuition)/, 'tutoring_service'],
  [/\b(school)/, 'school'],
  [/\b(universit|college)/, 'college_university'],
  [/\b(wedding (plan|organi))/, 'wedding_planning'],
  [/\b(event (plan|organi|compan|manag)|party plan)/, 'party_and_event_planning'],
  [/\b(wedding venue|event venue|events venue|function room)/, 'event_venue'],
  [/\b(videograph|video product)/, 'videographer,video_film_production'],
  [/\b(photograph)/, 'photography_service'],
  [/\b(florist|flower)/, 'florist'],
  [/\b(jewel)/, 'jewelry_store'],
  [/\b(boutique|clothing|clothes|fashion)/, 'clothing_store,fashion_boutique'],
  [/\b(furniture)/, 'furniture_store'],
  [/\b(supermarket|grocer)/, 'grocery_store,superstore'],
  [/\b(vape|smoke shop)/, 'smoke_and_vape_store'],
  [/\b(printer|printing)/, 'printing_service'],
  [/\b(sign (maker|compan|shop)|signage)/, 'sign_making'],
  [/\b(food|drink|beverage)s?\b.{0,20}\b(manufactur|process|produc|factor|plant|maker)/, 'b2b_food_products,flour_mill,manufacturer$'],
  [/\b(manufactur|factor(y|ies))/, 'manufacturer'],
  [/\b(wholesal)/, 'wholesaler'],
  [/\b(distributor|supplier)/, 'supplier_or_distributor'],
  [/\b(travel agen)/, 'travel_agent'],
  [/\b(self storage|storage)/, 'storage_facility'],
  [/\b(security compan|security firm|security guard)/, 'security_service'],
  [/\b(funeral|undertaker)/, 'funeral_service'],
  [/\b(charit|non-?profit|ngo)/, 'charity_organization,social_or_community_service'],
  [/\b(church)/, 'christian_place_of_worship'],
];

/**
 * The category paths a trade means, or none.
 *
 * What people say first (`SAID`), and then the categories' own names: exact,
 * else the narrowest that contain every word asked for. A query whose words
 * are only partly there matches nothing: "halal butchers" must not quietly
 * become every halal restaurant.
 */
export function matchTrade(typed: string, cats: [string, number][]): string[] {
  const trade = typed.replace(/\bfood\s*(?:and|&)\s*(?:drink|beverage)s?\b/gi, 'food');
  const leaf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
  /* Codes that have places beneath them but none of their own are still
     nodes somebody can mean, so ancestors are added. */
  const nodes = new Set<string>();
  for (const [p] of cats) for (let q = p; q; q = q.slice(0, Math.max(0, q.lastIndexOf('/')))) nodes.add(q);
  const byLeaf = new Map<string, string[]>();
  for (const p of nodes) byLeaf.set(leaf(p), [...(byLeaf.get(leaf(p)) ?? []), p]);

  const one = (t: string): string[] => {
    const plain = ` ${t.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim()} `;
    const all = words(t);
    const key = all.filter(w => !FILLER.has(w));
    const same = (p: string, want: string[]) => { const have = words(leaf(p)); return have.length === want.length && want.every(w => have.includes(w)); };
    const exact = [...nodes].filter(p => same(p, all));
    if (exact.length) return exact;
    const said = SAID.find(([re]) => re.test(plain));
    /* A cuisine or a speciality is narrower than the word it came with:
       "italian restaurants" has a category of its own. */
    if (key.length) {
      const held = [...nodes].filter(p => { const have = words(leaf(p)); return key.every(w => have.includes(w)); });
      const extra = (p: string) => words(leaf(p)).filter(w => !FILLER.has(w) && !key.includes(w)).length;
      const least = Math.min(...held.map(extra));
      const near = held.filter(p => extra(p) === least);
      if (near.length && least === 0 && !(said && key.length === 1)) return near;
      if (!said && near.length && near.length <= 12 && least <= 2 && key.some(w => !VAGUE.has(w))) return near;
    }
    return said ? said[1].split(',').flatMap(c => c.endsWith('$') ? (byLeaf.get(c.slice(0, -1)) ?? []).map(p => `${p}$`) : byLeaf.get(c) ?? []) : [];
  };

  let found = one(trade);
  const bits = trade.split(/[,&/]|\s+(?:and|or)\s+/i).map(b => b.trim()).filter(Boolean);
  /* "Bed and breakfast" is one thing and has a category of that name; "plumbers
     and electricians" is two. All or nothing: finding only the florists of
     "florists and astronauts" would answer a question nobody asked. */
  if (bits.length > 1 && !found.some(p => { const h = words(leaf(p)); return words(trade).every(w => h.includes(w)); })) {
    const each = bits.map(one);
    found = each.every(e => e.length) ? each.flat() : [];
  }
  const uniq = [...new Set(found)];
  /* A node already covers what is under it. */
  return uniq.filter(p => !uniq.some(q => q !== p && (p === `${q}$` || p.startsWith(`${q}/`))));
}

/** Is this category one of those `matchTrade` named? */
const isOf = (path: string, nodes: string[]) => nodes.some(n => n.endsWith('$') ? path === n.slice(0, -1) : path === n || path.startsWith(`${n}/`));

/* ── The place ── */

/** A place name as it is looked up. build.py's `norm` must agree. */
export const placeKey = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function shardOf(key: string): number {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(key)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h % SHARDS;
}

type Raw = [key: string, main: number, name: string, sub: string, cls: string, cc: string, region: string, regionName: string, county: string,
  pop: number, lat: number, lon: number, rings: number[][] | null];

export interface Place {
  name: string; kind: string; cc: string; region: string; regionName: string;
  lat: number; lon: number;
  /** [minLat, minLon, maxLat, maxLon]; null for a whole country. */
  box: [number, number, number, number] | null;
  rings: [number, number][][];
  /** Kilometres, when there is no boundary to use. */
  radius: number;
}

/* What people type for a country that is not one of its names. */
const COUNTRY: Record<string, string> = {
  us: 'US', usa: 'US', 'u s': 'US', 'u s a': 'US', america: 'US', 'united states of america': 'US',
  uk: 'GB', 'u k': 'GB', britain: 'GB', 'great britain': 'GB', uae: 'AE', emirates: 'AE', ksa: 'SA', holland: 'NL', turkey: 'TR',
};

const KM = 111.32;
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lat - b.lat) * KM, (a.lon - b.lon) * KM * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180));

/* How big a place is when nobody recorded its population. */
const GUESS: Record<string, number> = { country: 1e7, dependency: 1e5, region: 1e6, county: 3e4, localadmin: 3e3, borough: 3e4, macrohood: 2e3, neighborhood: 1e3 };
const weight = (r: Raw) => {
  const pop = r[9] || (r[3] === 'locality' ? { city: 1e5, town: 8e3, village: 800, hamlet: 100 }[r[4]] ?? 3e3 : GUESS[r[3]] ?? 1e3);
  /* A city named like its state or county is what is meant ("New York"),
     unless it is a small part of it ("Quebec"). */
  const kind = r[3] === 'locality' ? 5 : r[3] === 'county' ? 0.5 : r[3] === 'localadmin' ? 0.8 : 1;
  return pop * kind * (r[1] ? 3 : 1);
};

function toPlace(r: Raw): Place {
  const rings = (r[12] ?? []).map(flat => {
    const out: [number, number][] = [];
    let x = 0; let y = 0;
    for (let i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; out.push([y / 1e4, x / 1e4]); }
    return out;
  });
  const lat = r[10]; const lon = r[11];
  const whole = r[3] === 'country' || r[3] === 'dependency';
  /* About 2,500 people to the square kilometre, and never less than 4 km: a
     town whose edge nobody drew still has businesses round it. */
  const radius = Math.min(40, Math.max(4, Math.sqrt((r[9] || 5000) / 2500 / Math.PI)));
  let box: Place['box'] = null;
  if (!whole && rings.length) {
    box = [90, 180, -90, -180];
    for (const ring of rings) for (const [a, b] of ring) box = [Math.min(box[0], a), Math.min(box[1], b), Math.max(box[2], a), Math.max(box[3], b)];
  } else if (!whole) {
    const dLat = radius / KM; const dLon = dLat / Math.max(0.1, Math.cos(lat * Math.PI / 180));
    box = [lat - dLat, lon - dLon, lat + dLat, lon + dLon];
  }
  return { name: r[2], kind: r[3], cc: r[5], region: r[3] === 'region' ? r[6] : '', regionName: r[7], lat, lon, box, rings, radius };
}

export function inPlace(p: Place, lat: number, lon: number): boolean {
  if (!p.box) return true;
  if (lat < p.box[0] || lat > p.box[2] || lon < p.box[1] || lon > p.box[3]) return false;
  if (!p.rings.length) return km(p, { lat, lon }) <= p.radius;
  return p.rings.some(ring => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ay, ax] = ring[i]; const [by, bx] = ring[j];
      if ((ay > lat) !== (by > lat) && lon < ((bx - ax) * (lat - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  });
}

async function named(b: PlacesBucket, prefix: string, key: string): Promise<Raw[]> {
  if (!key) return [];
  const v = new DataView(await part(b, `${prefix}gaz.idx`, shardOf(key) * 12, 12));
  const len = v.getUint32(8, true);
  if (!len) return [];
  const all = JSON.parse(await gunzip(await part(b, `${prefix}gaz.d${v.getUint32(0, true)}`, v.getUint32(4, true), len))) as Raw[];
  return all.filter(r => r[0] === key);
}

/**
 * A typed place → the one it means, or null.
 *
 * "Richmond, Virginia", "London Ontario", "Leeds UK" and "Texas" all work: the
 * words after the name must be its state, county or country, or a place it
 * is inside. A qualifier that fits none of the candidates is not ignored —
 * the wrong Richmond is worse than asking another directory.
 */
export async function resolvePlace(b: PlacesBucket, prefix: string, typed: string): Promise<Place | null> {
  const clean = typed.replace(/^\s*(the|greater metro|all of|anywhere in)\s+/i, '').replace(/\s+(area|metro area|region)\s*$/i, '');
  const best = (rs: Raw[]) => [...rs].sort((a, z) => weight(z) - weight(a))[0];
  /* Many a city is a point with a population, while its edge is drawn on the
     district of the same name (Leeds). That edge is used when it holds the
     point and is about the city's size: a county ten times wider is not it. */
  const drawn = async (r: Raw): Promise<Place> => {
    const p = toPlace(r);
    if (p.rings.length || !p.box || r[3] !== 'locality') return p;
    const same = (await named(b, prefix, r[0])).filter(o => ['county', 'localadmin', 'borough'].includes(o[3]) && o[5] === r[5] && o[12]).map(toPlace)
      .find(o => inPlace(o, p.lat, p.lon) && (o.box![2] - o.box![0]) * KM < p.radius * 6);
    return same ? { ...p, rings: same.rings, box: same.box } : p;
  };
  const country = async (key: string) => {
    const cc = COUNTRY[key];
    return cc ? (await named(b, prefix, placeKey(new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) ?? ''))).filter(r => r[3] === 'country' && r[5] === cc) : [];
  };
  const lookup = async (key: string) => { const c = await country(key); return c.length ? c : named(b, prefix, key); };

  const narrowed = async (name: string, quals: string[]): Promise<Raw | null> => {
    let rs = await lookup(name);
    for (const q of quals) {
      if (!rs.length) return null;
      const fits = rs.filter(r => r[5] === COUNTRY[q] || placeKey(r[7]) === q || placeKey(r[8]) === q
        || (q.length <= 3 && (r[6].slice(3).toLowerCase() === q || r[5].toLowerCase() === q)));
      if (fits.length) { rs = fits; continue; }
      const outer = (await lookup(q)).sort((a, z) => weight(z) - weight(a)).slice(0, 4).map(toPlace);
      rs = rs.filter(r => outer.some(o => o.cc === r[5] && (o.box === null || inPlace(o, r[10], r[11]) || km(o, { lat: r[10], lon: r[11] }) <= o.radius)));
    }
    return best(rs) ?? null;
  };

  const bits = clean.split(',').map(placeKey).filter(Boolean);
  if (!bits.length) return null;
  if (bits.length > 1) { const r = await narrowed(bits[0], bits.slice(1)); return r ? drawn(r) : null; }
  const all = await lookup(bits[0]);
  if (all.length) return drawn(best(all));
  const w = bits[0].split(' ');
  for (let i = w.length - 1; i > 0 && i >= w.length - 3; i--) {
    const r = await narrowed(w.slice(0, i).join(' '), [w.slice(i).join(' ')]);
    if (r) return drawn(r);
  }
  return null;
}

/* ── The search ── */

export interface PlacesSearch {
  ok: boolean;
  prospects: Prospect[];
  /** The next page, as `pl:<member>`; '' when there is none. */
  next: string;
  /** `no_index`, `no_country`, `no_category`, `not_found`, `too_wide`, `unreadable`: ask another directory. */
  code: string;
  /** The day the data was published, `2026-12-16`. */
  asOf: string;
  cc: string;
  /** The place it searched, in full ("Kent, Washington, United States"), because a name can be two places. */
  where: string;
}
const no = (code: string): PlacesSearch => ({ ok: false, prospects: [], next: '', code, asOf: '', cc: '', where: '' });

function inFull(p: Place): string {
  const country = new Intl.DisplayNames(['en'], { type: 'region' }).of(p.cc) ?? p.cc;
  return [...new Set([p.name, p.kind === 'country' || p.kind === 'region' ? '' : p.regionName, country])].filter(Boolean).join(', ');
}

export const PLACES_TOKEN = /^pl:\d{1,7}$/;

const UNSURE = 3;
/** What is shown before what: email, website, an address with a doubt, phone. */
const ORDER = [0, 1, 3, 2];

interface Member { tier: number; rank: number; part: number; off: number; len: number; path: string }
interface Entry { group: Group; box: number[]; rows: number; part: number; off: number; len: number }

/* The index entries of some category groups. Neighbouring groups are
   neighbouring records, so a whole family of categories is usually one read. */
async function entries(b: PlacesBucket, at: string, cc: string, groups: Group[]): Promise<Entry[]> {
  const runs: Group[][] = [];
  for (const g of groups) {
    const last = runs.at(-1);
    const end = last?.at(-1);
    if (last && end && g[2] - (end[2] + end[3]) < 400) last.push(g); else runs.push([g]);
  }
  const out: Entry[] = [];
  for (let i = 0; i < runs.length; i += 6) {
    const got = await Promise.all(runs.slice(i, i + 6).map(async r => {
      const from = r[0][2]; const to = r.at(-1)![2] + r.at(-1)![3];
      return { r, from, v: new DataView(await part(b, `${at}${cc}.idx`, from * ENTRY, (to - from) * ENTRY)) };
    }));
    for (const { r, from, v } of got) for (const group of r) for (let n = group[2]; n < group[2] + group[3]; n++) {
      const o = (n - from) * ENTRY;
      out.push({
        group, box: [0, 4, 8, 12].map(k => v.getInt32(o + k, true) / 1e6),
        off: v.getUint32(o + 16, true), len: v.getUint32(o + 20, true), rows: v.getUint16(o + 24, true), part: v.getUint16(o + 26, true),
      });
    }
  }
  return out;
}
const apart = (box: number[], w: Place['box']) => !!w && (box[2] < w[0] || box[0] > w[2] || box[3] < w[1] || box[1] > w[3]);

function toProspect(line: string, path: string): { p: Prospect; region: string } | null {
  const [id, name, email, phone, website, street, town, postcode, region, lat, lon, note = ''] = line.split('\t');
  if (!id || !name) return null;
  /* Written in an address where people write it, and nowhere else: nobody in Leeds is in "ENG". */
  const state = /^(US|CA|AU)-/.test(region) ? region.slice(3) : '';
  return {
    region,
    p: {
      ...(note === 'u' ? { doubt: 'closed' as const } : note[0] === 'f' ? { doubt: 'older' as const, seen: note.slice(1) } : {}),
      /* Foursquare's ids are 24 characters, Overture's 32. */
      ref: `${id.length === 24 ? 'foursquare' : 'overture'}:${id}`, source: 'free', name, email, phone,
      website: website && !/^https?:\/\//i.test(website) ? `https://${website}` : website,
      address: [street, town, [state, postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ').slice(0, 200),
      category: path.slice(path.lastIndexOf('/') + 1).replace(/_/g, ' '),
      lat: Number(lat), lon: Number(lon),
    },
  };
}

/**
 * `sureOnly` leaves out the addresses with a doubt about them. The daily
 * finders ask for that: what they find is written to with nobody looking first,
 * and bounces are paid for with the customer's sending reputation.
 */
export async function searchPlaces(env: Env, trade: string, place: string, pageToken = '', sureOnly = false): Promise<PlacesSearch> {
  if (!env.PLACES) return no('no_index');
  try {
    return await run(env.PLACES as unknown as PlacesBucket, trade, place, pageToken, env, sureOnly);
  } catch (e) {
    /* A bucket having a bad minute is not the customer's problem: the
       directories that were here before it still answer. */
    console.error('places index', e);
    return no('unreadable');
  }
}

async function run(b: PlacesBucket, trade: string, place: string, pageToken: string, env: Env, sureOnly: boolean): Promise<PlacesSearch> {
  const cur = await current(b);
  if (!cur) return no('no_index');
  const at = cur.prefix;
  const cats = await remembered(`${at}cats`, 3_600_000, () => whole<[string, number][]>(b, `${at}cats.json`));
  const nodes = matchTrade(trade, cats ?? []);
  if (!nodes.length) return no('no_category');
  const where = await resolvePlace(b, at, place);
  if (!where) return no('not_found');
  if (!cur.countries[where.cc]) return no('no_country');

  const man = await remembered(`${at}${where.cc}`, 3_600_000, () => whole<{ g: Group[] }>(b, `${at}${where.cc}.json`));
  const groups = (man?.g ?? [])
    .filter(g => !(sureOnly && g[1] === UNSURE) && isOf(g[0], nodes));
  const asOf = cur.release.slice(0, 10);
  const none: PlacesSearch = { ok: true, prospects: [], next: '', code: '', asOf, cc: where.cc, where: inFull(where) };
  if (!groups.length) return none;
  if (groups.reduce((n, g) => n + g[3], 0) > MAX_RECORDS) return no('too_wide');

  const members: Member[] = [];
  for (const { group: g, box, rows, off, len, part: p } of await entries(b, at, where.cc, groups)) {
    if (apart(box, where.box)) continue;
    const wide = Math.max(0.01, box[2] - box[0]) * Math.max(0.01, box[3] - box[1]);
    /* Round a town, nearest its middle first. Over a state or a country,
       where businesses are thickest first: its cities. */
    const rank = where.box && !where.region
      ? km(where, { lat: Math.min(Math.max(where.lat, box[0]), box[2]), lon: Math.min(Math.max(where.lon, box[1]), box[3]) })
      : wide / rows;
    members.push({ tier: ORDER.indexOf(g[1]), rank, off, len, part: p, path: g[0] });
  }
  /* The order is the same for every page of a search, which is all a page
     token needs to be a position in it. */
  members.sort((a, z) => a.tier - z.tier || a.rank - z.rank || a.part - z.part || a.off - z.off);

  let pos = PLACES_TOKEN.test(pageToken) ? Number(pageToken.slice(3)) : 0;
  const stop = pos + MAX_READS;
  const prospects: Prospect[] = [];
  while (pos < members.length && pos < stop && prospects.length < PAGE) {
    const batch = members.slice(pos, Math.min(pos + 4, stop));
    const lines = await Promise.all(batch.map(async m => gunzip(await part(b, `${at}${where.cc}.d${m.part}`, m.off, m.len))));
    for (let i = 0; i < batch.length && prospects.length < PAGE; i++, pos++) {
      for (const line of lines[i].split('\n')) {
        const r = toProspect(line, batch[i].path);
        if (!r) continue;
        /* The record's own state decides when it has one: a simplified border
           is a few hundred metres out, and the address is not. */
        const inside = where.region && r.region ? r.region === where.region : inPlace(where, r.p.lat, r.p.lon);
        if (inside) prospects.push({ ...r.p, country: where.cc });
      }
    }
  }
  return { ...none, prospects: await withoutRemoved(env, prospects), next: pos < members.length ? `pl:${pos}` : '' };
}

/* ── How many there are, without reading them all ── */

export interface PlacesCount {
  ok: boolean;
  /** Businesses that publish an email address; and those with a website we could look for one on. */
  emails: number;
  websites: number;
  /** There are more than that: the rest was not counted. */
  more: boolean;
  /** The kinds of business the index has a category for. The others were not counted. */
  trades: string[];
}

/** Members read to settle who is inside a boundary, for one count. */
const COUNT_READS = 24;

/**
 * How many businesses of these kinds are in these places.
 *
 * A member whose whole box is inside the place is counted from the index alone;
 * one that crosses the edge is read. Past `COUNT_READS` of those the count
 * stops and says there are more: a number a customer decides on is better too
 * low than too high. Addresses with a doubt about them are not
 * counted: the search behind this does not use them either.
 */
export async function countPlaces(env: Env, trades: string[], places: string[]): Promise<PlacesCount> {
  const none: PlacesCount = { ok: false, emails: 0, websites: 0, more: false, trades: [] };
  const b = env.PLACES as unknown as PlacesBucket | undefined;
  if (!b) return none;
  try {
    const cur = await current(b);
    if (!cur) return none;
    const at = cur.prefix;
    const cats = await remembered(`${at}cats`, 3_600_000, () => whole<[string, number][]>(b, `${at}cats.json`)) ?? [];
    const known = trades.map(t => ({ t, nodes: matchTrade(t, cats) })).filter(x => x.nodes.length);
    const nodes = known.flatMap(x => x.nodes);
    const found = (await Promise.all(places.map(p => resolvePlace(b, at, p)))).filter((p): p is Place => !!p && !!cur.countries[p.cc]);
    const out: PlacesCount = { ok: true, emails: 0, websites: 0, more: false, trades: known.map(x => x.t) };
    if (!nodes.length) return out;
    let reads = COUNT_READS;
    for (const cc of new Set(found.map(p => p.cc))) {
      const here = found.filter(p => p.cc === cc);
      const man = await remembered(`${at}${cc}`, 3_600_000, () => whole<{ g: Group[] }>(b, `${at}${cc}.json`));
      const groups = (man?.g ?? []).filter(g => g[1] < 2 && isOf(g[0], nodes));
      const add = (tier: number, n: number) => { if (tier === 0) out.emails += n; else out.websites += n; };
      if (here.some(p => !p.box)) { for (const g of groups) add(g[1], g[4]); continue; }
      if (groups.reduce((n, g) => n + g[3], 0) > MAX_RECORDS) { out.more = true; continue; }
      const edge: Entry[] = [];
      for (const e of await entries(b, at, cc, groups)) {
        const near = here.filter(p => !apart(e.box, p.box));
        if (!near.length) continue;
        const [s, w, n, o] = e.box;
        const corners: [number, number][] = [[s, w], [s, o], [n, w], [n, o], [(s + n) / 2, (w + o) / 2]];
        if (near.some(p => corners.every(([la, lo]) => inPlace(p, la, lo)))) add(e.group[1], e.rows); else edge.push(e);
      }
      /* Those with an address first: that is the number people decide on. */
      edge.sort((a, z) => a.group[1] - z.group[1]);
      const some = edge.slice(0, reads);
      reads -= some.length;
      if (edge.length > some.length) out.more = true;
      for (let i = 0; i < some.length; i += 6) {
        const text = await Promise.all(some.slice(i, i + 6).map(async e => ({ e, t: await gunzip(await part(b, `${at}${cc}.d${e.part}`, e.off, e.len)) })));
        for (const { e, t } of text) for (const line of t.split('\n')) {
          const r = toProspect(line, e.group[0]);
          if (r && here.some(p => (p.region && r.region ? r.region === p.region : inPlace(p, r.p.lat, r.p.lon)))) add(e.group[1], 1);
        }
      }
    }
    return out;
  } catch (e) {
    console.error('places count', e);
    return none;
  }
}

export interface PlaceFound {
  /** `loaded` false: the place is real and we hold no businesses there yet. `unreadable`: nothing could be looked up. */
  code: 'ok' | 'not_found' | 'not_loaded' | 'unreadable';
  name: string; cc: string; country: string;
  /** The place round it, to widen to; '' for a country. */
  wider: string;
}
/** What a typed place means, in full, and what is round it. */
export async function placeFor(env: Env, typed: string): Promise<PlaceFound> {
  const none = (code: PlaceFound['code']): PlaceFound => ({ code, name: '', cc: '', country: '', wider: '' });
  const b = env.PLACES as unknown as PlacesBucket | undefined;
  if (!b) return none('unreadable');
  try {
    const cur = await current(b);
    if (!cur) return none('unreadable');
    const p = await resolvePlace(b, cur.prefix, typed);
    if (!p) return none('not_found');
    const country = new Intl.DisplayNames(['en'], { type: 'region' }).of(p.cc) ?? p.cc;
    const name = inFull(p);
    const wider = p.kind === 'country' || p.kind === 'dependency' ? '' : p.kind === 'region' || !p.regionName || p.regionName === p.name || !/\p{Script=Latin}/u.test(p.regionName) ? country : `${p.regionName}, ${country}`;
    return { code: cur.countries[p.cc] ? 'ok' : 'not_loaded', name, cc: p.cc, country, wider };
  } catch (e) {
    console.error('place', e);
    return none('unreadable');
  }
}

/**
 * Anybody who asked to be removed stays out of this too.
 *
 * The owner's "Remove a person who asks" writes the address to `ld_removed`
 * in the library's database; one request should be enough. If that list
 * cannot be read nobody is shown an address: a removal quietly undone is
 * worse than a page without emails.
 */
async function withoutRemoved(env: Env, list: Prospect[]): Promise<Prospect[]> {
  const gone = await removedOf(env, list.map(p => p.email));
  return gone ? list.filter(p => !gone.has(p.email)) : list.map(p => ({ ...p, email: '' }));
}
/** Which of these asked to be taken out everywhere. Null: it could not be read, and then nobody may be assumed not to be there. */
export async function removedOf(env: Env, all: string[]): Promise<Set<string> | null> {
  const emails = [...new Set(all.filter(Boolean))], gone = new Set<string>();
  if (!env.LEADS || !emails.length) return gone;
  try {
    for (let i = 0; i < emails.length; i += 90) {
      const some = emails.slice(i, i + 90);
      const r = await env.LEADS.prepare(`SELECT dedupe FROM ld_removed WHERE dedupe IN (${some.map(() => '?').join(',')})`).bind(...some).all<{ dedupe: string }>();
      for (const x of r.results) gone.add(x.dedupe);
    }
    return gone;
  } catch (e) {
    /* No table yet means nobody has ever been removed. */
    return /no such table/i.test(String(e)) ? gone : null;
  }
}
