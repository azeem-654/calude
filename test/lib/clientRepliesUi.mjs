/** The Inbox in a browser, at one width (test/clientReplies.e2e.mjs). */
export async function ui(w, { ok, sleep, sql, minute, read, business, sentOut, writes, person, to, plain, open, SITE, LINK }) {
  const who = await business(`ui${w}@replies.test`, 'Bright Sterilisers', SITE), at = n => `${n}@office${n}${w}.example.com`, [ann, sun, no] = ['ann', 'sun', 'nora'].map(at);
  await sentOut(who, 'Dentists', [ann, sun, no]);
  const { ctx, p, errs, fits, to: go } = await open(w, who.email), phone = w < 800;
  await go('/replies'); await p.getByText('Nobody waits for an answer.').waitFor(); await fits('empty');
  await writes(ann, 'Hello Dana, how much is a service for one machine?\n\nAnn'); await writes(sun, 'Do you work on Sundays?'); await writes(no, 'Thanks, but not for us.');
  await read(); await minute();
  /* Notices carry their link only on https, which this is not. */
  await sql("UPDATE crm_notices SET link = 'https://app.test/replies?who=x' WHERE to_email = ? AND title NOT LIKE 'Welcome%'", who.email);
  await go('/'); await p.getByRole('link', { name: /Answer officeann/ }).waitFor(); await p.getByText('Not interested').first().waitFor(); await p.getByText('2 waiting for your answer').waitFor();
  const home = await p.getByTestId('fd-dashboard').innerText();
  ok(`${w}: the dashboard says who waits for an answer`, /2 waiting for your answer/.test(home) && /Answer officeann/.test(home) && /Not interested/.test(home), home.slice(0, 700)); await fits('dashboard');
  ok(`${w}: and asks for no mailbox of their own`, !/Before emails can go out/.test(home));
  if (!phone) ok(`${w}: the menu counts them`, /Inbox\s*2/.test(await p.getByTestId('fd-side').innerText()));
  await p.getByRole('link', { name: /Answer officeann/ }).click(); await p.locator('[data-field="reply.body"]').waitFor();
  const box = p.locator('[data-field="reply.body"]');
  ok(`${w}: the draft is there, from a fact`, (await box.inputValue()).includes('£240') && await p.getByText('We cover Leeds').count() === 0);
  ok(`${w}: what stands in no fact is named`, await p.getByText(/calendly\.com.*none of your facts/).isVisible()); await fits('conversation');
  await p.getByText('The facts it uses').click(); ok(`${w}: each fact leads to its page`, (await p.locator('.fd-used a').first().getAttribute('href')) === `${SITE}prices`);
  await p.getByRole('button', { name: 'Write it again' }).click(); await p.getByLabel('What should be different').fill('shorter'); await p.getByRole('button', { name: 'Write', exact: true }).click();
  await p.waitForFunction(() => /^Hi Pat,\n\nIt is £240 per machine\.\n\nDana$/.test(document.querySelector('[data-field="reply.body"]')?.value ?? ''));
  await box.fill('It is [your price].'); await p.getByRole('button', { name: 'Send', exact: true }).click(); await p.locator('#e-reply\\.body').waitFor(); await fits('refused');
  await p.locator('input[type=file]').setInputFiles({ name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') }); await p.locator('#e-reply\\.files').waitFor();
  await p.locator('input[type=file]').setInputFiles({ name: 'Offer.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 hello') }); await p.getByText('Offer.pdf, 1 KB').waitFor();
  const mine = `Hi Ann,\n\nI typed this one myself, at ${w}.\n\nDana`;
  await box.fill(mine);
  /* They write again while it is being typed: nothing typed is lost, and nothing goes past their newer words. */
  await writes(ann, 'Sorry, I meant two machines: how much is a service?');
  await p.getByRole('button', { name: 'Send', exact: true }).click(); await p.getByText(/They wrote again while/).waitFor();
  await p.getByText('I meant two machines').first().waitFor();
  ok(`${w}: their newer words are shown, and mine are still in the box`, await p.getByText('I meant two machines').first().isVisible() && await box.inputValue() === mine && to(ann).length === 1); await fits('wrote again');
  await p.getByRole('button', { name: 'Send', exact: true }).click(); await p.getByText('Your answer has gone.').waitFor();
  ok(`${w}: it went once, as typed, with the file`, to(ann).length === 2 && plain(to(ann)[1].raw).includes(mine) && to(ann)[1].raw.includes('Offer.pdf'), to(ann).length); await fits('sent');
  if (phone) { await p.getByRole('button', { name: 'All conversations' }).click(); await p.locator('.fd-inbox-list').waitFor(); ok(`${w}: back to the list`, true); }
  await p.locator('.fd-talks li', { hasText: 'officesun' }).waitFor(); await fits('list');
  ok(`${w}: an answered person still counts as interested`, /Interested\s*1/.test(await p.locator('.fd-inbox-list .fd-segs').innerText()));
  ok(`${w}: one is left waiting`, await p.locator('.fd-talks li').count() === 1);
  await p.locator('.fd-talks button').first().click(); await p.getByText(/Your facts do not answer it/).waitFor();
  ok(`${w}: what they ask that no fact answers is said`, /Do you work on Sundays/.test(await p.locator('.fd-look-at').innerText())); await fits('gap');
  await p.getByRole('link', { name: 'Add a fact' }).click(); await p.getByTestId('fd-reply-rules').waitFor(); await p.getByText('Typed by you').count();
  const facts = p.locator('.fd-facts li');
  ok(`${w}: the facts are there with their pages`, await facts.count() === 2 && /prices/.test(await p.locator('.fd-facts').innerText()), await p.locator('.fd-facts').innerText()); await fits('facts');
  await p.getByLabel('Add a fact').fill('We work on Sundays too.'); await p.getByRole('button', { name: 'Add', exact: true }).first().click();
  /* By itself: only with a place to book. */
  await p.getByText('They go by themselves').click(); await p.locator('#e-replies\\.meet').waitFor();
  ok(`${w}: automatic asks for a place to book first`, true); await fits('needs a link');
  await p.getByText('Send them another link').click(); await p.locator('[data-field="replies.link"]').fill('soon'); await p.getByRole('button', { name: 'Save', exact: true }).click(); await p.locator('#e-replies\\.link').waitFor();
  await p.locator('[data-field="replies.link"]').fill(LINK); await p.getByLabel('Time for you to change one first').selectOption('1');
  await p.getByLabel('A colleague\'s email').fill('sam'); await p.getByLabel('A colleague\'s email').press('Enter'); await p.locator('#e-replies\\.copies').waitFor();
  await p.getByLabel('A colleague\'s email').fill('sam@bright.test'); await p.getByLabel('A colleague\'s email').press('Enter');
  await p.getByRole('button', { name: 'Save', exact: true }).click(); await p.getByText('Saved.').waitFor(); await fits('saved');
  const row = (await sql('SELECT rules, facts FROM crm_client_reply_rules WHERE project_id = ?', who.P))[0], r = JSON.parse(row.rules);
  ok(`${w}: what was chosen is what was kept`, r.auto === true && r.delay === 1 && r.link === LINK && r.copies.join() === 'sam@bright.test' && JSON.parse(row.facts).length === 3, row);
  await writes(ann, 'Thank you. And how much is a service in May?'); await read();
  await go(`/replies?who=${await person(ann)}`); await p.getByText(/This answer goes by itself/).waitFor(); await fits('goes by itself');
  await box.fill('I am changing this one.'); await p.getByText(/This answer goes by itself/).waitFor({ state: 'detached' });
  ok(`${w}: touching it stops it, and keeps what I typed`, await box.inputValue() === 'I am changing this one.' && !(await sql('SELECT auto_at FROM crm_client_talks WHERE prospect_id = ?', await person(ann)))[0].auto_at);
  await p.getByRole('button', { name: 'No answer needed' }).click(); await p.getByRole('button', { name: 'Keep it waiting' }).waitFor();
  await p.getByLabel('What kind of answer it is').selectOption('later'); await sleep(500);
  ok(`${w}: closed, and under another name`, (({ sort, open: o }) => sort === 'later' && !o)((await sql('SELECT sort, open FROM crm_client_talks WHERE prospect_id = ?', await person(ann)))[0]));
  await writes(no, 'Please remove me from your list.'); await sleep(300);
  await go(`/replies?show=all&who=${await person(no)}`); await p.getByText(/They asked to be left alone, so nothing/).waitFor();
  ok(`${w}: somebody who said stop has no box to answer in`, !(await box.count())); await fits('left alone');
  ok(`${w}: no errors`, !errs.length, errs);
  await ctx.close();
}
