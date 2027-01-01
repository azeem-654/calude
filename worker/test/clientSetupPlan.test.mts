/** The set-up's own rules, without a database (`npm run test:setupplan`). */
import { answerOf, apartPlaces, bestGroup, business, cleanAnswers, companyKeys, countryNamed, coveredBy, groupsKey, isRival, lookAgain, lookKey, newLook, ownSite, pagesToRead, placeLabel, rankGroups, searchesFor, type Found, type Group, type Lead } from '../src/lib/clientSetupPlan';

let bad = 0; let good = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) good++; else bad++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : ` — ${JSON.stringify(d)}`}`); };

const a = cleanAnswers({ name: ' ABC\u0000 Roofing ', services: ['Roof repair', 'Roof repair', ''], logo: 'data:image/svg+xml;base64,AAAA', places: [{ name: 'Dallas', cc: 'US', wider: 'Texas' }, { name: 'Dallas', cc: 'US' }, { name: 'x', cc: 'usa' }],
  size: 'huge', fit: { 'overture:1': 'good', 'overture:2': 'maybe', '<b>': 'bad' }, nonsense: 1 });
ok('answers are clipped to their shape', a.name === 'ABC Roofing' && a.services?.length === 1 && a.logo === '' && a.places?.length === 1 && a.size === 'any' && JSON.stringify(a.fit) === '{"overture:1":"good"}' && !('nonsense' in a), a);
ok('only what was sent is changed', !('what' in a) && !('picked' in a));

const f: Found = { about: { name: 'ABC', what: 'Roofs', services: ['Repair', 'New roofs'], first: 'New roofs', firstWhy: '', trade: 'roofers', customers: '', places: [], lost: [] } };
ok('what they have not said is what we found', business({}, f).first === 'New roofs' && business({ services: ['Repair'] }, f).first === 'Repair' && business({ name: '' }, f).name === '');
ok('a different place is different work; the same answers are not', groupsKey({}, f) === groupsKey({}, f) && groupsKey({ places: [{ name: 'Leeds', cc: 'GB', wider: '' }] }, f) !== groupsKey({}, f));
ok('choosing in another order is the same choice', lookKey({ picked: ['a', 'b'] }, f) === lookKey({ picked: ['b', 'a'] }, f) && lookKey({ picked: ['a'] }, f) !== lookKey({ picked: ['b'] }, f));

const html = `<a href="/">Home</a><a href="/services/">Services</a><a href="/about-us">About</a><a href="https://other.test/services">Partner</a><a href="/brochure.pdf">Our services</a>
  <a href="/login">Login</a><a href="/services/#top">Services again</a><a href="/areas-we-cover">Areas</a><a href="/contact">Contact</a><a href="/pricing">Prices</a><a href="mailto:a@b.test">Mail</a>`;
const pages = pagesToRead(html, 'https://abc.test/');
ok('reads the pages that say what is sold and where, on its own site', pages[0] === 'https://abc.test/services/' && pages.length === 4 && pages.every(p => p.startsWith('https://abc.test/')) && !pages.some(p => /login|pdf/.test(p)), pages);

const one = { name: 'Smith & Sons Ltd', email: 'info@smithsons.test', website: 'https://www.smithsons.test/leeds' };
const two = { name: 'Smith and Sons (Bradford)', email: 'bradford@smithsons.test', website: '' };
ok('a chain is one company', companyKeys(one).some(k => companyKeys(two).includes(k)));
ok('two people with a gmail address are not', !companyKeys({ name: 'A', email: 'a@gmail.com', website: '' }).some(k => companyKeys({ name: 'B', email: 'b@gmail.com', website: '' }).includes(k)));
ok('their own business and the ones they named are never written to', isRival(one, ['Smith and Sons'], { name: 'X', site: '' }) && isRival(one, ['smithsons.test'], { name: 'X', site: '' })
  && isRival(one, [], { name: 'X', site: 'https://smithsons.test' }) && !isRival(one, ['Smithfield'], { name: 'Smi', site: 'https://x.test' }));

const g = (id: string, fit: number, emails: number, trades = ['t']): Group => ({ id, title: id, who: '', why: '', fit, trades, count: { emails, websites: 0, more: false, trades } });
ok('the best fit with enough people is on; one with nobody is last', bestGroup([g('a', 95, 5), g('b', 80, 400), g('c', 99, 0)]) === 'b' && rankGroups([g('c', 99, 0), g('a', 95, 5), g('b', 80, 400)]).map(x => x.id).join() === 'a,b,c');
ok('…and when nowhere has enough, the best that has anybody', bestGroup([g('a', 95, 5), g('c', 99, 0)]) === 'a' && bestGroup([g('c', 99, 0)]) === '');
ok('two groups take turns', searchesFor([g('a', 1, 1, ['x', 'y']), g('b', 1, 1, ['z'])], [{ name: 'Leeds' }]).map(s => s.trade).join() === 'x,z,y');

const lead = (ref: string) => ({ ref }) as Lead;
const again = lookAgain({ ...newLook(), list: [lead('1'), lead('2')], pool: [lead('3')], rounds: 3 }, { 2: 'bad' });
ok('looking again keeps the good ones and drops the bad', again.list.length === 1 && again.list[0].ref === '1' && again.rounds === 0 && again.pool.length === 1);

const at = (name: string) => ({ name, cc: 'PK', wider: '' });
ok('a town inside a chosen country is not a second place', apartPlaces([at('Lahore, پنجاب, Pakistan'), at('Pakistan'), at('Dallas, Texas, United States'), at('Pakistan')]).map(p => p.name).join('|') === 'Pakistan|Dallas, Texas, United States');
ok('…and typing it says which one covers it', coveredBy([at('Texas, United States')], 'Dallas, Texas, United States') === 'Texas, United States' && coveredBy([at('Dallas, Texas, United States')], 'Texas, United States') === '');
ok('a province written only in its own script is not read out; a town is', placeLabel('Lahore, پنجاب, Pakistan') === 'Lahore, Pakistan' && placeLabel('Leeds, England, United Kingdom') === 'Leeds, England, United Kingdom' && placeLabel('東京, Japan') === '東京, Japan');
ok('a page on a directory is not their website', ownSite('https://www.phonebook.com.pk/x') === '' && ownSite('https://yellowstone.com') === 'https://yellowstone.com');

type Out = { out?: { i: number }[] };
ok('an answer is read whole, bare, or piece by piece', answerOf<Out>('{"out":[{"i":0},]}')?.out?.length === 1 && answerOf<Out>('```json\n[{"i":0},{"i":1}]\n```')?.out?.length === 2 && answerOf<Out>('{"out":[{"i":0,"why":"a "b" c"},{"i":1,"why":"ok"}]}')?.out?.[0]?.i === 1
  && answerOf<{ offer: string }>('[{"offer":"x"}]')?.offer === 'x' && answerOf('sorry') === null && answerOf('{"body":"cut off') === null);
ok('the country a website names most', countryNamed('Steel structures across Pakistan. Offices in Lahore, Pakistan. We once built in Oman.') === 'Pakistan' && countryNamed('Covering the UK and Ireland, from our UK depot') === 'United Kingdom' && countryNamed('We sell gloves. Call us.') === '');

console.log(`\n${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
