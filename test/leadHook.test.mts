/**
 * Incoming webhooks: what a record means (worker/src/lib/leadHook.ts).
 *
 *   npm run test:hooks
 */
import { addDeals, cleanMapping, cleanSettings, flatten, guessMapping, readLead, samePhone, upsertContacts, type Lead } from '../worker/src/lib/leadHook';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d).slice(0, 300)}`}`); };
const S = cleanSettings({});
let n = 0;
const id = () => `id${++n}`;
const NOW = '2026-11-28T12:00:00.000Z';

console.log('Reading a record');
ok('nested fields become dot paths; lists of values are joined', JSON.stringify(flatten({ contact: { phone: '1', tags: ['a', 'b'] } })) === '{"contact.phone":"1","contact.tags":"a, b"}');
const g = guessMapping(['Nombre', 'WhatsApp', 'Correo electrónico', 'Empresa', 'Mensaje']);
ok('Spanish sheet headers are guessed', g.name === 'Nombre' && g.phone === 'WhatsApp' && g.email === 'Correo electrónico' && g.company === 'Empresa' && g.notes === 'Mensaje', g);
const g2 = guessMapping(['contact.first_name', 'contact.last_name', 'contact.phone_number', 'contact.email']);
ok('AnyChat-style nested names are guessed', g2.firstName === 'contact.first_name' && g2.lastName === 'contact.last_name' && g2.phone === 'contact.phone_number' && g2.email === 'contact.email', g2);
const lead = readLead({ Name: 'Ana Ruiz', Email: ' ANA@Example.com ', Phone: '+34 600 111 222', Source: 'Instagram', Budget: '1.500' }, {}, S) as Lead;
ok('a sheet row reads as a lead, email lower-cased', lead.name === 'Ana Ruiz' && lead.email === 'ana@example.com' && lead.phone === '+34 600 111 222', lead);
ok('unmapped fields are kept as custom fields', lead.custom?.Source === 'Instagram', lead.custom);
ok('a field mapped by hand wins over the guess', (readLead({ a: 'x@y.com', email: 'no' }, { email: 'a' }, S) as Lead).email === 'x@y.com');
ok('"Not used" switches a guess off', 'problem' in readLead({ email: 'x@y.com' }, { email: '-' }, S));
ok('no email and no phone is refused, naming the fields received', (() => { const r = readLead({ name: 'Bob', city: 'X' }, {}, S); return 'problem' in r && r.problem.includes('name, city'); })());
ok('a phone with too few digits does not count', 'problem' in readLead({ phone: '12' }, {}, S));
ok('a bad email is dropped but a phone still carries it', (() => { const r = readLead({ email: 'nope', phone: '600111222' }, {}, S) as Lead; return r.email === '' && r.phone === '600111222'; })());
ok('first + last name make the name when there is none', (readLead({ first: 'Ana', last: 'Ruiz', email: 'a@b.co' }, {}, S) as Lead).name === 'Ana Ruiz');
ok('the address\'s tags and the record\'s tags are both added', (readLead({ email: 'a@b.co', tags: 'vip, hot' }, {}, cleanSettings({ tags: 'AnyChat' })) as Lead).tags.join('|') === 'AnyChat|vip|hot');
ok('keepOthers off keeps nothing extra', Object.keys((readLead({ email: 'a@b.co', city: 'X' }, {}, cleanSettings({ keepOthers: false })) as Lead).custom).length === 0);
ok('only known targets survive cleaning', JSON.stringify(cleanMapping({ email: 'e', hack: 'x', phone: '' })) === '{"email":"e"}');
ok('a pipeline id with odd characters is dropped', cleanSettings({ pipelineId: 'p1"; drop', stageId: 's' }).pipelineId === '');
ok('the same number with and without the country code matches', samePhone('+34 600 111 222', '600111222') && !samePhone('600111222', '600111333'));

console.log('Writing contacts');
const existing = JSON.stringify([{ id: 'c1', name: 'Ana', email: 'ana@example.com', phone: '', tags: ['old'], customFields: { a: '1' } }]);
const r1 = upsertContacts(existing, [lead], 'Leads sheet', NOW, id)!;
const list1 = JSON.parse(r1.next);
ok('a lead with a known email updates that contact, not a new one', list1.length === 1 && r1.applied[0].status === 'updated' && r1.applied[0].contactId === 'c1');
ok('…filling in what arrived, adding to tags and custom fields', list1[0].phone === '+34 600 111 222' && list1[0].name === 'Ana Ruiz' && list1[0].tags.includes('old') && list1[0].customFields.a === '1' && list1[0].customFields.Source === 'Instagram', list1[0]);
ok('…and noting where it came from', list1[0].activities[0].description.includes('Leads sheet'));
const other = readLead({ phone: '600 111 222' }, {}, S) as Lead;
ok('a lead matching only by phone updates the same contact', upsertContacts(r1.next, [other], 'X', NOW, id)!.applied[0].contactId === 'c1');
const fresh = readLead({ name: 'Bo', email: 'bo@x.io', message: 'Hi there' }, {}, S) as Lead;
const r2 = upsertContacts(r1.next, [fresh], 'AnyChat', NOW, id)!;
const list2 = JSON.parse(r2.next);
ok('a new lead goes first, as a lead, with its source and note', list2.length === 2 && list2[0].email === 'bo@x.io' && list2[0].status === 'lead' && list2[0].source === 'Webhook: AnyChat' && list2[0].notes[0].content === 'Hi there', list2[0]);
ok('sending it again changes nothing in the count', JSON.parse(upsertContacts(r2.next, [fresh], 'AnyChat', NOW, id)!.next).length === 2);
ok('a list that is not a list is not overwritten', upsertContacts('{"x":1}', [fresh], 'A', NOW, id) === null);

console.log('Adding deals');
const pipes = JSON.stringify([{ id: 'p1', name: 'Sales', stages: [{ id: 's1', name: 'New', color: '#000', deals: [], playbook: [{ id: 't', text: 'Call within 1 hour' }] }, { id: 's2', name: 'Won', color: '#000', deals: [] }] }]);
const st = cleanSettings({ pipelineId: 'p1', stageId: 's1' });
const d1 = addDeals(pipes, r2.applied, st, 'AnyChat', NOW, id)!;
const deal = JSON.parse(d1.next)[0].stages[0].deals[0];
ok('a new lead gets a deal on the chosen stage, with the stage\'s checklist', d1.added === 1 && deal.contactId === r2.applied[0].contactId && deal.checklist[0].text === 'Call within 1 hour', deal);
ok('a returning lead with an open deal gets no second one', addDeals(d1.next, r2.applied, st, 'AnyChat', NOW, id) === null);
ok('a pipeline that is gone is reported, not invented', addDeals(pipes, r2.applied, cleanSettings({ pipelineId: 'nope', stageId: 'x' }), 'A', NOW, id)?.missing?.includes('no longer exists') === true);
ok('no pipeline chosen: no deal', addDeals(pipes, r2.applied, S, 'A', NOW, id) === null);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
