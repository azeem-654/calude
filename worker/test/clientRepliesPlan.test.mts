/** The rules of answering (worker/src/lib/clientRepliesPlan.ts). `npm run test:replyplan`. */
import {
  MOST_ALONE, badFile, cleanFacts, cleanRules, dressAnswer, foundIn, ownWords, gapIn, holdsBack, rulesRefused, sortOf, unbacked, wantsAnswer, webLink, workingDaysOn,
} from '../src/lib/clientRepliesPlan';

let pass = 0, fail = 0;
const ok = (n: string, c: unknown, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d)}`}`); };
const same = (n: string, got: unknown, want: unknown) => ok(n, JSON.stringify(got) === JSON.stringify(want), [got, want]);

/* What it is about. */
same('a word the AI made up is "something else"', ['hot', 'stop', 'HOT', undefined].map(sortOf), ['hot', 'other', 'other', 'other']);
ok('a plain no gets no answer, a question does', !wantsAnswer('no') && !wantsAnswer('stop') && !wantsAnswer('auto') && wantsAnswer('question') && wantsAnswer('later') && wantsAnswer(''));

/* How a business answers. */
const none = cleanRules({});
ok('nothing goes by itself until it is switched on', none.auto === false && cleanRules({ auto: 'yes' }).auto === false && cleanRules({ auto: true }).auto === true);
same('the delay stays between 0 and 24 hours', [0, 24, 99, -3, '', null, 'x'].map(delay => cleanRules({ delay }).delay), [0, 24, 24, 0, 2, 2, 2]);
same('links: an address without https is one, a script is not', ['calendly.com/dana', 'https://a.test/b', 'javascript:alert(1)', 'hello', 'mailto:a@b.co'].map(webLink), ['https://calendly.com/dana', 'https://a.test/b', '', '', '']);
same('copies: addresses, once each, three at most', cleanRules({ copies: ['A@b.co', 'a@b.co', 'no', 'c@d.co', 'e@f.co', 'g@h.co'] }).copies, ['a@b.co', 'c@d.co', 'e@f.co']);
const refused = (t: Record<string, unknown>, page = '') => { const r = cleanRules(t); return rulesRefused(t, r, r.meet === 'page' ? page : r.meet === 'link' ? r.link : '')?.field ?? ''; };
same('each refusal names its box', [refused({ meet: 'link' }), refused({ meet: 'link', link: 'hello' }), refused({ copies: ['nobody'] }), refused({ auto: true }), refused({ auto: true, meet: 'none' }, 'https://x.test/book/a')], ['replies.link', 'replies.link', 'replies.copies', 'replies.meet', 'replies.meet']);
ok('with a place to book, answers may go by themselves', refused({ auto: true }, 'https://x.test/book/a') === '' && refused({ auto: true, meet: 'link', link: 'cal.com/a' }) === '');

/* Facts. */
const was = [{ id: 'f1', text: 'We answer within one day.', url: 'https://a.test/contact' }, { id: 'f2', text: 'Repairs start at £90.', url: 'https://a.test/prices' }];
const now = cleanFacts([{ id: 'f1', text: 'We answer within one day.' }, { id: 'f2', text: 'Repairs start at £120.' }, { text: 'We answer within one day.' }, { text: '  ' }, { id: 'zz', text: 'New one.', url: 'https://evil.test' }], was);
same('a fact keeps its page while its words are the same, and no page can be made up', now.map(f => [f.text, f.url]), [['We answer within one day.', 'https://a.test/contact'], ['Repairs start at £120.', ''], ['New one.', '']]);
ok('20 at most', cleanFacts(Array.from({ length: 40 }, (_, i) => ({ text: `Fact number ${i}` }))).length === 20);
const PAGE = 'Our prices. A yearly service costs £240 per machine — parts included.\nWe cover Leeds and Bradford.';
ok('words that are on the page are found, whatever the dash or quote', foundIn('"A yearly service costs £240 per machine - parts included"', PAGE) && foundIn('we cover  leeds and bradford.', PAGE));
ok('words copied across a line or a bracket are found, another number or half a word is not', foundIn('Quotations include drawings and anchor bolts', 'Quotations include:\nDrawings (and anchor-bolts)') && !foundIn('A service is £24 per machine', 'A service is £240 per machine') && !foundIn('over Leeds and Bradford', PAGE));
const own = ownWords(['Menu\nPrices\nWelcome to us', 'Menu\nPrices\n \nA service is £240', 'Menu\n Prices\nWe cover Leeds']);
ok('a menu on every page is read once', own[0] === 'Menu\nPrices\nWelcome to us' && own[1] === 'A service is £240' && own[2] === 'We cover Leeds');
ok('words that are not are not, nor two letters', !foundIn('A yearly service costs £200 per machine', PAGE) && !foundIn('our', PAGE));

/* What may be said. */
const KNOWN = `${PAGE} Call-outs within 2 days. https://x.test/book/dana sales@dental.test 10% off for two.`;
same('what stands in the facts is backed', unbacked('It is £240 a machine, 10 percent off for two, and we come within 2 days. Pick a time: https://x.test/book/dana. Or write to sales@dental.test.', KNOWN), []);
same('a price that is part of another is not it', unbacked('It costs £24.', KNOWN), ['£24']);
same('a price, a discount, a period and a link of their own are all caught', unbacked('Yes, £150 is fine, with 30% off, in 5 days, see www.evil.test/pay and mail x@evil.test', KNOWN).sort(), ['30%', '5 days', 'www.evil.test/pay', 'x@evil.test', '£150'].sort());
same('dollars written any way', [unbacked('That is $1,200.', '$1200 a year'), unbacked('1,200 dollars', 'nothing'), unbacked('USD 50', 'nothing')], [[], ['1,200 dollars'], ['USD 50']]);
same('a date or a phone number is no price', unbacked('On Monday 12 January at 10, call 0113 496 0000.', KNOWN), []);
same('gaps are found', [gapIn('It is [your price for two machines] a year.'), gapIn('Hi {{name}}'), gapIn('A list: a) b) c)')], ['[your price for two machines]', '{{', '']);

const good = { sort: 'hot' as const, body: 'Hi Pat,\n\nIt is £240 a machine. Pick a time: https://x.test/book/dana\n\nDana', gap: '', known: KNOWN, link: 'https://x.test/book/dana', alone: 0 };
ok('an answer from the facts may go by itself', holdsBack(good) === '', holdsBack(good));
for (const [what, more, say] of [
  ['no booking link', { link: '' }, /booking/], ['"not now"', { sort: 'later' as const }, /interested/], ['something the facts do not answer', { gap: 'Do you work on Sundays?' }, /facts do not answer/],
  ['a gap left open', { body: 'It is [price].' }, /facts do not answer/], ['a price from nowhere', { body: 'Yes, £100 is fine.' }, /"£100"/], ['the fourth in a row', { alone: MOST_ALONE }, /yours/], ['an empty draft', { body: '' }, /written/],
] as const) ok(`it waits for the customer: ${what}`, say.test(holdsBack({ ...good, ...more })), holdsBack({ ...good, ...more }));

/* Two working days: Thursday to Monday. */
const thu = Date.parse('2026-06-04T10:30:00Z');
ok('two working days after Thursday is Monday', new Date(workingDaysOn(thu, 'Europe/London', 2)).toISOString().startsWith('2026-06-08T'), new Date(workingDaysOn(thu, 'Europe/London', 2)).toISOString());

const d = dressAnswer('Hi <Pat>,\nsee https://x.test/book/dana.', 'Dana Dental, 4 Mill Lane');
ok('an answer is the words and who wrote them, with nothing in it run as code', d.text.endsWith('--\nDana Dental, 4 Mill Lane') && d.html.includes('Hi &lt;Pat&gt;,<br>') && d.html.includes('<a href="https://x.test/book/dana">https://x.test/book/dana</a>.'), d);
ok('programs are not attached', badFile('setup.EXE') && badFile('a.pdf.js') && !badFile('offer.pdf') && !badFile('exe.docx'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
