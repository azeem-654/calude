/** Who to write to at a company: the rules (npm run test:peopleplan). */
import { FITS, TOP_JOBS, branchPage, cleanWho, fromIcypeas, inOrder, itsOwn, jobFit, jobLines, nameOf, patternIn, patternOf, peopleLinks, proven, samePerson, spell, together, worksThere, type Candidate } from '../src/lib/peoplePlan';

let bad = 0;
const ok = (what: string, yes: boolean, got?: unknown) => { console.log(`${yes ? 'ok  ' : 'FAIL'} ${what}${yes || got === undefined ? '' : `\n     got ${JSON.stringify(got)}`}`); if (!yes) bad++; };
const is = (what: string, got: unknown, want: unknown) => ok(what, JSON.stringify(got) === JSON.stringify(want), got);

/* ── Jobs ── */
const roles = ['Production Manager', 'Plant Manager', 'Owner'];
ok('the first job asked for counts most', jobFit('Production Manager', roles) > jobFit('Owner', roles));
ok('the words may stand apart', jobFit('Manager, Production & Maintenance', ['Production Manager']) >= 90);
ok('another name for the same job fits', jobFit('Founder & CEO', ['Owner']) > 80 && jobFit('Factory Manager', ['Plant Manager']) > 80);
ok('the one in charge fits a little, when nobody has the job', jobFit('Managing Director', ['Buyer']) >= FITS && jobFit('Managing Director', ['Buyer']) < 60);
ok('an assistant to the director does not decide', jobFit('Assistant to the Managing Director', ['Managing Director']) === 0);
ok('nor does somebody who left', jobFit('Former CEO', ['CEO']) === 0 && jobFit('Ex-Director', ['Director']) === 0);
ok('a welder is not somebody to write to', jobFit('Welder', roles) < FITS);
ok('accents and other languages', jobFit('Geschäftsführer', TOP_JOBS) >= FITS && jobFit('Gérant', TOP_JOBS) >= FITS);
ok('"director" is not found inside another word', jobFit('Directory editor', ['Director']) === 0);

/* ── Names ── */
is('titles and letters behind the name go', nameOf('Engr. Ahmed R. Khan, MBA'), { first: 'Ahmed', last: 'Khan', full: 'Ahmed R. Khan' });
is('a shouted name is written as people write it', nameOf('MARIA LOPEZ')?.full, 'Maria Lopez');
ok('a department is nobody', nameOf('Sales Team') === null && nameOf('Acme Ltd') === null && nameOf('Info') === null);
ok('one word is not enough', nameOf('Ahmed') === null);
ok('the same person with and without a middle name', samePerson('José García', 'Jose M. Garcia') && !samePerson('Ann Lee', 'Ann Ray'));

/* ── What the AI read is believed only when it stands there ── */
const page = `Our people\nAhmed Khan\nProduction Manager\nHe joined in 2011.\n${'We make steel. '.repeat(40)}\nSara Malik, Owner`;
ok('a name beside its job', proven('Ahmed Khan', 'Production Manager', page) && proven('Sara Malik', 'Owner', page));
ok('a name that is not there', !proven('Ahmad Khan', 'Production Manager', page));
ok('a job somebody else has, far away', !proven('Ahmed Khan', 'Owner', page));
ok('half of a longer name is not that name', !proven('Ahmed Kha', 'Production Manager', page));

/* ── Pages ── */
const html = `<a href="/">Home</a><a href="/products">Products</a><a href="/contact-us">Contact</a><a href="/about">About us</a><a href="https://other.test/team">Team</a>
<a href="/our-team/">Meet the team</a><a href="/blog/our-team-day">Team day</a><a href="/files/team.pdf">Team</a><a href="/about#top">About</a><a href='/company/leadership'><span>Leadership</span></a>`;
const links = peopleLinks(html, 'https://www.acme.test/');
is('the pages that name people, best first', links.map(l => new URL(l).pathname), ['/our-team/', '/company/leadership', '/about', '/contact-us']);
is('a branch on the site of a chain', ['https://www.marriott.com/dalch', 'https://x.test/offices/leeds', 'https://x.test', 'https://x.test/en/', 'https://x.test/index.html', 'x.test/?a=b', ''].map(branchPage), [true, true, false, false, false, false, false]);
is('whose address the directory lists', ([
  ['davita.com', 'http://gallagher-construction.com', 'Gallagher Construction Co.'], ['sedalco.com', 'https://www.hrncir-construction.com', 'Hrncir Construction'],
  ['prim.com', 'http://www.prim.com/', 'Primoris Services Corporation'], ['smithandco.co.uk', 'https://smithandco.com', 'Smith & Co'], ['mail.acme.com', 'acme.com', 'Acme'],
  ['bakersyard.com', 'https://theyard.test', 'Bakers Yard'], ['triarcbuilds.com', 'http://www.triarc-llc.com/', 'TriArc Construction'], ['anything.com', '', 'No Website Ltd'], ['constructionpros.com', 'http://gallagher-construction.com', 'Gallagher Construction Co.'],
] as [string, string, string][]).map(a => itsOwn(...a)), [false, false, true, true, true, true, true, true, false]);
ok('a page with no base is no page', peopleLinks(html, 'nonsense').length === 0);
ok('only the lines about jobs are sent', jobLines(page).includes('Sara Malik') && !jobLines(`${'x\n'.repeat(50)}CEO: Ann Lee`).startsWith('x\nx\nx'));
is('nothing about anybody: nothing', jobLines('We make steel.\nCall us.'), '');

is('a menu on every page is read once', together(['Owner login\n\nAnn Lee\nOwner', 'Owner login\n\nBob Ray\nOwner']), 'Owner login\nAnn Lee\nOwner\nBob Ray\nOwner');

/* ── Addresses ── */
const ann = nameOf('Ann Lee')!;
is('ways of writing an address', [patternIn('ann.lee@a.test', ann), patternIn('alee@a.test', ann), patternIn('ann@a.test', ann), patternIn('info@a.test', ann)], ['first.last', 'flast', 'first', '']);
is('how a company writes them, from the ones it printed', patternOf([{ name: 'Ann Lee', email: 'ann.lee@a.test' }, { name: 'Bob Ray', email: 'bob.ray@a.test' }, { name: 'Cy Fox', email: 'info@a.test' }]), 'first.last');
is('two ways seen: no guess', patternOf([{ name: 'Ann Lee', email: 'ann.lee@a.test' }, { name: 'Bob Ray', email: 'bray@a.test' }]), '');
is('accents in an address', spell('first.last', nameOf('Jürgen Groß')!), 'jurgen.gross');
is('a name that no address can hold', spell('first.last', nameOf('Иван Петров')!), '');

/* ── Who it is ── */
const c = (o: Partial<Candidate>): Candidate => ({ name: 'Ann Lee', role: 'Owner', email: '', from: 'site', how: '', ...o });
const order = inOrder([c({}), c({ name: 'Bob Ray', role: 'Production Manager', from: 'supplier' }), c({ name: 'ANN LEE', role: 'Owner', email: 'ann@a.test', how: 'supplier', from: 'supplier', profile: 'https://x.test' }), c({ name: 'Cy Fox', role: 'Welder' })], roles);
is('one of each, the best first', order.map(o => [o.name, o.email]), [['Bob Ray', ''], ['Ann Lee', 'ann@a.test']]);
is('what one source did not know, the other fills in', [order[1].how, order[1].profile], ['supplier', 'https://x.test']);

/* ── The supplier's records ── */
const lead = { firstname: 'Ann', lastname: 'Lee', lastJobTitle: 'Owner', lastCompanyWebsite: 'https://www.acme.test/en', profileUrl: 'https://www.linkedin.com/in/annlee' };
ok('works there now', worksThere(lead, 'acme.test') && !worksThere({ ...lead, lastCompanyWebsite: 'https://notacme.test' }, 'acme.test') && !worksThere({ ...lead, lastCompanyWebsite: '' }, 'acme.test'));
is('a record, as a candidate', fromIcypeas([lead, { ...lead, lastCompanyWebsite: 'x.test' }, null, { ...lead, lastJobTitle: '' }], 'acme.test'), [{ name: 'Ann Lee', role: 'Owner', email: '', from: 'supplier', how: '', profile: 'https://www.linkedin.com/in/annlee' }]);
ok('a link that is no profile is not shown', fromIcypeas([{ ...lead, profileUrl: 'javascript:alert(1)' }], 'acme.test')[0].profile === undefined);
ok('an answer that is no list', fromIcypeas(undefined, 'acme.test').length === 0);

/* ── What is kept ── */
is('kept clean', cleanWho({ how: 'site', own: true, page: 'javascript:x', profile: 'https://a.test/x', junk: 1 }), { how: 'site', own: true, profile: 'https://a.test/x' });
is('nonsense is nothing', [cleanWho(null), cleanWho('x'), cleanWho({ how: 'magic' })?.how], [null, null, '']);

console.log(bad ? `\n${bad} failed` : '\nAll good');
process.exit(bad ? 1 : 0);
