/**
 * The worldwide business index: the packed files, the trade, the place, the
 * pages and the people who asked to be left out.
 *
 *   npm run test:places
 *
 * The files under fixtures/places are written by the real builder from
 * invented rows (fixtures/places/make.py), so a format changed on one side
 * only fails here rather than on the testing site. The trades are checked
 * against the real list of categories, because a synonym pointing at a
 * category that does not exist finds nobody and looks like an empty town.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SAID, countPlaces, forgetPlaces, placeFor, matchTrade, placeKey, placesStatus, resolvePlace, searchPlaces, shardOf, type PlacesBucket } from '../src/lib/placesIndex';
import { coldEmailNote } from '../../src/services/emailRules';
import type { Env } from '../src/lib/db';

const out: string[] = [];
const ok = (n: string, p: boolean, d: unknown = '') => out.push(`${p ? 'PASS' : 'FAIL'}  ${n}${p ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`);
const here = fileURLToPath(new URL('./fixtures/places/', import.meta.url));

let reads = 0;
const bucket: PlacesBucket = {
  async get(key, opts) {
    reads++;
    let b: Buffer;
    try { b = readFileSync(`${here}index/${key}`); } catch { return null; }
    if (opts?.range) b = b.subarray(opts.range.offset, opts.range.offset + opts.range.length);
    const copy = new Uint8Array(b).buffer;
    return { arrayBuffer: async () => copy };
  },
};
/* The library's database, as far as this reads it: who asked to be removed. */
const leads = (gone: string[] | Error) => ({
  prepare: () => ({ bind: (...e: string[]) => ({ all: async () => {
    if (gone instanceof Error) throw gone;
    return { results: e.filter(x => gone.includes(x)).map(dedupe => ({ dedupe })) };
  } }) }),
});
const env = (o: Record<string, unknown> = {}) => ({ PLACES: bucket, ...o }) as unknown as Env;
const PRE = 'v/2026-01-01.0-2/';

/* ── The two halves agree ── */
/* fnv('leeds') % SHARDS, printed by build.py. */
const LEEDS = 8664;
ok('the hash matches build.py’s', shardOf('leeds') === LEEDS && (await resolvePlace(bucket, PRE, 'Leeds'))?.name === 'Leeds');
ok('names fold the same way', placeKey('  MÜNCHEN, Bayern ') === 'munchen bayern' && placeKey('São Paulo') === 'sao paulo' && placeKey('L’Aquila') === 'l aquila');

/* ── Places ── */
const at = async (t: string) => { const p = await resolvePlace(bucket, PRE, t); return p ? `${p.name}|${p.kind}|${p.cc}|${p.regionName}` : null; };
for (const [typed, want] of [
  ['Leeds', 'Leeds|locality|GB|England'], ['Leeds, UK', 'Leeds|locality|GB|England'], ['leeds england', 'Leeds|locality|GB|England'],
  ['Leeds, Alabama', 'Leeds|locality|US|Alabama'], ['Leeds AL', 'Leeds|locality|US|Alabama'],
  ['Richmond', 'Richmond|locality|US|Virginia'], ['Richmond, Virginia', 'Richmond|locality|US|Virginia'], ['Richmond, UK', 'Richmond|locality|GB|England'],
  ['Texas', 'Texas|region|US|'], ['TX', 'Texas|region|US|'], ['Austin, TX, USA', 'Austin|locality|US|Texas'],
  ['New York', 'New York|locality|US|New York'], ['New York City', 'New York|locality|US|New York'],
  ['the UK', 'United Kingdom|country|GB|'], ['USA', 'United States|country|US|'], ['Germany', 'Germany|country|DE|'],
  ['München', 'Munich|locality|DE|Bayern'], ['Munich, Germany', 'Munich|locality|DE|Bayern'],
] as const) { const g = await at(typed); ok(`"${typed}" is ${want}`, g === want, g); }
ok('a state that does not fit the town is not ignored', (await at('Bradford, Texas')) === null);
ok('a place nobody has heard of is not guessed at', (await at('Zzyzxville')) === null);

/* ── Trades, against the real categories ── */
const real = readFileSync(`${here}categories.txt`, 'utf8').trim().split(/\r?\n/).map(p => [p, 1] as [string, number]);
const nodes = new Set(real.flatMap(([p]) => p.split('/')));
const lost = [...new Set(SAID.flatMap(([, c]) => c.split(',')))].filter(c => !nodes.has(c.replace('$', '')));
ok('every synonym points at a category that exists', !lost.length, lost);
const cat = (t: string) => matchTrade(t, real).map(p => p.split('/').pop()).sort().join(',');
for (const [t, want] of [
  ['dentists', 'dental_clinic'], ['plumbers', 'plumbing'], ['roofers', 'ceiling_and_roofing_repair_and_service'], ['roofing companies', 'ceiling_and_roofing_repair_and_service'], ['bed and breakfasts', 'bed_and_breakfast'],
  ['real estate agents', 'real_estate_agent'], ['estate agents', 'real_estate_agent'], ['italian restaurants', 'italian_restaurant'], ['restaurants', 'restaurant'],
  ['law firms', 'attorney_or_law_firm'], ['cafés', 'cafe'], ['car dealers', 'auto_dealer'], ['hair salons', 'hair_salon'], ['florists', 'florist'],
  ['plumbers and electricians', 'electrician,plumbing'], ['HVAC contractors', 'hvac_service'], ['vets', 'veterinary_care'], ['gyms', 'gym'],
  ['commercial contractors', 'builder,building_or_construction_service,contractor'], ['industrial contractors', 'builder,building_or_construction_service,contractor'], ['commercial services', ''], ['flooring contractors', 'flooring_contractor'],
  ['food manufacturers', 'b2b_food_products,flour_mill,manufacturer$'], ['food processing companies', 'b2b_food_products,flour_mill,manufacturer$'], ['food and beverage manufacturers', 'b2b_food_products,flour_mill,manufacturer$'], ['manufacturers', 'manufacturer'], ['commercial printers', 'commercial_printer'],
  ['astronauts', ''], ['florists and astronauts', ''], ['companies', ''],
] as const) ok(`"${t}" searches ${want || 'nothing'}`, cat(t) === want, cat(t));

/* ── Searches ── */
{
  forgetPlaces(); reads = 0;
  const all: { name: string; email: string; website: string; ref: string; phone: string; doubt?: string; seen?: string }[] = [];
  let token = ''; let pages = 0; let first = 0; let cold = 0;
  do {
    const r = await searchPlaces(env(), 'dentists', 'Leeds', token);
    if (!pages) { first = r.prospects.length; cold = reads; ok('says when the details were published, and where', r.ok && r.asOf === '2026-01-01' && r.cc === 'GB', r); }
    all.push(...r.prospects as never[]); token = r.next; pages++;
  } while (token && pages < 20);
  ok('every dentist in Leeds, over several pages', all.length === 198 && pages > 1, [all.length, pages]);
  ok('nobody twice', new Set(all.map(p => p.ref)).size === all.length);
  ok('nobody from Bradford next door', !all.some(p => /Bradford/.test(p.name)));
  ok('orthodontists are dentists', all.some(p => /Braces/.test(p.name)));
  const kind = all.map(p => (p.doubt ? 2 : p.email ? 0 : p.website ? 1 : 3));
  ok('an email address first, then a website, then a doubtful address, then a phone', kind.every((k, i) => !i || k >= kind[i - 1]) && kind[0] === 0 && kind.at(-1) === 3);
  const maybe = all.filter(p => p.doubt);
  ok('the doubtful ones say why', maybe.length === 3 && maybe.filter(p => p.doubt === 'closed').length === 2 && maybe.some(p => p.doubt === 'older' && p.seen === '2024-03-01' && p.ref.startsWith('foursquare:')), maybe);
  ok('…and an address already held is not there twice', new Set(all.map(p => p.email).filter(Boolean)).size === all.filter(p => p.email).length);
  const braces = all.filter(p => p.name === 'Leeds Braces 1');
  ok('a sure business takes the address its less sure copy has', braces.length === 1 && !!braces[0].email && !braces[0].doubt, braces);
  const sure: { doubt?: string }[] = []; token = '';
  do { const r = await searchPlaces(env(), 'dentists', 'Leeds', token, true); sure.push(...r.prospects); token = r.next; } while (token);
  ok('the daily finders get none of them', sure.length === 195 && sure.every(p => !p.doubt), sure.length);
  ok('a page is a page', first >= 60 && first <= 140, first);
  ok('a first search is a handful of reads', cold <= 14, cold);
}
{
  const r = await searchPlaces(env(), 'roofers', 'Texas');
  const more = r.next ? await searchPlaces(env(), 'roofers', 'Texas', r.next) : null;
  const all = [...r.prospects, ...(more?.prospects ?? [])];
  ok('a whole state is one search', all.some(p => /Austin/.test(p.name)) && all.some(p => /Dallas/.test(p.name)), all.length);
  ok('its own state decides, not a rough border', !all.some(p => /Shreveport/.test(p.name)));
  ok('a row reads as a business', /^\d+ Example Street, Austin, TX$/.test(r.prospects[0].address) && r.prospects[0].category === 'roofing' && r.prospects[0].country === 'US' && r.prospects[0].source === 'free', r.prospects[0]);
}
ok('a town with no outline is searched around its middle', (await searchPlaces(env(), 'roofers', 'Richmond, VA')).prospects.length === 7);
{
  const p = await resolvePlace(bucket, PRE, 'Bradford');
  ok('a city with no outline takes its district’s', p?.kind === 'locality' && p.rings.length === 1 && p.box?.[1] === -2.05, p);
}
ok('says which place it searched', (await searchPlaces(env(), 'roofers', 'Richmond, VA')).where === 'Richmond, Virginia, United States');
ok('a whole country', (await searchPlaces(env(), 'plumbers', 'USA')).prospects.length === 3);

/* ── Counting without reading them all ── */
{
  forgetPlaces();
  const c = (t: string[], p: string[], e = env()) => countPlaces(e, t, p);
  const leeds = await c(['dentists'], ['Leeds']);
  ok('counts who publishes an address, and who has only a website', leeds.ok && leeds.emails === 151 && leeds.websites === 40 && !leeds.more, leeds);
  const both = await c(['dentists'], ['Leeds', 'Bradford']);
  ok('two places next to each other are counted once', both.emails === 181, both);
  ok('a place inside another is not counted twice', (await c(['dentists'], ['Leeds', 'England'])).emails === (await c(['dentists'], ['England'])).emails);
  const tx = await c(['roofers', 'astronauts'], ['Texas']);
  ok('a state, by the records’ own state; a kind nobody lists is left out and named so', tx.emails === 20 && tx.websites === 90 && tx.trades.join() === 'roofers', tx);
  ok('a whole country', (await c(['roofers'], ['USA'])).emails === 37);
  ok('a place it does not know counts nobody', (await c(['roofers'], ['Zzyzxville'])).emails === 0);
  ok('no index is not a count of nought', !(await c(['roofers'], ['Texas'], {} as Env)).ok);
  const w = async (t: string) => { const p = await placeFor(env(), t); return [p.code, p.name, p.wider].join('|'); };
  ok('a town says what is round it', (await w('austin')) === 'ok|Austin, Texas, United States|Texas, United States', await w('austin'));
  ok('a state widens to its country', (await w('Texas')) === 'ok|Texas, United States|United States', await w('Texas'));
  ok('a country cannot be widened; one not loaded says so; nonsense is not found', (await w('UK')).endsWith('|') && (await w('Munich')).startsWith('not_loaded|Munich') && (await w('Zzyzxville')).startsWith('not_found'));
}

/* ── Not knowing is said, so the older directories are asked ── */
for (const [why, e, t, p, code] of [
  ['no bucket', {} as Env, 'dentists', 'Leeds', 'no_index'],
  ['an empty bucket', { PLACES: { get: async () => null } } as unknown as Env, 'dentists', 'Leeds', 'no_index'],
  ['a trade with no category', env(), 'astronauts', 'Leeds', 'no_category'],
  ['a place it cannot find', env(), 'dentists', 'Zzyzxville', 'not_found'],
  ['a country not loaded', env(), 'dentists', 'Munich', 'no_country'],
  ['a bucket that fails', { PLACES: { get: async () => { throw new Error('down'); } } } as unknown as Env, 'dentists', 'Leeds', 'unreadable'],
] as const) { forgetPlaces(); const r = await searchPlaces(e, t, p); ok(`${why} answers ${code}`, !r.ok && r.code === code && !r.prospects.length, r); }

/* ── Removals ── */
forgetPlaces();
{
  const some = (await searchPlaces(env(), 'dentists', 'Leeds')).prospects;
  const r = await searchPlaces(env({ LEADS: leads([some[0].email]) }), 'dentists', 'Leeds');
  ok('somebody who asked to be removed is not shown', r.prospects.length === some.length - 1 && !r.prospects.some(p => p.ref === some[0].ref));
  ok('no list yet means nobody was removed', (await searchPlaces(env({ LEADS: leads(new Error('D1_ERROR: no such table: ld_removed')) }), 'dentists', 'Leeds')).prospects[0].email !== '');
  ok('a list that cannot be read shows no address', (await searchPlaces(env({ LEADS: leads(new Error('busy')) }), 'dentists', 'Leeds')).prospects.every(p => !p.email));
}
{
  const s = await placesStatus(env());
  ok('the status counts what is loaded', s?.countries === 2 && s.businesses === 360 && s.emails === 223, s);
}

/* ── The country's rule on cold email ── */
ok('Germany is said to need consent', /^Germany generally requires consent/.test(coldEmailNote(['DE', 'DE', undefined])));
ok('two countries read as two', /^Canada and Germany generally require consent/.test(coldEmailNote(['DE', 'CA', 'US'])));
ok('the UK is said to differ for sole traders', /sole traders/.test(coldEmailNote(['GB'])));
ok('nothing is said about a country we know nothing particular about', coldEmailNote(['US', 'BR', undefined]) === '');

console.log(out.join('\n'));
const bad = out.filter(l => l.startsWith('FAIL')).length;
console.log(`\n${out.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
