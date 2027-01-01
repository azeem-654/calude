/**
 * Every form asks only for what it shows.
 *
 * The bug this exists for: the mailbox form hid its SMTP host box when "Brevo"
 * was picked, and "Save & validate" answered "Add your outgoing mail server
 * (SMTP) host first." The SMTP path had been tested; the Brevo one never was.
 *
 * So this does not test one path. It takes a form, picks **every option of
 * every choice** in it, presses its validate button twice — once with the
 * boxes empty and once filled with plausible values — and fails if any answer
 * names a box that is not on screen. That judgement is services/fieldGuard.ts,
 * the same code that watches customers' screens in production; this reads what
 * it recorded (`window.__deadEnds`). Then it sweeps the validate/test buttons
 * on every Settings tab, and proves the guard itself works by feeding it a
 * refusal for a box that does not exist.
 *
 * Needs a built bundle (VITE_BASE=/) and `wrangler dev` over a fresh database
 * with APP_ORIGIN pointing at it — the same set-up as test:google:
 *   npx wrangler dev --local --port 8799 --persist-to <empty dir> --var APP_ORIGIN:http://localhost:8799
 *   BASE=http://localhost:8799 node test/formContract.e2e.mjs
 */
import pw from '/opt/node22/lib/node_modules/playwright/index.js';

const B = process.env.BASE ?? 'http://localhost:8799';
let fail = 0;
const ok = (name, cond, detail = '') => { if (!cond) fail++; console.log(`${cond ? '  ✓' : '  ✗'} ${name}${cond ? '' : ` — ${detail}`}`); };
const api = (path, body) => fetch(`${B}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

const EMAIL = `owner-${Date.now()}@example.test`;
const PASSWORD = 'Correct-horse-9-forms';
const boot = await api('auth.php', { action: 'bootstrap', email: EMAIL, name: 'Owner', password: PASSWORD });
if (!boot.success) { console.log('bootstrap failed — this needs a fresh database', boot); process.exit(1); }

/** A plausible value for a box, from its field name or type. */
const valueFor = (field, type) => {
  if (/port/.test(field)) return '587';
  if (/host/.test(field)) return 'mail.example.test';
  if (/domain/.test(field)) return 'mg.example.test';
  if (/email|username/.test(field)) return 'test@example.test';
  if (/folder/.test(field)) return 'INBOX';
  if (/name/.test(field)) return 'Test';
  if (type === 'password' || /key|secret|password/.test(field)) return 'not-a-real-key-123';
  return 'test';
};

const b = await pw.chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e)));

/* Sign in the way a person does. */
await p.goto(`${B}/login`, { waitUntil: 'networkidle' });
await p.getByLabel('Email or username').fill(EMAIL);
await p.getByLabel('Password', { exact: true }).fill(PASSWORD);
await p.getByRole('button', { name: 'Sign in', exact: true }).click();
await p.waitForTimeout(2500);

const deadEnds = () => p.evaluate(() => window.__deadEnds ?? []);
/* A customer, so the Sign-ups list has somebody to message. */
const early = await api('auth.php', { action: 'register', email: `early-${Date.now()}@example.test`, name: 'Early', password: 'Violet-kettle-8-forms' });
const other0 = () => !!early.token;
const resetDeadEnds = () => p.evaluate(() => { window.__deadEnds = []; });
const settle = async () => {
  await p.waitForLoadState('networkidle').catch(() => {});
  await p.waitForTimeout(900);
};

/* ── 1 · The mailbox form, every sending method, empty and filled ──
   Each round starts from a workspace with no mailboxes and a fresh "Add a
   mailbox" form. Saving closes that form and opens the saved mailbox's card,
   so a round that reused the page would drive whatever form happened to be
   first — which is how an earlier version of this test passed with the bug
   it exists for put back. */
const account = await p.evaluate(() => localStorage.getItem('crm_active_account'));
const mailboxApi = (b) => p.evaluate(async ([acct, body]) => {
  const r = await fetch('/api/mailbox.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId: acct, ...body }) });
  return r.json();
}, [account, b]);
const freshForm = async () => {
  const l = await mailboxApi({ action: 'list' });
  for (const m of l.mailboxes ?? []) await mailboxApi({ action: 'delete', id: m.id });
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: /Add a mailbox/ }).click();
  return p.getByRole('combobox').filter({ has: p.locator('option[value="brevo"]') }).first();
};

let how = await freshForm();
const methods = await how.locator('option').evaluateAll(os => os.map(o => ({ value: o.value, label: o.textContent })));
ok('the mailbox form offers several ways to send', methods.length >= 2, JSON.stringify(methods));

for (const m of methods) {
  for (const pass of ['empty', 'filled']) {
    how = await freshForm();
    await resetDeadEnds();
    await how.selectOption(m.value);
    await p.waitForTimeout(150);
    /* Fill (or leave empty) every box the outgoing half is showing now. */
    const boxes = await p.locator('[data-field]:visible').evaluateAll(els => els.map(e => ({ field: e.getAttribute('data-field'), type: e.getAttribute('type') || 'text' })));
    for (const bx of boxes) {
      if (!/^(smtp|provider|from)\./.test(bx.field)) continue;
      await p.locator(`[data-field="${bx.field}"]:visible`).first().fill(pass === 'empty' ? '' : valueFor(bx.field, bx.type));
    }
    const answer = p.waitForResponse(r => r.url().includes('/api/mailbox.php') && /test_outgoing|"save"/.test(r.request().postData() ?? ''), { timeout: 20000 }).catch(() => null);
    await p.getByRole('button', { name: /Save & validate/ }).first().click();
    await answer;
    await settle();
    const de = await deadEnds();
    const page = await p.locator('body').innerText().catch(() => '');
    ok(`${m.label}, ${pass}: every box it asks for is on screen`, de.length === 0, JSON.stringify(de));
    if (m.value !== 'smtp') ok(`${m.label}, ${pass}: never asks for an SMTP host`, !/\(SMTP\) host|SMTP host first/.test(page), page.match(/[^\n]*(SMTP\) host|SMTP host first)[^\n]*/)?.[0] ?? '');
  }
}

/* ── 1b · "Paste your mail settings": read, connect, and its refusals ──
   No lookups (every row names its server), so nothing here leaves the machine
   but the SMTP/IMAP attempts at a .test host, which fail at once. */
{
  const l = await mailboxApi({ action: 'list' });
  for (const m of l.mailboxes ?? []) await mailboxApi({ action: 'delete', id: m.id });
  await p.goto(`${B}/settings`, { waitUntil: 'networkidle' });
  await resetDeadEnds();
  const pasteBox = p.locator('[data-field="mailimport.text"]');
  ok('paste form: the box is on the mailbox screen', await pasteBox.isVisible().catch(() => false));
  await pasteBox.fill('row@forms.test Pw-1 mail.forms.test 465\nnopass@forms.test mail.forms.test');
  await p.getByRole('button', { name: 'Read settings' }).click();
  await p.locator('[data-field="bulk.email"]').nth(1).waitFor({ timeout: 10000 }).catch(() => {});
  ok('paste form: one row per address', (await p.locator('[data-field="bulk.email"]').count()) === 2);
  const answer = p.waitForResponse(r => r.url().includes('/api/mailbox.php') && /bulk_connect/.test(r.request().postData() ?? ''), { timeout: 90000 }).catch(() => null);
  await p.getByRole('button', { name: /Connect and test all/ }).click();
  await answer;
  await p.getByRole('button', { name: /Connect and test all/ }).waitFor({ timeout: 90000 }).catch(() => {});
  await settle();
  const table = await p.locator('#mailbox-import').innerText();
  ok('paste form: the row without a password says so in its own row', /No password for this address/.test(table), table.slice(-600));
  ok('paste form: the other row reports its own test result', /Not connected|Partly connected/.test(table) && /Send:/.test(table), table.slice(-600));
  /* The screenshot reader's refusal names the attach button. */
  await p.evaluate(async acct => fetch('/api/mailbox.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId: acct, action: 'read_picture', mime: 'text/plain', data: 'aGVsbG8=' }) }).then(r => r.json()), account);
  await settle();
  ok('paste form: every refusal names a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
}

/* ── 2 · Every validate / test-connection button on every Settings tab ── */
/* Email & SMS holds three tabs of its own (Mailbox, Sending domain &
   deliverability, SMS) since the build-4 audit; they are reached by address. */
const settingsTabs = ['Email & SMS', 'Email & SMS → SMS', 'API Validation', 'Integrations', 'Email & SMS → Sending domain', 'Infrastructure', 'Security & Privacy', 'Platform services'];
const byAddress = { 'Email & SMS → SMS': 'sms', 'Email & SMS → Sending domain': 'deliverability' };
for (const t of settingsTabs) {
  if (byAddress[t]) {
    await p.goto(`${B}/settings?tab=${byAddress[t]}`, { waitUntil: 'networkidle' });
  } else {
    await p.goto(`${B}/settings`, { waitUntil: 'networkidle' });
    const tab = p.getByRole('button', { name: new RegExp(`^${t}`) }).first();
    if (!(await tab.count())) { ok(`Settings → ${t} exists`, false, 'tab not found'); continue; }
    await tab.click();
  }
  await settle();
  await resetDeadEnds();
  const buttons = p.getByRole('button', { name: /^(Save & validate|Validate|Test connection|Check connection|Check what)/i });
  const n = await buttons.count();
  for (let i = 0; i < n; i++) {
    const btn = buttons.nth(i);
    if (!(await btn.isVisible().catch(() => false)) || !(await btn.isEnabled().catch(() => false))) continue;
    await btn.click().catch(() => {});
    await settle();
  }
  const de = await deadEnds();
  ok(`Settings → ${t}: ${n} validate button(s) pressed, no dead ends`, de.length === 0, JSON.stringify(de));
}

/* ── 2a · Email on customers' domains (owner): a bad account id and a missing token name their boxes ── */
await resetDeadEnds();
await p.goto(`${B}/settings?tab=platform`, { waitUntil: 'networkidle' });
await settle();
await p.locator('[data-testid="hosted-mail-settings"] [data-field="hosted.cfAccountId"]').fill('not-an-id');
await p.locator('[data-testid="hosted-mail-settings"]').getByRole('button', { name: /Save and check/ }).click();
await settle();
ok('Platform services: email on customers\' domains refuses at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));

/* ── 2c · Cloudflare for SaaS (owner, Branding): a missing token and a missing
   CNAME target each name their own box ── */
await resetDeadEnds();
await p.goto(`${B}/settings?tab=branding`, { waitUntil: 'networkidle' });
await settle();
{
  const card = p.locator('[data-testid="saas-provider"]');
  ok('Branding: the owner sees the Cloudflare for SaaS card', await card.count() > 0, 'card not found');
  if (await card.count()) {
    await card.locator('[data-field="saas.zoneId"]').fill('0123456789abcdef0123456789abcdef');
    await card.getByRole('button', { name: /Save and test/ }).click();
    await settle();
    await card.locator('[data-field="saas.apiToken"]').fill('not-a-real-token');
    await card.locator('[data-field="saas.cnameTarget"]').fill('');
    await card.getByRole('button', { name: /Save and test/ }).click();
    await settle();
    ok('Branding: Cloudflare for SaaS refuses at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
  }
}

/* ── 2d · Customer journey: set-up, a new customer, the demo — each refusal at a box on screen ── */
{
  const open = async name => { await p.goto(`${B}/engagement?tab=voice&view=journey`, { waitUntil: 'networkidle' }); await settle(); await resetDeadEnds(); await p.getByRole('button', { name, exact: true }).click(); };
  const none = async what => ok(`Customer journey: ${what} is refused at a box on screen`, (await deadEnds()).length === 0 && await p.getByRole('alert').first().isVisible().catch(() => false), JSON.stringify(await deadEnds()));
  await open('Set-up');
  if (await p.locator('[data-field="cj.company"]').count()) {
    const save = p.getByRole('button', { name: 'Save', exact: true });
    await save.click(); await settle(); await none('no company');
    await p.locator('[data-field="cj.company"]').fill('Test Co'); await p.locator('[data-field="cj.ownerPhone"]').fill('0300'); await save.click(); await settle(); await none('a short phone');
    await open('Add customer');
    const add = p.getByRole('button', { name: 'Add customer', exact: true }).last();
    await add.click(); await settle(); await none('no name');
    await p.locator('[data-field="cj.name"]').fill('Lee'); await p.locator('[data-field="cj.phone"]').fill('+15551234567'); await add.click(); await settle(); await none('no time zone');
    await p.locator('[data-field="cj.timezone"]').selectOption('America/New_York'); await p.locator('[data-field="cj.consent"]').check(); await add.click(); await settle(); await none('consent without its words');
  } else ok('Customer journey: held back on this build, and says so', /being tested/.test(await p.locator('body').innerText()));
}

/* ── 2b · Sign-ups & trials: the booking link and a message's button ──
   Both refuse anything that is not https by naming their box; both boxes must
   be on screen when they do. */
await resetDeadEnds();
await p.goto(`${B}/signups`, { waitUntil: 'networkidle' });
await settle();
await p.locator('[data-field="kickoffUrl"]').fill('ftp://not-a-booking-page');
await p.getByRole('button', { name: 'Save', exact: true }).first().click();
await settle();
ok('Sign-ups: a bad booking link is refused at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
await p.locator('[data-field="kickoffUrl"]').fill('');
await p.locator('[data-field="digestTo"]').fill('not-an-address@');
await p.getByRole('button', { name: 'Save', exact: true }).last().click();
await settle();
ok('Sign-ups: a bad digest address is refused at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
await p.locator('[data-field="digestTo"]').fill('');
if (other0()) {
  await p.goto(`${B}/signups`, { waitUntil: 'networkidle' });
  await settle();
  await p.getByRole('button', { name: 'Message', exact: false }).last().click();
  await p.locator('[data-field="link"]').fill('javascript:alert(1)');
  /* Scoped to the compose panel: the docked Protron panel has a Send of its own. */
  await p.locator('#su-compose').getByRole('button', { name: 'Send', exact: true }).click();
  await settle();
  ok('Sign-ups: a bad message link is refused at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
}

/* ── 2c · Reputation: the review-source form and the owner's Places key ──
   Finding the business, the workspace's own key, and the install key all
   refuse by naming a box; each must be on screen when they do. */
await resetDeadEnds();
await p.goto(`${B}/reputation`, { waitUntil: 'networkidle' });
await settle();
await p.getByRole('button', { name: /Find your business on Google|Reputation settings/ }).first().click();
const repDialog = p.getByRole('dialog', { name: 'Reputation setup' }); // by name: the docked Protron panel is a dialog too
await repDialog.getByRole('button', { name: /Review Sources/ }).click();
await repDialog.locator('[data-field="rep.search"]').fill('');
await repDialog.getByRole('button', { name: /^Search/ }).click();
await settle();
ok('Reputation: an empty business search is refused at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
await repDialog.locator('[data-field="rep.placesKey"]').fill('not-a-google-key');
await repDialog.getByRole('button', { name: 'Save key', exact: true }).click();
await settle();
ok('Reputation: a malformed Places key is refused at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
ok('Reputation: …and the refusal is shown', /does not look like a Google API key/.test(await repDialog.innerText()));
await p.goto(`${B}/settings`, { waitUntil: 'networkidle' });
await p.getByRole('button', { name: /^Platform services/ }).first().click();
await settle();
await p.locator('[data-field="places.installKey"]').fill('AIzaTooShort');
await p.locator('#platform-google-maps').getByRole('button', { name: 'Save key', exact: true }).click();
await settle();
ok('Settings → Platform services: a malformed Google Maps key is refused at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
/* The company register card. */
{
  const card = p.locator('#platform-companies-house');
  await card.locator('[data-field="register.key"]').fill('not a key');
  await card.getByRole('button', { name: 'Save key', exact: true }).click();
  await settle();
  ok('Settings → Platform services: a malformed Companies House key is refused at a box on screen', (await deadEnds()).length === 0 && /does not look like/.test(await card.innerText()), JSON.stringify(await deadEnds()));
}
/* The OpenAI keys card: a paste OpenAI refuses is summed up on the card, never a box that is not there. */
{
  const card = p.locator('#platform-openai-keys');
  await card.locator('[data-field="aikeys.openai"]').fill(`sk-proj-${'x'.repeat(40)}`);
  await card.getByRole('button', { name: /Check and add 1 key/ }).click();
  await settle();
  ok('Settings → Platform services: a refused OpenAI key is reported on the card', (await deadEnds()).length === 0 && /0 added/.test(await card.innerText()), JSON.stringify(await deadEnds()));
}
/* The email finder & verifier card: every service it offers, a malformed key each. */
for (const name of ['Hunter', 'ZeroBounce', 'MillionVerifier']) {
  const card = p.locator('#platform-email-verifier');
  await card.getByRole('radio', { name: new RegExp(`^${name}`) }).click();
  await card.locator('[data-field="verifier.key"]').fill('not a key');
  await card.getByRole('button', { name: 'Save key', exact: true }).click();
  await settle();
  ok(`Settings → Platform services: a malformed ${name} key is refused at a box on screen`, (await deadEnds()).length === 0 && /does not look like/.test(await card.innerText()), JSON.stringify(await deadEnds()));
}

{
  const card = p.locator('#platform-people-finder');
  await card.locator('[data-field="people.key"]').fill('not a key');
  await card.getByRole('button', { name: 'Save key', exact: true }).click();
  await settle();
  ok('Settings → Platform services: a malformed people finder key is refused at a box on screen', (await deadEnds()).length === 0 && /does not look like/.test(await card.innerText()), JSON.stringify(await deadEnds()));
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/people-card.png` });
}

/* ── 2d · Contacts → Find businesses: both boxes refuse by name ──
   Checked before any key or budget, so this runs on an install with no
   Google Maps key at all. */
await resetDeadEnds();
await p.goto(`${B}/contacts`, { waitUntil: 'networkidle' });
await settle();
await p.getByRole('button', { name: /Find businesses/ }).first().click();
const findDialog = p.getByRole('dialog', { name: 'Find businesses' });
await findDialog.getByRole('button', { name: /^Search$/ }).click();
await settle();
ok('Find businesses: an empty search is refused at a box on screen', (await deadEnds()).length === 0, JSON.stringify(await deadEnds()));
ok('Find businesses: …and the refusal is shown', /Say what kind of business/.test(await findDialog.innerText()));
await findDialog.locator('[data-field="prospects.trade"]').fill('plumber');
await findDialog.getByRole('button', { name: /^Search$/ }).click();
await settle();
ok('Find businesses: a missing place is refused at its box', (await deadEnds()).length === 0 && /Say where to look/.test(await findDialog.innerText()), JSON.stringify(await deadEnds()));
await findDialog.getByRole('button', { name: 'Close' }).click();

/* ── 2d2 · Marketplace monitor: an address off the marketplace list and a price that is not a
   number are each refused at their own box (testing only: the page is incubated) ── */
await resetDeadEnds();
await p.goto(`${B}/marketplaces`, { waitUntil: 'networkidle' });
await settle();
if (await p.getByRole('button', { name: /Watch a listing/ }).count()) {
  await p.getByRole('button', { name: /Watch a listing/ }).first().click();
  const mf = p.getByRole('form', { name: 'Listing' });
  await mf.locator('[data-field="url"]').fill('https://example.com/my-shop');
  await mf.getByRole('button', { name: /^Watch it$/ }).click();
  await settle();
  ok('Marketplace monitor: an address off the list is refused at its box', (await deadEnds()).length === 0 && /full https address/.test(await mf.innerText()), JSON.stringify(await deadEnds()));
  await mf.locator('[data-field="url"]').fill('https://www.etsy.com/listing/123');
  await mf.locator('[data-field="myPrice"]').fill('about ten');
  await mf.getByRole('button', { name: /^Watch it$/ }).click();
  await settle();
  ok('Marketplace monitor: a price that is not a number is refused at its box', (await deadEnds()).length === 0 && /Your price is a number/.test(await mf.innerText()), JSON.stringify(await deadEnds()));
} else {
  ok('Marketplace monitor: the page opens here', false, 'no "Watch a listing" button (is marketplace-monitor on for this host?)');
}

/* ── 2e · A project's Prospects tab: splitting a region names the places box ── */
{
  const me = await api('auth.php', { action: 'login', email: EMAIL, password: PASSWORD });
  const acct = me.workspaces?.[0]?.accountId ?? me.user?.accountId;
  const pf = await api('projects.php', { token: me.token, accountId: acct, action: 'save_portfolio', name: 'Forms client', profile: { description: 'A test client' } });
  const pjr = await api('projects.php', { token: me.token, accountId: acct, action: 'save_project', name: 'Forms project', objective: 'Find dentists', portfolioId: pf.id });
  if (!pjr.id) console.log('project not made', pjr);
  await resetDeadEnds();
  await p.goto(`${B}/autopilot?project=${encodeURIComponent(pjr.id)}&tab=prospects`, { waitUntil: 'networkidle' });
  await settle();
  /* A project with no lead source offers the choice first; the daily search's form opens from it. */
  await p.getByRole('button', { name: /Set up a daily search/ }).click({ timeout: 15_000 });
  const region = p.getByLabel('A state or county to split into towns');
  await region.fill('!!', { timeout: 15_000 });
  await p.getByRole('button', { name: /Add its towns/ }).click();
  await settle();
  ok('Prospects tab: a place that is not one is refused at its box', (await deadEnds()).length === 0 && /Say where/.test(await p.innerText('body')), JSON.stringify(await deadEnds()));
}

/* ── 2f · Customer Support → Problem fixes: the Claude Code connection ──
   The owner pastes a trigger address and a token. Each refusal from
   routes/problemFix.ts config_save names fix.url or fix.token; both boxes must
   be on screen when it does, and marked. */
await resetDeadEnds();
await p.goto(`${B}/engagement?tab=fixes`, { waitUntil: 'networkidle' });
await settle();
{
  const url = p.locator('[data-field="fix.url"]');
  const token = p.locator('[data-field="fix.token"]');
  const save = p.getByRole('button', { name: 'Save', exact: true });
  ok('Problem fixes: the connection form shows fix.url, fix.token and fix.hours',
    await url.isVisible() && await token.isVisible() && await p.locator('[data-field="fix.hours"]').isVisible());
  await url.fill('https://example.test/not-a-trigger');
  await save.click();
  await settle();
  ok('Problem fixes: a wrong trigger address is refused at fix.url, on screen',
    (await deadEnds()).length === 0 && (await url.getAttribute('aria-invalid')) === 'true', JSON.stringify(await deadEnds()));
  ok('Problem fixes: …and the refusal is shown', /Paste the trigger address exactly/.test(await p.innerText('body')));
  await url.fill('https://api.anthropic.com/v1/claude_code/routines/trig_formsTest123/fire');
  await token.fill('not-a-token');
  await save.click();
  await settle();
  ok('Problem fixes: a malformed token is refused at fix.token, on screen',
    (await deadEnds()).length === 0 && (await token.getAttribute('aria-invalid')) === 'true', JSON.stringify(await deadEnds()));
  await token.fill('');
  await save.click();
  await settle();
  ok('Problem fixes: an address with no token is refused at fix.token',
    (await deadEnds()).length === 0 && /Paste the token Claude Code showed/.test(await p.innerText('body')), JSON.stringify(await deadEnds()));
}

/* ── 2g · The Report a problem sheet ──
   The sheet refuses an empty report itself; the server (routes/supportReport.ts)
   can still refuse at report.description, report.voice or report.pictures. Each
   of those, answered for real by a stand-in, must land on a box the sheet shows. */
await resetDeadEnds();
await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' });
await settle();
await p.getByTestId('report-problem-button').click();
const sheet = p.getByTestId('protron-report');
await sheet.waitFor({ timeout: 15_000 });
/* It opens on one line and Submit (2026-12-11); the rest is under "Add more details". */
ok('Report a problem: the sheet opens on the description box', await sheet.locator('[data-field="report.description"]').isVisible());
ok('Report a problem: …with the voice note and pictures folded away',
  !(await sheet.locator('[data-field="report.voice"]').isVisible()) && !(await sheet.locator('[data-field="report.pictures"]').isVisible()));
/* The screenshot is taken first; Send waits for it. */
await p.waitForFunction(() => !document.querySelector('[data-testid="protron-report-send"]')?.hasAttribute('disabled'), null, { timeout: 30_000 }).catch(() => {});
await sheet.getByTestId('protron-report-send').click();
await settle();
ok('Report a problem: an empty report is refused at the description, on screen',
  (await deadEnds()).length === 0 && /Say what went wrong/.test(await sheet.innerText()), JSON.stringify(await deadEnds()));
await sheet.locator('[data-field="report.description"]').fill('Forms test: pressing Save on a contact does nothing.');
for (const [field, error] of [['report.description', 'Say what went wrong, in a sentence or two.'], ['report.voice', 'That recording could not be read.'], ['report.pictures', 'Up to 6 pictures in one report.']]) {
  await resetDeadEnds();
  await p.route('**/api/support-report.php', route => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'X-Refused-Field': field },
    body: JSON.stringify({ success: false, error, field }),
  }));
  await sheet.getByTestId('protron-report-send').click();
  await settle();
  await p.unroute('**/api/support-report.php');
  ok(`Report a problem: a refusal at ${field} lands on a box on screen`,
    (await deadEnds()).length === 0 && (await sheet.innerText()).includes(error), JSON.stringify(await deadEnds()));
}
/* A refusal at a folded-away box (voice, pictures) must unfold the sheet —
   the checks above pass only if it did — and every box is then on screen. */
for (const f of ['report.kind', 'report.description', 'report.voice', 'report.pictures']) {
  ok(`Report a problem: unfolded, the sheet shows ${f}`, await sheet.locator(`[data-field="${f}"]`).isVisible());
}
await sheet.getByRole('button', { name: 'Cancel', exact: true }).click();

/* ── 3 · The guard catches what it is for ──
   A refusal naming a box that does not exist anywhere must be recorded and
   reported — otherwise every pass above proves nothing. */
await p.goto(`${B}/settings`, { waitUntil: 'networkidle' });
await resetDeadEnds();
await p.route('**/api/mailbox.php', async (route, req) => {
  if (req.postData()?.includes('"list"')) return route.continue();
  /* Shaped exactly as worker/src/lib/http.ts `fail` shapes a field refusal. */
  await route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'X-Refused-Field': 'no.such.box' },
    body: JSON.stringify({ success: false, error: 'Add your frobnicator first.', field: 'no.such.box' }),
  });
});
await p.getByRole('button', { name: /Add a mailbox/ }).click();
await p.getByRole('button', { name: /Save & validate/ }).first().click();
await settle();
await p.unroute('**/api/mailbox.php');
const caught = await deadEnds();
ok('a refusal for a box that is not there is caught', caught.some(d => d.field === 'no.such.box'), JSON.stringify(caught));
await p.waitForTimeout(600);
const listed = await p.evaluate(async () => {
  const r = await fetch('/api/uireport.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', action: 'list' }) });
  return r.json();
});
ok('…and reported to the owner', (listed.reports ?? []).some(r => r.field === 'no.such.box' && r.api === '/api/mailbox.php'), JSON.stringify(listed).slice(0, 300));

/* The owner sees it in Settings → API Validation. */
await p.goto(`${B}/settings?tab=api-validation`, { waitUntil: 'networkidle' });
await settle();
ok('the Screen checks card lists it', (await p.getByText('no.such.box').count()) > 0);

/* Somebody who is not the owner cannot read the list. */
const other = await api('auth.php', { action: 'register', email: `member-${Date.now()}@example.test`, name: 'Member', password: 'Another-horse-7' });
ok('a customer can still sign up while the owner\'s mailbox is unproved', !!other.token, JSON.stringify(other).slice(0, 200));
if (other.token) {
  const r = await api('uireport.php', { token: other.token, action: 'list' });
  ok('a customer cannot read the reports', !r.success, JSON.stringify(r));
}

/* ── Settings → Webhooks & Sheets: the name box ──
   The button stays disabled while the box is empty, so the refusal is reached
   by asking the server the way the page does; the guard must find the box. */
await resetDeadEnds();
await p.goto(`${B}/settings?tab=webhooks`, { waitUntil: 'networkidle' });
await settle();
const hookRefusal = await p.evaluate(async () => {
  const acct = localStorage.getItem('crm_active_account');
  const r = await fetch('/api/hooks.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId: acct, action: 'create', name: ' ' }) });
  return r.json();
});
await settle();
ok('Webhooks: a nameless webhook is refused on the name box', hookRefusal.field === 'hook.name', JSON.stringify(hookRefusal));
ok('Webhooks: …and that box is on screen', (await deadEnds()).length === 0 && (await p.locator('[data-field="hook.name"]:visible').count()) === 1, JSON.stringify(await deadEnds()));

/* ── Estimating (construction, testing only): the name and the inputs ──
   Asked the way the page asks; each refusal must name a box that is on screen. */
await resetDeadEnds();
await p.goto(`${B}/estimating`, { waitUntil: 'networkidle' });
await settle();
for (const [what, extra, field] of [['a nameless estimate', { title: ' ', inputs: {} }, 'est.title'], ['an estimate with no sizes', { title: 'Shed', inputs: {} }, 'est.inputs']]) {
  const r = await p.evaluate(async x => {
    const acct = localStorage.getItem('crm_active_account');
    const res = await fetch('/api/estimates.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId: acct, action: 'save', preset: 'peb', ...x }) });
    return res.json();
  }, extra);
  ok(`Estimating: ${what} is refused on its box`, r.field === field, JSON.stringify(r));
  ok(`Estimating: …and that box is on screen`, (await p.locator(`[data-field="${field}"]:visible`).count()) === 1);
}

/* ── Construction settings and design reviews (testing only) ── */
await resetDeadEnds();
await p.goto(`${B}/estimating?tab=settings`, { waitUntil: 'networkidle' });
await settle();
for (const [what, settings, field] of [
  ['an engineer with no PEC number', { engineer: { name: 'A. Khan', email: 'eng@example.test' } }, 'cs.engineerPec'],
  ['a bad engineer email', { engineer: { name: 'A. Khan', pec: 'CIVIL/1', email: 'nope' } }, 'cs.engineerEmail'],
  ['milestones that do not add to 100%', { quote: { milestones: [{ label: 'Advance', pct: 50 }] } }, 'cs.milestones'],
  ['automatic quotes with no default margin', { quote: { autoQuote: true } }, 'cs.defaultMargin'],
  ['a short IBAN', { payment: { accountTitle: 'Al Test Steel', iban: 'PK12' } }, 'cs.iban'],
  ['a bank account with no title', { payment: { iban: 'PK36MEZN0001234567890123' } }, 'cs.accountTitle'],
  ['a bad supervisor email', { site: { supervisorEmail: 'nope' } }, 'cs.supervisorEmail'],
]) {
  const r = await p.evaluate(async x => {
    const acct = localStorage.getItem('crm_active_account');
    const res = await fetch('/api/design-jobs.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId: acct, action: 'settings_save', settings: x }) });
    return res.json();
  }, settings);
  ok(`Construction settings: ${what} is refused on its box`, r.field === field, JSON.stringify(r));
  ok('Construction settings: …and that box is on screen', (await p.locator(`[data-field="${field}"]:visible`).count()) === 1);
}
/* PayFast on the same settings page (routes/payfast.ts): each refusal lands on its box. */
await p.goto(`${B}/estimating?tab=settings`, { waitUntil: 'networkidle' });
await settle();
for (const [what, extra, field] of [
  ['a Merchant ID that is not digits', { merchantId: 'abc', merchantName: 'Al Test', securedKey: 'k' }, 'pf.merchantId'],
  ['no merchant name', { merchantId: '102', merchantName: '', securedKey: 'k' }, 'pf.merchantName'],
  ['no Secured Key on a first save', { merchantId: '102', merchantName: 'Al Test' }, 'pf.securedKey'],
]) {
  const r = await p.evaluate(async x => {
    const acct = localStorage.getItem('crm_active_account');
    const res = await fetch('/api/payfast.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId: acct, action: 'config_save', ...x }) });
    return res.json();
  }, extra);
  ok(`PayFast: ${what} is refused on its box`, r.field === field, JSON.stringify(r));
  ok('PayFast: …and that box is on screen', (await p.locator(`[data-field="${field}"]:visible`).count()) === 1);
}
await p.goto(`${B}/design-reviews?estimate=est_missing`, { waitUntil: 'networkidle' });
await settle();
/* The client email and due date boxes are proved by test:construction, which has a real estimate to send. */
for (const [what, extra, field] of [['an estimate that is not there', {}, 'dj.estimate']]) {
  const r = await p.evaluate(async x => {
    const acct = localStorage.getItem('crm_active_account');
    const res = await fetch('/api/design-jobs.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId: acct, action: 'create', estimateId: 'est_missing', ...x }) });
    return res.json();
  }, extra);
  ok(`Design reviews: ${what} is refused on a box`, r.field === field, JSON.stringify(r));
  ok('Design reviews: …and that box is on screen', (await p.locator(`[data-field="${field}"]:visible`).count()) === 1);
}

/* The project tracker's payments tab: a statement without the columns is refused on its button. Its other
   boxes need a running project and are proved by test:projects. */
await p.goto(`${B}/project-tracker?payments=1`, { waitUntil: 'networkidle' });
await settle();
{
  const r = await p.evaluate(async () => {
    const acct = localStorage.getItem('crm_active_account');
    const res = await fetch('/api/site-projects.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId: acct, action: 'statement', csv: 'nothing,useful\n1,2' }) });
    return res.json();
  });
  ok('Project tracker: a statement without its columns is refused on its box', r.field === 'sp.statement', JSON.stringify(r));
  ok('Project tracker: …and that box is on screen', (await p.locator('[data-field="sp.statement"]:visible').count()) === 1);
}

ok('no page errors', !errs.length, errs.join(' | '));
await b.close();
console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
