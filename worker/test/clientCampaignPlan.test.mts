/** The client finder's campaigns, the pure half (lib/clientCampaignPlan.ts). `npm run test:campaignplan` */
import {
  NO_BRIEF, NO_COUNTS, apply, campaignView, changesTo, cleanBrief, cleanRows, effect, inWords, narrower, nextJob, real, shouldReword, stateOf, undo,
  type Brief, type CampaignRow, type Op,
} from '../src/lib/clientCampaignPlan';

let good = 0, bad = 0;
const ok = (n: string, c: unknown, d?: unknown) => { if (c) good++; else { bad++; console.log(`FAIL ${n}`, d === undefined ? '' : JSON.stringify(d)); } };
const place = (name: string) => ({ name, cc: 'US', wider: '' });
const TX = place('Texas, United States'), AUSTIN = place('Austin, Texas, United States'), DALLAS = place('Dallas, Texas, United States'), OHIO = place('Ohio, United States');
const B: Brief = { ...NO_BRIEF, offer: 'Roof checks', places: [TX, OHIO], trades: ['hotels', 'motels'], must: ['has its own building'] };

ok('a brief from outside is clipped to its shape', (() => { const b = cleanBrief({ trades: ['Hotels', 'hotels', '', 7], places: [{ name: 'X' }, { name: 'Y', cc: 'US' }], size: 'huge', offer: 'a'.repeat(900), evil: 1 }); return b.trades.join() === 'Hotels,7' && b.places.length === 1 && b.size === 'any' && b.offer.length === 400 && !('evil' in b); })());
ok('a box that was not sent is not a change', changesTo(B, {}).length === 0 && changesTo(B, { trades: ['Hotels', 'motels'] }).length === 0);
const swap = changesTo(B, { trades: ['hotels', 'inns'], size: 'small' });
ok('what went in and what came out', JSON.stringify(swap) === JSON.stringify([{ field: 'trades', add: ['inns'], out: ['motels'] }, { field: 'size', to: 'small', was: 'any' }]), swap);
ok('undo gives back exactly what there was', (() => { const a = apply(B, swap), z = apply(a, undo(swap)); return [...z.trades].sort().join() === 'hotels,motels' && z.size === 'any'; })());
ok('the same change twice is nothing the second time', real(apply(B, swap), swap).length === 0);
ok('taking out what is not there is nothing', real(B, [{ field: 'not', add: [], out: ['x'] }]).length === 0);
ok('a narrower place takes the wider one out', narrower(B, [AUSTIN]).map(p => p.name).join() === TX.name && narrower(B, [place('Leeds')]).length === 0);

const only: Op[] = [{ field: 'places', add: [AUSTIN], out: [TX] }];
const fx = effect(B, only);
ok('only those found in the place taken out are turned away', fx.drops('hotels|texas, united states') && !fx.drops('hotels|ohio, united states') && fx.search && !fx.recheck);
const wide = effect({ ...B, places: [AUSTIN, DALLAS] }, [{ field: 'places', add: [TX], out: [] }]);
ok('a wider place keeps everybody found inside it', !wide.drops('hotels|austin, texas, united states') && wide.search);
ok('a kind taken out turns away those found as it', effect(B, [{ field: 'trades', add: [], out: ['motels'] }]).drops('Motels|ohio, united states'));
const strict = effect(B, [{ field: 'not', add: ['a franchise'], out: [] }]);
ok('a stricter rule looks at those waiting again, and turns nobody away unread', strict.recheck && !strict.search && !strict.drops('hotels|texas, united states'));
ok('a rule taken off searches again, and looks at nobody twice', (e => e.search && !e.recheck)(effect(B, [{ field: 'must', add: [], out: ['has its own building'] }])));
ok('new words about the offer change nobody', (e => !e.search && !e.recheck)(effect(B, [{ field: 'offer', to: 'x', was: 'Roof checks' }])));
ok('said in words', inWords([...only, { field: 'not', add: ['a franchise'], out: [] }]).join(' / ') === 'Look in Austin, Texas, United States / Stop looking in Texas, United States / New rule, must not be: a franchise', inWords(only));

const C = (o: object) => ({ ...NO_COUNTS, ...o });
const count = { emails: 300, websites: 0, more: false, trades: ['hotels'] };
ok('no place, no search', nextJob('find', { ...B, places: [] }, {}, C({}), 50) === '');
ok('counted, then searched', nextJob('find', B, {}, C({}), 50) === 'count' && nextJob('find', B, { count }, C({}), 50) === 'find');
ok('it stops when there are enough to ask about, and writes one example', nextJob('find', B, { count }, C({ waiting: 30, approved: 20 }), 50) === 'write' && nextJob('find', B, { count, email: null }, C({ waiting: 50 }), 50) === '');
ok('nobody there: other words once, and it does not search for ever', nextJob('find', B, { count: { ...count, emails: 0 } }, C({}), 50) === 'reword' && nextJob('find', B, { reworded: [], count: { ...count, emails: 0 } }, C({}), 50) === '');
ok('read enough without finding enough: it stops', nextJob('find', B, { count, tired: true, email: null }, C({ waiting: 4 }), 50) === '');
ok('those to look at again come before new ones', nextJob('find', B, { count }, C({ checking: 3 }), 50) === 'recheck');
ok('whoever fits: the right person there is looked for, before more are searched', nextJob('find', B, { count }, C({ finding: 3 }), 50) === 'who' && nextJob('find', B, { count }, C({ finding: 3, checking: 1 }), 50) === 'recheck');
ok('with a supplier of people, a business with only a website is worth a search', nextJob('find', B, { count: { ...count, emails: 0, websites: 9 } }, C({}), 50) === 'reword' && nextJob('find', B, { sites: true, count: { ...count, emails: 0, websites: 9 } }, C({}), 50) === 'find');
const jobs = effect(B, [{ field: 'roles', add: ['Owner'], out: [] }]), named = effect(B, [{ field: 'reach', to: 'person', was: 'any' }]), open = effect({ ...B, reach: 'person' }, [{ field: 'reach', to: 'any', was: 'person' }]);
ok('another job: the same businesses, other people', jobs.people && !jobs.search && !jobs.recheck && !jobs.named, jobs);
ok('only named people: those without go; taken back, they are searched for again', named.named && !named.search && !named.people && open.search && !open.named, [named, open]);
ok('both are said in words', inWords([{ field: 'roles', add: ['Owner'], out: ['Buyer'] }, { field: 'reach', to: 'person', was: 'any' }]).join(' / ') === 'Write to this job: Owner / Stop writing to this job: Buyer / Who gets it: Only people with a work address of their own', inWords([{ field: 'roles', add: ['Owner'], out: ['Buyer'] }]));
ok('a brief from before has neither, and reads the same', (b => !b.roles.length && b.reach === 'any')(cleanBrief({ offer: 'x' })) && cleanBrief({ reach: 'person', roles: ['Owner', 'owner'] }).roles.length === 1);
ok('their own list is checked, never searched for', nextJob('import', NO_BRIEF, {}, C({ checking: 3 }), 50) === 'mail' && nextJob('import', NO_BRIEF, { email: null }, C({ waiting: 3 }), 50) === '');
ok('an example somebody asked for is next', nextJob('find', B, { count, writeFor: 'r' }, C({ waiting: 1 }), 50) === 'write');
ok('few passed: reworded, once', shouldReword({ round: { judged: 12, kept: 2 } }) && !shouldReword({ round: { judged: 12, kept: 8 } }) && !shouldReword({ reworded: [], round: { judged: 12, kept: 0 } }));
ok('people waiting are waiting whatever else', stateOf({ status: 'on', job: '', failed: '', counts: C({ waiting: 1, approved: 9 }), needs: '' }) === 'review' && stateOf({ status: 'stopped', job: '', failed: '', counts: C({ waiting: 1 }), needs: '' }) === 'stopped');

const r = cleanRows([{ email: ' Ann@Hotel.com ', company: 'Hotel', person: 'Ann Lee' }, { email: 'ann@hotel.com' }, { email: 'nope' }, { email: '=HYPERLINK("x")@a.com' }, { email: 'b@c.co', website: 'javascript:alert(1)' }]);
ok('a list: one of each address, and what cannot be written to is counted', r.rows.length === 2 && r.twice === 1 && r.bad === 2 && r.rows[0].email === 'ann@hotel.com', r);
ok('a list: a link that is not a website is dropped', r.rows[1].website === '' && r.rows[1].company === 'c.co', r.rows[1]);

const row = { id: 'cc-1', kind: 'find', status: 'on', brief: JSON.stringify(B), work: JSON.stringify({ count, look: { tokens: [], searches: 1, refs: ['secret'], pool: [{ email: 'hidden@x.com' }], list: [], rounds: 0, removed: { same: 0, dead: 0, notfit: [] }, dry: false }, email: { ref: 'a', body: 'b', key: 'older' } }), job: '', failed: '' } as unknown as CampaignRow;
const v = campaignView(row, C({ waiting: 2 }));
ok('the browser is not given people nobody has checked', !JSON.stringify(v).includes('hidden@x.com'));
ok('an email written before the offer changed says so', v.email?.old === true && v.state === 'review');

console.log(`\n${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
