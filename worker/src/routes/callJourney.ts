/**
 * The customer journey (Customer Support → Voice → Customer journey) and the
 * two addresses the outside world uses.
 *
 *   POST /api/call-journey.php           signed-in: settings, customers, calls, quotations, the rehearsal
 *   GET  /api/call-journey.php?action=pdf&accountId=&id=   the quotation's PDF
 *   POST /api/call-meeting-webhook.php   Twilio: what happens in and after the three-way call (signed)
 *   GET  /api/service-quote.php?t=       the customer's quotation page, &pdf=1; the link is the permission
 *   POST /api/service-quote.php          { t, action: accept | pay }
 *
 * Every signed-in action checks the workspace first and finds its row by id
 * and workspace together, so another workspace's id is simply not found.
 */
import { addr, bearer, body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env, type SessionUser } from '../lib/db';
import { rateLimit } from '../lib/rateLimit';
import { recordEvent, rid, upsertPerson } from '../lib/engagement';
import { E164, loadSmsConfig } from '../lib/sms';
import { hasConsent } from '../lib/smsConsent';
import { twilioSigned } from './misc';
import { bookingPageOf, createBooking } from './booking';
import { createPayLink, storefrontMode, storefrontReady } from './storefront';
import { consentsOf, liveKeys, onDoNotCall, recordCallConsent } from '../lib/callGate';
import {
  bringOwnerBack, callOrigin, claimBack, enqueue, loadCallSettings, loadJourney, loadMeeting, markStep, placeJob, scheduleBookingCalls,
  type JobRow, type JourneyRow, type MeetingRow,
} from '../lib/callQueue';
import { CONSENT_KINDS, PURPOSES, cleanCallSettings, cleanPhone, demoSlot, gateProblem, isConsentKind, isPurpose, sayWhen, waitTwiml, type ConsentKind } from '../lib/callJourney';
import { isZone, utcToWall } from '../lib/bookingTime';
import { LINK_MS, lineOf, newToken, webPhoneLink, webReady } from '../lib/webLine';
import { draftFirst, sendFirst } from '../lib/callWrite';
import { acceptQuote, advanceOrder, advancePaidBy, PAID_BY, customerView, loadQuote, quoteByToken, quoteExpired, quoteLink, saveQuote, sendQuote, serviceQuotePdf, type QuoteRow } from '../lib/serviceQuotes';

type Rec = Record<string, unknown>;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
const xmlRes = (t: string) => new Response(t, { headers: { 'Content-Type': 'text/xml' } });
const pdfRes = (bytes: Uint8Array, name: string) => new Response(bytes, {
  headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' },
});
/** The rehearsal exists only where the testing site's password lock does. */
const isTestingSite = (env: Env) => !!(env.STAGING_GATE_HASH || env.STAGING_GATE);

const quoteOut = (env: Env, q: QuoteRow) => {
  let approval: unknown = null;
  try { approval = q.approval ? JSON.parse(q.approval) : null; } catch { /* none */ }
  return { ...customerView(q, false), id: q.id, journeyId: q.journey_id, currency: q.currency, totalCents: q.total_cents, advanceCents: q.advance_cents, rawLines: JSON.parse(q.lines) as unknown,
    customerEmail: q.customer_email, customerPhone: q.customer_phone, validDays: q.valid_days, sentAt: q.sent_at, sentVia: q.sent_via, sendNote: q.send_note, advancePaidAt: q.advance_paid_at, approval,
    link: q.sent_at ? quoteLink(env, q) : '' };
};
const jobOut = (j: JobRow) => ({ id: j.id, purpose: j.purpose, label: isPurpose(j.purpose) ? PURPOSES[j.purpose].label : j.purpose, to: j.to_number, dueAt: j.due_at, status: j.status, attempts: j.attempts, note: j.last_error });
/** A web journey's two phones: their links, and whether each page is open now. */
async function phonesOf(env: Env, j: JourneyRow) {
  if (j.line !== 'web') return null;
  const on = await lineOf(env, j.id)?.state().catch(() => null) ?? { owner: false, customer: false };
  const live = Date.parse(j.created_at) > Date.now() - LINK_MS;
  return { owner: { on: on.owner, link: live ? webPhoneLink(callOrigin(env), j.owner_line) : '' }, customer: { on: on.customer, link: live ? webPhoneLink(callOrigin(env), j.customer_line) : '' } };
}

const journeyOut = (j: JourneyRow) => {
  let steps: Rec = {};
  try { steps = JSON.parse(j.steps) as Rec; } catch { /* none */ }
  return { id: j.id, name: j.name, phone: j.phone, email: j.email, timezone: j.timezone, need: j.need, source: j.source, demo: !!j.demo, line: j.line, status: j.status, bookingAt: j.booking_at, steps, stoppedAt: j.stopped_at, stoppedBy: j.stopped_by, createdAt: j.created_at, updatedAt: j.updated_at };
};

/** What is in the way of the whole journey, said one by one. */
async function readiness(env: Env, accountId: string) {
  const s = await loadCallSettings(env, accountId);
  const creds = await loadSmsConfig(env, accountId).catch(() => null);
  const voice = s.voiceAgentId ? await env.DB.prepare('SELECT phone_number, provider FROM crm_voice_agents WHERE id = ? AND account_id = ?').bind(s.voiceAgentId, accountId).first<{ phone_number: string; provider: string }>() : null;
  const mode = await storefrontMode(env, accountId);
  const hook = await env.DB.prepare("SELECT 1 AS n FROM crm_storefront WHERE account_id = ? AND COALESCE(webhook_secret, '') != ''").bind(accountId).first();
  /* Said only where they exist: a rehearsal needs neither the owner's number nor Twilio. */
  const web = isTestingSite(env) && webReady(env) ? ' Web phones work without it.' : '';
  return {
    settings: s,
    checks: [
      { key: 'company', ok: !!(s.company && s.ownerPhone && s.ownerTimezone), says: s.company && s.ownerPhone && s.ownerTimezone ? 'Company, your phone and your time zone are saved.' : s.company && s.ownerTimezone ? `Add your own phone number.${web}` : 'Add the company name, your phone and your time zone.' },
      { key: 'agent', ok: !!voice && E164.test(voice.phone_number) && voice.provider === 'twilio', says: !voice ? 'Choose which voice agent makes these calls.' : voice.provider !== 'twilio' ? `The voice agent’s number is on Vapi. Joining two people on one telephone call needs a Twilio number.${web}` : E164.test(voice.phone_number) ? `Calls go out from ${voice.phone_number}.` : 'The voice agent has no Twilio number yet. Give it one under Phone calls.' },
      { key: 'twilio', ok: !!creds?.authToken, says: creds?.authToken ? 'Twilio details are saved.' : 'Add your Twilio account in Settings → Email & SMS.' },
      { key: 'ai', ok: (await liveKeys(env, accountId)).length > 0, says: (await liveKeys(env, accountId)).length ? 'An AI key that can talk is ready.' : 'No AI key here can hold a live conversation.' },
      { key: 'booking', ok: !!(await bookingPageOf(env, accountId)), says: (await bookingPageOf(env, accountId)) ? 'Your booking page’s hours are used for free times.' : 'Publish your booking page, so the AI knows your free times. A demo does not need it.' },
      { key: 'pay', ok: await storefrontReady(env, accountId) && !!hook, says: !mode ? 'No payment account is connected, so quotations go without a pay button.' : !hook ? 'Your payment account is connected, but its webhook is not, so a payment would not be marked here. Finish it under Getting paid.' : `Advances are paid into your own account (${mode === 'test' ? 'test mode: no real money' : 'live: real money'}).` },
    ],
  };
}

export async function handleCallJourney(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const user = await userFromToken(env.DB, bearer(req, url));
    if (!user) return fail('Sign in again — this needs a current session.', 401, { code: 'unauthorised' });
    const accountId = clip(url.searchParams.get('accountId'), 64);
    const access = await workspaceAccess(env.DB, user, accountId);
    if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403);
    if (url.searchParams.get('action') !== 'pdf') return fail('Unknown action.', 400);
    const q = await loadQuote(env, accountId, clip(url.searchParams.get('id'), 80));
    return q ? pdfRes(serviceQuotePdf(q), `${q.number}-v${q.version}.pdf`) : fail('That quotation is not in this workspace.', 404);
  }
  const d = await body<Rec>(req);
  const user = await userFromToken(env.DB, d.token as string | undefined);
  if (!user) return fail('Sign in again — this needs a current session.', 401, { code: 'unauthorised' });
  const accountId = clip(d.accountId, 64);
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403);
  const act = clip(d.action, 40);

  if (act === 'status') return json({ success: true, ...(await readiness(env, accountId)), consentKinds: CONSENT_KINDS, demo: isTestingSite(env), webPhones: isTestingSite(env) && webReady(env) });

  if (act === 'settings_save') {
    const r = cleanCallSettings((d.settings ?? {}) as Rec);
    if (r.error !== undefined) return fail(r.error, 200, { field: r.field });
    if (r.settings.voiceAgentId && !(await env.DB.prepare('SELECT 1 AS n FROM crm_voice_agents WHERE id = ? AND account_id = ?').bind(r.settings.voiceAgentId, accountId).first())) return fail('That voice agent is not in this workspace.', 200, { field: 'cj.voiceAgentId' });
    await env.DB.prepare('INSERT INTO crm_call_settings (account_id, data, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
      .bind(accountId, JSON.stringify(r.settings), nowIso(), user.email).run();
    return json({ success: true, ...(await readiness(env, accountId)) });
  }

  if (act === 'list') {
    const { results } = await env.DB.prepare('SELECT * FROM crm_journeys WHERE account_id = ? ORDER BY updated_at DESC LIMIT 100').bind(accountId).all<JourneyRow>();
    const { results: jobs } = await env.DB.prepare("SELECT * FROM crm_call_jobs WHERE account_id = ? AND status IN ('waiting', 'calling') ORDER BY due_at LIMIT 300").bind(accountId).all<JobRow>();
    return json({ success: true, now: nowIso(), journeys: (results ?? []).map(j => ({ ...journeyOut(j), next: (jobs ?? []).filter(x => x.journey_id === j.id).map(jobOut)[0] ?? null })) });
  }

  if (act === 'save') return saveCustomer(env, accountId, user, d);
  if (act === 'demo') return runDemo(env, ctx, accountId, user, d);

  /* Everything below is about one customer of this workspace. */
  const j = await loadJourney(env, accountId, clip(d.id, 80));
  if (!j) return fail('That customer is not in this workspace.', 404);

  if (act === 'get') {
    const [jobs, calls, meeting, quotes, consents, texts, dnc] = await Promise.all([
      env.DB.prepare('SELECT * FROM crm_call_jobs WHERE account_id = ? AND journey_id = ? ORDER BY due_at DESC LIMIT 60').bind(accountId, j.id).all<JobRow>(),
      env.DB.prepare('SELECT id, purpose, to_number AS toNumber, from_number AS fromNumber, direction, status, outcome, duration_s AS durationSeconds, transcript, created_at AS createdAt FROM crm_voice_sessions WHERE account_id = ? AND journey_id = ? ORDER BY created_at DESC LIMIT 40').bind(accountId, j.id).all<{ purpose: string }>(),
      env.DB.prepare('SELECT * FROM crm_meetings WHERE account_id = ? AND journey_id = ? AND customer_joined_at != \'\' ORDER BY created_at DESC LIMIT 1').bind(accountId, j.id).first<MeetingRow>(),
      env.DB.prepare('SELECT * FROM crm_service_quotes WHERE account_id = ? AND journey_id = ? ORDER BY created_at DESC LIMIT 20').bind(accountId, j.id).all<QuoteRow>(),
      env.DB.prepare('SELECT purpose, wording, method, place, recorded_by AS recordedBy, at, revoked_at AS revokedAt FROM crm_call_consents WHERE account_id = ? AND phone = ?').bind(accountId, j.phone).all(),
      hasConsent(env, accountId, j.phone), onDoNotCall(env, accountId, j.phone),
    ]);
    return json({
      success: true, now: nowIso(), journey: journeyOut(j), phones: await phonesOf(env, j), jobs: (jobs.results ?? []).map(jobOut),
      calls: (calls.results ?? []).map(c => ({ ...c, label: isPurpose(c.purpose) ? PURPOSES[c.purpose].label : 'Phone call' })),
      meeting: meeting ? { at: meeting.customer_joined_at, endedAt: meeting.ended_at, endedBy: meeting.ended_by, notesOk: meeting.notes_ok, transcript: meeting.transcript, notes: meeting.notes ? JSON.parse(meeting.notes) as unknown : null, state: meeting.notes_state, error: meeting.notes_error } : null,
      quotes: (quotes.results ?? []).map(q => quoteOut(env, q)), consents: consents.results ?? [], textsOk: texts, doNotCall: dnc,
      blocked: gateProblem({ purpose: 'customer_intro', optedOut: false, onDnc: dnc, consents: await consentsOf(env, accountId, j.phone), timezone: j.timezone, stopped: !!j.stopped_at, atMs: Date.now() }),
    });
  }

  if (act === 'call_now') {
    if (j.stopped_at) return fail('Calls to this customer have been stopped.');
    /* One that is still waiting to go is moved to now: pressing twice must not ring them twice. */
    const old = await env.DB.prepare("SELECT unique_key FROM crm_call_jobs WHERE account_id = ? AND journey_id = ? AND purpose = 'customer_intro' AND status = 'waiting' LIMIT 1").bind(accountId, j.id).first<{ unique_key: string }>();
    const id = await enqueue(env, { accountId, journey: j, purpose: 'customer_intro', to: j.phone, dueMs: Date.now(), key: old?.unique_key ?? `customer_intro:${j.id}:${nowIso().slice(0, 16)}` });
    const r = await placeJob(env, id);
    return r.ok ? json({ success: true, message: r.says }) : fail(r.says);
  }

  if (act === 'job_now') {
    /* The owner's own press: the call goes through every check it would have passed at its time. */
    const at = nowIso();
    const moved = await env.DB.prepare("UPDATE crm_call_jobs SET due_at = ?, try_at = ?, updated_at = ? WHERE id = ? AND account_id = ? AND journey_id = ? AND status = 'waiting'").bind(at, at, at, clip(d.jobId, 80), accountId, j.id).run();
    if ((moved.meta?.changes ?? 0) !== 1) return fail('That call is not waiting any more.', 404);
    const r = await placeJob(env, clip(d.jobId, 80));
    return r.ok ? json({ success: true, message: r.says }) : fail(r.says);
  }
  if (act === 'book_now') {
    if (!j.demo) return fail('Only a demo can be booked without asking the customer.');
    if (j.booking_id && Date.parse(j.booking_at) > Date.now()) return fail('There is already a booking coming up.');
    return json({ success: true, message: await bookDemo(env, j) });
  }
  if (act === 'write_draft') {
    const r = await draftFirst(env, j);
    return r.ok ? json({ success: true, subject: r.subject, body: r.body, text: r.text }) : fail(r.error);
  }
  if (act === 'write_send') {
    if (j.stopped_at) return fail('Contact with this customer has been stopped.');
    /* The press is the owner's yes. */
    if (d.yes !== true) return fail('Confirm that you want to send it.');
    const r = await sendFirst(env, j, { subject: d.subject, body: d.body, text: d.text }, user.email, p => ctx.waitUntil(p));
    return r.ok ? json({ success: true, message: r.says }) : fail(r.says, 200, r.field ? { field: r.field } : {});
  }

  if (act === 'consent') {
    const kind = d.kind;
    if (!isConsentKind(kind)) return fail('Choose what they agreed to.', 200, { field: 'cj.consent' });
    if (d.revoke === true) {
      await env.DB.prepare('UPDATE crm_call_consents SET revoked_at = ? WHERE account_id = ? AND phone = ? AND purpose = ?').bind(nowIso(), accountId, j.phone, kind).run();
      return json({ success: true });
    }
    const problem = await writeConsent(env, accountId, user, j.phone, [kind], d);
    return problem ?? json({ success: true });
  }

  if (act === 'stop') {
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare("UPDATE crm_journeys SET stopped_at = ?, stopped_by = ?, status = 'stopped', updated_at = ? WHERE id = ? AND account_id = ? AND stopped_at = ''").bind(now, user.email, now, j.id, accountId),
      env.DB.prepare("UPDATE crm_call_jobs SET status = 'cancelled', last_error = 'You stopped all calls to this customer.', updated_at = ? WHERE account_id = ? AND journey_id = ? AND status = 'waiting'").bind(now, accountId, j.id),
    ]);
    await recordEvent(env, accountId, { kind: 'call.stopped', personId: j.person_id, refId: j.id, summary: `${user.email} stopped all calls to ${j.name || j.phone}.` });
    return json({ success: true });
  }
  if (act === 'resume') {
    await env.DB.prepare("UPDATE crm_journeys SET stopped_at = '', stopped_by = '', status = 'active', updated_at = ? WHERE id = ? AND account_id = ?").bind(nowIso(), j.id, accountId).run();
    return json({ success: true });
  }

  if (act === 'quote_save') {
    const r = await saveQuote(env, j, { ...(d.quote as Rec ?? {}), id: d.quoteId ? clip(d.quoteId, 80) : undefined }, user.email);
    return r.ok ? json({ success: true, quote: quoteOut(env, r.quote) }) : fail(r.error, 200, r.field ? { field: r.field } : {});
  }
  if (act === 'quote_send') {
    const q = await loadQuote(env, accountId, clip(d.quoteId, 80));
    if (!q || q.journey_id !== j.id) return fail('That quotation is not in this workspace.', 404);
    /* The press is the owner's yes, and it is written down as one. */
    if (d.yes !== true) return fail('Confirm that you want to send it.');
    const r = await sendQuote(env, accountId, q.id, { who: user.email, at: nowIso(), words: `Pressed “Send” on ${q.number} version ${q.version}`, via: 'app' }, p => ctx.waitUntil(p));
    return r.ok ? json({ success: true, message: r.says }) : fail(r.says);
  }
  if (act === 'quote_paid') {
    const q = await loadQuote(env, accountId, clip(d.quoteId, 80));
    if (!q || q.journey_id !== j.id) return fail('That quotation is not in this workspace.', 404);
    const how = PAID_BY.find(x => x === d.how);
    if (!how) return fail('Choose how it was paid.', 200, { field: 'sq.how' });
    if (!(await advancePaidBy(env, q, how, user.email, p => ctx.waitUntil(p)))) return fail('Only an accepted quotation with an unpaid advance can be marked.');
    return json({ success: true, message: 'Recorded. The calls before the team arrives are planned.' });
  }
  return fail(`"${act}" is not something this endpoint does.`, 400);
}

/** Write down consent, or say what is missing from it. */
async function writeConsent(env: Env, accountId: string, user: SessionUser, phone: string, kinds: ConsentKind[], d: Rec): Promise<Response | null> {
  const wording = clip(d.wording, 1000), method = clip(d.method, 80), place = clip(d.place, 200);
  if (wording.length < 15) return fail('Write the words they agreed to, as they saw or heard them.', 200, { field: 'cj.wording' });
  if (method.length < 2) return fail('Say how they agreed: a form, in writing, on a call.', 200, { field: 'cj.method' });
  if (await onDoNotCall(env, accountId, phone)) return fail('This number is on your do-not-call list. Take it off there first, with the reason.', 200, { field: 'cj.phone' });
  for (const purpose of kinds) await recordCallConsent(env, accountId, { phone, purpose, wording, method, place, by: user.email });
  return null;
}

async function saveCustomer(env: Env, accountId: string, user: SessionUser, d: Rec): Promise<Response> {
  const name = clip(d.name, 120), phone = cleanPhone(d.phone), emailRaw = clip(d.email, 200), tz = clip(d.timezone, 64);
  if (!name) return fail('Enter their name.', 200, { field: 'cj.name' });
  if (!E164.test(phone)) return fail('Enter their phone in international format, e.g. +15551234567.', 200, { field: 'cj.phone' });
  const email = emailRaw ? addr(emailRaw) : '';
  if (email === null) return fail('That email address is not complete.', 200, { field: 'cj.email' });
  if (!isZone(tz)) return fail('Choose their time zone. Without it they cannot be called: the hours could not be checked.', 200, { field: 'cj.timezone' });
  const kinds = (Array.isArray(d.consents) ? d.consents : []).filter(isConsentKind);
  if (kinds.length) { const p = await writeConsent(env, accountId, user, phone, kinds, d); if (p) return p; }
  /* Started from a prospect on a business workspace's Overview: kept, so its progress is read there without guessing. */
  const prospectId = clip(d.prospectId, 80);
  const from = prospectId && await env.DB.prepare('SELECT 1 AS n FROM crm_project_prospects WHERE id = ? AND account_id = ?').bind(prospectId, accountId).first() ? prospectId : '';
  const person = await upsertPerson(env, accountId, { email, phone, name, source: 'journey' });
  const id = rid('jrn');
  const now = nowIso();
  const s = await loadCallSettings(env, accountId);
  await env.DB.prepare('INSERT INTO crm_journeys (id, account_id, voice_agent_id, person_id, name, phone, email, timezone, need, source, prospect_id, steps, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, accountId, s.voiceAgentId, person.id, name, phone, email, tz, clip(d.need, 500), from ? 'a prospect' : 'added by hand', from, JSON.stringify({ found: now }), user.email, now, now).run();
  return json({ success: true, id });
}

/**
 * A rehearsal with real phones: the owner's and a second one whose holder has
 * agreed. Real calls and a real quotation; money only in the processor's test
 * mode. Everything it makes is marked as a demo. Calling hours, STOP and the
 * do-not-call list hold here as they do for a customer.
 */
async function runDemo(env: Env, ctx: ExecutionContext, accountId: string, user: SessionUser, d: Rec): Promise<Response> {
  if (!isTestingSite(env)) return fail('The demo runs on the testing site only.', 403);
  const web = d.line === 'web';
  if (web && !webReady(env)) return fail('Web phones are not available on this install.');
  /* A web phone needs no number. The records do, so each side gets one from the
     ranges kept for fiction: it can never be anybody's. */
  const made = (area: string) => `+1${area}55501${String(crypto.getRandomValues(new Uint8Array(1))[0] % 100).padStart(2, '0')}`;
  const pick = (list: string[]) => list[crypto.getRandomValues(new Uint8Array(1))[0] % list.length];
  const owner = web ? made(pick(['202', '303', '404', '512'])) : cleanPhone(d.ownerPhone), phone = web ? made(pick(['213', '305', '615', '713'])) : cleanPhone(d.customerPhone), ownerTz = clip(d.ownerTimezone, 64), tz = clip(d.customerTimezone, 64), name = clip(d.name, 120), emailRaw = clip(d.email, 200);
  if (!E164.test(owner)) return fail('Enter your own phone in international format.', 200, { field: 'cd.ownerPhone' });
  if (!isZone(ownerTz)) return fail('Choose your time zone.', 200, { field: 'cd.ownerTimezone' });
  if (!name) return fail('Enter the name of the person playing the customer.', 200, { field: 'cd.name' });
  if (!E164.test(phone)) return fail('Enter the customer’s phone in international format.', 200, { field: 'cd.customerPhone' });
  if (phone === owner) return fail('Use two different phones: both are on the line at once.', 200, { field: 'cd.customerPhone' });
  if (!isZone(tz)) return fail('Choose the customer’s time zone.', 200, { field: 'cd.customerTimezone' });
  const email = emailRaw ? addr(emailRaw) : '';
  if (email === null) return fail('That email address is not complete.', 200, { field: 'cd.email' });
  if (d.agreed !== true) return fail('Tick the box: the second phone may be called only if its holder agreed.', 200, { field: 'cd.agreed' });
  if (await onDoNotCall(env, accountId, phone)) return fail('That number is on your do-not-call list, so the demo will not call it.', 200, { field: 'cd.customerPhone' });
  if ((await storefrontMode(env, accountId)) === 'live') return fail('Your payment account is in live mode. Connect a test key before a demo, so nobody is really charged.');
  const s = await loadCallSettings(env, accountId);
  if (!s.company || !s.voiceAgentId) return fail('Save the company and the voice agent in the set-up first.', 200, { field: 'cj.company' });
  const now = nowIso();
  const wording = `${name} agreed to take part in a demo: calls to this number from an AI assistant that listens and takes notes, and messages about the demo.`;
  for (const purpose of ['marketing', 'service'] as const) await recordCallConsent(env, accountId, { phone, purpose, wording, method: 'told the person running the demo', place: 'demo', by: user.email });
  if (d.textsOk === true) {
    await env.DB.prepare('INSERT INTO crm_sms_consents (account_id, phone, contact_id, wording, ip, at) VALUES (?,?,?,?,?,?) ON CONFLICT(account_id, phone) DO NOTHING').bind(accountId, phone, '', `${name} agreed to receive text messages about the demo. Recorded by ${user.email}.`, 'demo', now).run();
  }
  const person = await upsertPerson(env, accountId, { email, phone, name: `${name} (demo)`, source: 'demo' });
  const id = rid('jrn');
  await env.DB.prepare('INSERT INTO crm_journeys (id, account_id, voice_agent_id, person_id, name, phone, email, timezone, need, source, demo, owner_phone, owner_tz, steps, created_by, created_at, updated_at, line, owner_line, customer_line) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?)')
    .bind(id, accountId, s.voiceAgentId, person.id, name, phone, email, tz, clip(d.need, 300) || 'a quotation', 'demo', owner, ownerTz, JSON.stringify({ found: now }), user.email, now, now, web ? 'web' : '', web ? newToken() : '', web ? newToken() : '').run();
  const j = (await loadJourney(env, accountId, id))!;
  /* The pages have to be opened before anything can ring them. */
  if (web) return json({ success: true, id, message: 'The two web phones are ready. Open one link on each device.' });

  if (d.start === 'booking') return json({ success: true, id, message: await bookDemo(env, j) });
  const job = await enqueue(env, { accountId, journey: j, purpose: 'customer_intro', to: phone, dueMs: Date.now(), key: `customer_intro:${id}` });
  void ctx;
  const r = await placeJob(env, job);
  return r.ok ? json({ success: true, id, message: `Calling ${name}. The AI offers a time about five minutes away.` }) : fail(r.says, 200, { id });
}

/** Straight to the booking: about three minutes from now, so the alert comes after one. */
async function bookDemo(env: Env, j: JourneyRow): Promise<string> {
  const start = demoSlot(Date.now());
  const w = utcToWall(start, j.owner_tz);
  const page = await bookingPageOf(env, j.account_id);
  const b = await createBooking(env, {
    accountId: j.account_id, pub: page?.pub ?? { title: 'Phone call', timezone: j.owner_tz }, rules: { timezone: j.owner_tz, weekly: {}, duration: 15 }, slotDate: w.date, slotTime: w.time,
    guestName: j.name, guestEmail: j.email, guestPhone: j.phone, notes: `[Demo] ${j.need}`, timezone: j.timezone, origin: callOrigin(env), source: 'demo',
  });
  await env.DB.prepare('UPDATE crm_journeys SET booking_id = ?, booking_at = ?, updated_at = ? WHERE id = ?').bind(b.id, new Date(start).toISOString(), nowIso(), j.id).run();
  await markStep(env, j.account_id, j.id, 'booked');
  await scheduleBookingCalls(env, (await loadJourney(env, j.account_id, j.id))!, b.id, start);
  return `Booked ${sayWhen(start, j.owner_tz, Date.now())}. Your phone rings two minutes before.`;
}

/* ── Twilio, during the three-way call ─────────────────────────────────── */

export async function handleCallMeeting(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const id = clip(url.searchParams.get('m'), 80), what = clip(url.searchParams.get('w'), 20);
  const form = await req.formData().catch(() => null);
  const given = req.headers.get('X-Twilio-Signature') ?? '';
  const refused = () => new Response('not signed', { status: 403 });
  if (!form || !given || !/^meet[A-Za-z0-9_-]{4,70}$/.test(id)) return refused();
  const m = await env.DB.prepare('SELECT * FROM crm_meetings WHERE id = ?').bind(id).first<MeetingRow>();
  const creds = m ? await loadSmsConfig(env, m.account_id).catch(() => null) : null;
  if (!m || !creds?.authToken || !(await twilioSigned(creds.authToken, given, req.url, env.APP_ORIGIN, form))) return refused();

  const callSid = clip(form.get('CallSid'), 40);
  const over = /^(completed|busy|failed|no-answer|canceled)$/i.test(clip(form.get('CallStatus'), 20));

  if (what === 'room') {
    const conf = clip(form.get('ConferenceSid'), 40), ev = clip(form.get('StatusCallbackEvent'), 40);
    if (/^CF[0-9a-f]{32}$/i.test(conf) && !m.conference_sid) await env.DB.prepare("UPDATE crm_meetings SET conference_sid = ?, updated_at = ? WHERE id = ? AND conference_sid = ''").bind(conf, nowIso(), m.id).run();
    if (ev === 'participant-leave' && callSid && callSid === m.customer_sid) {
      /* The owner's own <Dial action> normally brings the AI back within a
         second. If Twilio did not ask, this does; `back_at` lets one win. */
      ctx.waitUntil((async () => {
        await new Promise(r => setTimeout(r, 5_000));
        const now = await loadMeeting(env, m.account_id, m.id);
        if (now && !now.back_at && now.ended_by !== 'owner') {
          const did = await bringOwnerBack(env, now, 'readback');
          console.log(`[calls] ${m.id}: owner brought back by the leave report: ${did}`);
        }
      })());
    }
    return new Response('', { status: 204 });
  }
  const twiml = await meetingTwiml(env, m, what, { callSid, over });
  return twiml ? xmlRes(twiml) : new Response('', { status: 204 });
}

/** What the caller's line should do next in a three-way call: asked by Twilio (signed, above) and by our own line (lib/webPhone.ts). */
export async function meetingTwiml(env: Env, m: MeetingRow, what: string, o: { callSid: string; over: boolean }): Promise<string> {
  const { callSid, over } = o;
  if (what === 'wait') return waitTwiml();
  if (what === 'warn') return `${HEAD}<Response><Say>Your call has two minutes left.</Say></Response>`;

  if (what === 'owner') {
    /* The owner's place in the room ended and their line is still open: the
       customer has gone, or nobody came. The AI takes them back. When it is
       the owner who hung up, there is nobody to talk to. */
    if (callSid !== m.owner_sid || over) return `${HEAD}<Response/>`;
    const twiml = await claimBack(env, m, m.customer_joined_at ? 'readback' : 'noanswer');
    /* Already taken back by the leave report below: that redirect wins, and this answer is not used. */
    return twiml || `${HEAD}<Response><Pause length="10"/></Response>`;
  }
  if (what === 'customer') {
    if (callSid !== m.customer_sid || over) return `${HEAD}<Response/>`;
    return `${HEAD}<Response><Say>The call has ended. Thank you for your time. Goodbye.</Say><Hangup/></Response>`;
  }
  return '';
}

/* ── The customer's quotation page ─────────────────────────────────────── */

const TOKEN = /^[0-9a-f]{32}$/;
const ipOf = (req: Request) => req.headers.get('CF-Connecting-IP') ?? '';

export async function handleServiceQuote(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const d: Rec = req.method === 'GET' ? {} : await body<Rec>(req);
  const token = clip(req.method === 'GET' ? url.searchParams.get('t') : d.t, 40).toLowerCase();
  const gone = () => fail('This quotation link is not valid, or the quotation has been withdrawn.', 404, { code: 'not_found' });
  if (!TOKEN.test(token)) return gone();
  const lim = await rateLimit(env, req.method === 'GET' ? { what: 'service-quote-view', who: ipOf(req) || token, max: 120, windowSeconds: 3600 } : { what: 'service-quote-act', who: `${token}:${ipOf(req)}`, max: 15, windowSeconds: 3600 });
  if (!lim.allowed) return fail('Too many requests. Try again in a while.', 429);
  const q = await quoteByToken(env, token);
  if (!q) return gone();
  const pay = async () => q.advance_cents > 0 && await storefrontReady(env, q.account_id) && (!q.demo || (await storefrontMode(env, q.account_id)) === 'test');

  if (req.method === 'GET') {
    if (url.searchParams.get('pdf') === '1') return pdfRes(serviceQuotePdf(q), `${q.number}-v${q.version}.pdf`);
    return json({ success: true, quote: customerView(q, await pay()) });
  }
  if (d.action === 'accept') {
    if (q.status === 'accepted') return fail('This quotation has already been accepted.', 200, { code: 'already' });
    if (quoteExpired(q)) return fail(`This quotation expired on ${q.valid_until}. Ask for an updated one.`, 200, { code: 'expired' });
    const name = clip(d.name, 120);
    if (name.length < 2) return fail('Type your full name to accept.', 200, { field: 'sv.name' });
    if (d.agree !== true) return fail('Tick the box to confirm you accept the quotation and its terms.', 200, { field: 'sv.agree' });
    if (!(await acceptQuote(env, q, name, ipOf(req), p => ctx.waitUntil(p)))) return fail('This quotation has already been accepted.', 200, { code: 'already' });
    return json({ success: true, quote: customerView((await loadQuote(env, q.account_id, q.id))!, await pay()) });
  }
  if (d.action === 'pay') {
    if (q.status !== 'accepted') return fail('Accept the quotation first.');
    if (q.advance_paid_at) return fail('The advance has already been paid. Thank you.', 200, { code: 'paid' });
    if (!(await pay())) return fail('Card payment is not set up for this quotation. Please ask the business how to pay.');
    /* The amount is the stored quotation's; nothing in this request is a number. */
    const order = await advanceOrder(env, q);
    const link = quoteLink(env, q);
    const r = order ? await createPayLink(env, q.account_id, order, callOrigin(env), { paid: `${link}?paid=1`, cancelled: link }) : null;
    if (!r?.ok) { console.log(`[quote] pay link ${q.id}: ${r?.error}`); return fail('The payment page could not be opened. Please try again, or ask the business how to pay.'); }
    return json({ success: true, url: r.url });
  }
  return fail('Unknown action.', 400);
}

