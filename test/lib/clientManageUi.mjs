/** Automatic management in a browser, at one width (test/clientManage.e2e.mjs). */
export async function ui(w, { ok, sql, business, started, history, look, one, open, manage }) {
  const who = await business(`ui${w}@manage.test`, 'Bright Sterilisers');
  const A = await started(who, 'Dentists in Leeds', `ua${w}x`, 25, { read: true }), B = await started(who, 'Dentists in York', `ub${w}x`, 9, { read: true }), C = await started(who, 'Vets in Yorkshire', `uc${w}x`, 3, { read: true });
  const { ctx, p, errs, fits, to } = await open(w, who.email);
  await to('/campaigns');
  const card = p.getByTestId('fd-manage'), cap = card.locator('[data-field="manage.cap"]');
  await cap.waitFor();
  ok(`${w}: off, with a limit that changes nothing filled in`, await cap.inputValue() === '30' && /Automatic management\s*Off/.test(await card.innerText()), await cap.inputValue()); await fits('off');
  ok(`${w}: opening the page saves nothing`, !(await manage(who, 'get')).manage.dayCap);
  /* The browser's own check lets an empty box through. */
  await cap.fill(''); await card.getByRole('button', { name: 'Switch it on' }).click(); await p.locator('#e-manage\\.cap').waitFor(); await fits('refused');
  await cap.fill('18'); await card.getByRole('button', { name: 'Switch it on' }).click(); await card.getByRole('button', { name: 'Switch it off' }).waitFor();
  ok(`${w}: on, and it says it is still learning`, /Every campaign gets an even share for now/.test(await card.innerText()) && (await manage(who, 'get')).manage.auto);
  await history(who, A, 220, { hot: 9, question: 3 }); await history(who, B, 180, { hot: 1 }); await history(who, C, 210, { bounced: 3 }); await look(who);
  await to('/campaigns'); await card.getByText(/^More emails/).waitFor().catch(() => {}); await card.getByText('What was done').waitFor();
  const text = await card.innerText(), table = await p.locator('.fd-camps').innerText();
  ok(`${w}: what was done, each with its reason`, /Dentists in Leeds\. More emails: 10 a day now/.test(text) && /Vets in Yorkshire\. Paused\. 207 people were written to and nobody/.test(text), text.slice(0, 900));
  ok(`${w}: the table shows interested people and what each took`, /We paused it/.test(table) && /0 sent today, 10 at most/.test(table) && /24/.test(table), table); await fits('on');
  if (w > 800) ok(`${w}: each figure stands under its name`, /To check\s+Emails sent\s+Came back\s+Answered\s+Interested\s+Emails for each/i.test(table), table.slice(0, 200));
  await card.getByText('What it does, and what it never does').click(); await card.getByText(/never approves people/).waitFor(); await fits('rules');
  await card.getByRole('button', { name: 'Allow 15 a day' }).click(); await card.getByRole('button', { name: 'Allow 15 a day' }).waitFor({ state: 'detached' });
  ok(`${w}: a yes to the suggestion raises that limit`, JSON.parse((await one(A)).sending).perDay === 15);
  await cap.fill('40'); await card.getByRole('button', { name: 'Save' }).click(); await card.getByText('You set 40 emails a day at most').waitFor();
  await p.getByRole('button', { name: 'Pause all sending' }).click(); await p.getByText(/2 campaigns are paused/).waitFor(); await fits('all paused');
  ok(`${w}: paused all at once`, (await one(A)).held === 1 && (await one(B)).held === 1);
  await p.getByRole('button', { name: 'Let them go on' }).click(); await p.getByRole('button', { name: 'Pause all sending' }).waitFor();
  await to('/'); await p.getByText('We paused Vets in Yorkshire').waitFor(); await fits('dashboard');
  ok(`${w}: the dashboard counts the interested`, /Interested/i.test(await p.locator('.fd-table').innerText()));
  await p.getByText('We paused Vets in Yorkshire').click(); await p.getByRole('heading', { name: 'We paused sending' }).waitFor(); await p.getByText(/It stays paused until you start it again/).waitFor(); await fits('campaign paused');
  await p.getByRole('button', { name: 'Carry on sending' }).click(); await p.locator('dialog').getByRole('button', { name: 'Carry on sending' }).click(); await p.getByRole('heading', { name: 'Sending is on' }).waitFor();
  ok(`${w}: started again by their press`, (await one(C)).send_on === 1 && (await one(C)).paused_why === '');
  await to('/campaigns'); await card.getByRole('button', { name: 'Switch it off' }).click(); await card.getByRole('button', { name: 'Switch it on' }).waitFor();
  ok(`${w}: switched off`, !(await manage(who, 'get')).manage.auto);
  ok(`${w}: no errors on the page`, !errs.length, errs);
  await ctx.close();
}
