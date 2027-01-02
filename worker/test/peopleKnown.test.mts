/* What is kept of the supplier's people, and what they cost: the parts without a database. `npm run test:peopleplan`. */
import { CREDITS, KEEP, costOf, good, hopeless, jobsKey, usable, whoKey, type Known } from '../src/lib/peopleKnown';
import { LEADS_AT_MOST, inOrder, type Candidate } from '../src/lib/peoplePlan';

let bad = 0, n = 0;
const ok = (what: string, yes: boolean, got?: unknown) => { n++; if (!yes) { bad++; console.log('FAIL', what, got === undefined ? '' : JSON.stringify(got)); } };
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const k = (o: Partial<Known>): Known => ({ domain: 'acme.test', name: 'Ali Raza', role: 'Production Manager', profile: '', email: 'ali@acme.test', state: 'found', seen_at: ago(1), looked_at: ago(1), ...o });

ok('one person however their name is written', whoKey('Matthew T. Strong') === whoKey('MATTHEW STRONG') && whoKey('Engr. Ali Raza, MBA') === 'ali raza', whoKey('Matthew T. Strong'));
ok('no name, no key', whoKey('Sales Team') === '');
ok('the same question in another order is the same question', jobsKey(['Owner', 'CEO'], 'GB') === jobsKey(['ceo', 'Owner', 'owner'], 'gb') && jobsKey(['Owner'], 'GB') !== jobsKey(['Owner'], 'US'));
ok('a fresh address is used', good(k({})) && !good(k({ looked_at: ago(KEEP.address + 1) })) && !good(k({ state: 'bounced', email: '' })));
ok('no address lately: not asked again; after a month it is', hopeless(k({ state: 'none', email: '', looked_at: ago(KEEP.none - 1) })) && !hopeless(k({ state: 'none', email: '', looked_at: ago(KEEP.none + 1) })));
ok('one that came back is not bought again for half a year', hopeless(k({ state: 'bounced', email: '', looked_at: ago(KEEP.none + 1) })) && !hopeless(k({ state: 'bounced', email: '', looked_at: ago(KEEP.address + 1) })));

const site: Candidate[] = [{ name: 'Ali Raza', role: 'Plant Manager', email: '', from: 'site', how: '' }];
ok('confirmed there lately: usable, and marked as free', usable([k({})], [])[0]?.email === 'ali@acme.test' && usable([k({})], [])[0].saved === true);
ok('not confirmed for months: not assumed to be there still', usable([k({ seen_at: ago(KEEP.works + 1) })], []).length === 0);
ok('…unless their own website names them today', usable([k({ seen_at: ago(KEEP.works + 1) })], site).length === 1);
ok('known, with an address too old to trust: the name without it', usable([k({ looked_at: ago(KEEP.address + 1) })], [])[0]?.email === '');
const one = inOrder([...site, ...usable([k({})], site)], ['Plant Manager'])[0];
ok('the website’s name and the kept address are one person, free', one.email === 'ali@acme.test' && one.saved === true && one.how === 'supplier' && one.role === 'Plant Manager', one);
const other = inOrder(usable([k({ role: 'Head of Sales' })], []), ['Production Manager'])[0];
ok('a kept person with another job does not stop the search for the right one', !!other && other.fit <= LEADS_AT_MOST, other);

/* The first day with a real key: 10 addresses and 36 names, and the account said 10.72 credits. */
const c = costOf({ found: 10, rows: 36, saved: 0 }, 1_900);
ok('the real bill comes out', c.credits === 10.72 && Math.abs(c.cents - 20.368) < 0.001 && Math.abs(c.each - 2.0368) < 0.001, c);
const d = costOf({ found: 10, rows: 0, saved: 10 }, 975);
ok('reused ones halve the price of each', Math.abs(d.each - 0.4875) < 0.0001 && Math.abs(d.spared - 10 * CREDITS.address * 0.975) < 0.0001, d);
ok('nothing bought costs nothing', costOf({ found: 0, rows: 0, saved: 0 }, 1_900).each === 0);
console.log(`${n - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
