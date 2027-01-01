/**
 * How far each prospect of a business workspace has come, for its Overview:
 * the emails they were sent, what they wrote back, the calls, the appointment,
 * the quotation and the payment — and which workflow they stand under.
 *
 * ── Where every number comes from ──
 *
 * Nothing here keeps a score of its own. Found is `crm_project_prospects`;
 * emails are the delivery log and, past its 30 days, `crm_email_totals`;
 * replies are the hosted mailbox and the reply assistant's queue; the rest is
 * the customer journey (lib/callJourney.ts). A step nobody recorded is not
 * ticked, so the screen can never be ahead of what happened.
 *
 * ── How a journey finds its prospect ──
 *
 * By `prospect_id` when it was started from one, otherwise by email or phone
 * as it is read. Not written back: the same business can be a prospect of two
 * business workspaces, and both found it. Rehearsals (`demo`) are left out,
 * or a morning of practice would read as sales.
 *
 * ── One person, one place ──
 *
 * A prospect stands under the workflow that wrote to them last, else the one
 * they are waiting in, else the one that found them. Listing them under each
 * would count one person twice on one page.
 *
 * People a workflow was given rather than found (past customers from a list, a
 * form) are shown beside the prospects, with the id `run:<contact id>`: the
 * question the page answers is what each workflow did, whoever it did it with.
 */
import { nowIso, type Env } from './db';
import { STEPS, PURPOSES, isPurpose, type Step } from './callJourney';

/* ── The rules, without a database (worker/test/prospectProgress.test.mts) ── */

export type State = 'live' | 'booked' | 'paid' | 'accepted' | 'quoted' | 'needs' | 'replied' | 'called' | 'written' | 'found' | 'no_email';
export interface Facts {
  live: boolean; appointmentAt: string; paid: boolean; accepted: boolean; quoted: boolean;
  waitingReply: boolean; replies: number; calls: number; emails: number; email: string;
}
/** The one word a prospect is labelled with: what matters most about them now. */
export function stateOf(f: Facts, now: number): State {
  if (f.live) return 'live';
  if (f.appointmentAt && Date.parse(f.appointmentAt) > now - 60 * 60_000) return 'booked';
  if (f.waitingReply) return 'needs';
  if (f.paid) return 'paid';
  if (f.accepted) return 'accepted';
  if (f.quoted) return 'quoted';
  if (f.replies) return 'replied';
  if (f.calls) return 'called';
  if (f.emails) return 'written';
  return f.email ? 'found' : 'no_email';
}

const RANK: State[] = ['live', 'needs', 'paid', 'accepted', 'quoted', 'replied', 'called', 'written', 'found', 'no_email'];
/** Appointments first, soonest at the top; then by how much is going on, newest first. */
export function inOrder<T extends { appointmentAt: string; booked: boolean; state: State; lastAt: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.booked !== b.booked) return a.booked ? -1 : 1;
    if (a.booked) return a.appointmentAt.localeCompare(b.appointmentAt);
    return RANK.indexOf(a.state) - RANK.indexOf(b.state) || b.lastAt.localeCompare(a.lastAt);
  });
}

const digits = (v: string) => v.replace(/\D/g, '');
/**
 * Whether two written phone numbers are the same phone. A directory writes
 * "(214) 555-0100" and a journey "+12145550100", so ten matching digits at the
 * end are enough — unless both name their country, when every digit must agree.
 */
export function samePhone(a: string, b: string): boolean {
  const x = digits(a), y = digits(b);
  if (x.length < 10 || y.length < 10) return false;
  if (a.trim().startsWith('+') && b.trim().startsWith('+')) return x === y;
  return x.slice(-10) === y.slice(-10);
}

/* ── Reading ───────────────────────────────────────────────────────────── */

interface PRow { id: string; finder_id: string; name: string; email: string; phone: string; website: string; person_name: string; person_role: string; status: string; reject_reason: string; contact_id: string; found_at: string; added_at: string }
interface JRow { id: string; prospect_id: string; name: string; email: string; phone: string; booking_id: string; booking_at: string; steps: string; stopped_at: string; status: string; updated_at: string }
interface Sent { recipient: string; source_id: string; n: number; first_at: string; last_at: string }

/** The most prospects one answer looks at. More than this and the Prospects tab, which pages, is the place. */
export const LOOK_AT = 600;
const NO_EMAIL = "(status = 'no_email' OR (status = 'rejected' AND reject_reason IN ('no_email', 'no_website', 'site_down', 'invalid_domain')))";
const KNOWN = "(status = 'known' OR (status = 'rejected' AND reject_reason = 'duplicate'))";
const KEPT = "status IN ('added', 'ready', 'candidate')";
const rowsOf = async <T>(q: D1PreparedStatement): Promise<T[]> => (await q.all<T>()).results ?? [];
const later = (a: string, b: string) => (a > b ? a : b);

interface RunRow { contact_id: string; wf: string; name: string; email: string; phone: string; status: string; due_at: string; created_at: string }
const RUN_COLS = 'contact_id, automation_id AS wf, contact_name AS name, contact_email AS email, contact_phone AS phone, status, due_at, created_at';
/** Somebody a workflow was given, in the shape of a prospect. */
const personOf = (r: RunRow): PRow => ({
  id: `run:${r.contact_id}`, finder_id: '', name: r.name || r.email || r.phone, email: r.email, phone: r.phone, website: '', person_name: '', person_role: '',
  status: 'added', reject_reason: '', contact_id: r.contact_id, found_at: r.created_at, added_at: r.created_at,
});

/** Calls going on in this account now. A row older than a long meeting was never reported as ended. */
const LIVE_SQL = `SELECT v.id, v.journey_id, v.purpose, v.status, v.created_at, v.joined_at FROM crm_voice_sessions v
  JOIN crm_journeys j ON j.id = v.journey_id AND j.account_id = v.account_id
  WHERE v.account_id = ? AND v.created_at > ? AND v.status NOT IN ('ended', 'queued') AND j.demo = 0 ORDER BY v.created_at LIMIT 20`;
interface LRow { id: string; journey_id: string; purpose: string; status: string; created_at: string; joined_at: string }
export async function liveCalls(env: Env, accountId: string) {
  const rows = await rowsOf<LRow>(env.DB.prepare(LIVE_SQL).bind(accountId, new Date(Date.now() - 80 * 60_000).toISOString()));
  return rows.map(r => ({
    id: r.id, journeyId: r.journey_id, startedAt: r.created_at, ringing: r.status === 'ringing',
    withOwner: isPurpose(r.purpose) && PURPOSES[r.purpose].to === 'owner', joined: !!r.joined_at,
    label: isPurpose(r.purpose) ? PURPOSES[r.purpose].label : 'A call',
  }));
}

function matchJourneys(prospects: PRow[], journeys: JRow[]): Map<string, JRow> {
  const byId = new Map(prospects.map(p => [p.id, p]));
  const byEmail = new Map(prospects.filter(p => p.email).map(p => [p.email.toLowerCase(), p]));
  const withPhone = prospects.filter(p => digits(p.phone).length >= 10);
  const out = new Map<string, JRow>();
  /* Newest first, and the first to claim a prospect keeps it: the current journey, not last year's. */
  for (const j of journeys) {
    const p = j.prospect_id ? byId.get(j.prospect_id)
      : (j.email && byEmail.get(j.email.toLowerCase())) || withPhone.find(x => samePhone(x.phone, j.phone));
    if (p && !out.has(p.id)) out.set(p.id, j);
  }
  return out;
}

const J_COLS = 'id, prospect_id, name, email, phone, booking_id, booking_at, steps, stopped_at, status, updated_at';
const P_COLS = 'id, finder_id, name, email, phone, website, person_name, person_role, status, reject_reason, contact_id, found_at, added_at';

export async function projectProgress(env: Env, accountId: string, projectId: string) {
  const DB = env.DB, now = Date.now();
  const [counts, foundRows, flows, finders, journeys, calling] = await Promise.all([
    rowsOf<{ finder_id: string; kept: number; no_email: number; looked: number }>(DB.prepare(
      `SELECT finder_id, SUM(CASE WHEN ${KEPT} THEN 1 ELSE 0 END) AS kept, SUM(CASE WHEN ${NO_EMAIL} THEN 1 ELSE 0 END) AS no_email, COUNT(*) AS looked
         FROM crm_project_prospects WHERE account_id = ? AND project_id = ? GROUP BY finder_id`).bind(accountId, projectId)),
    /* Those with somebody to write to first: a workspace with a thousand dead ends must not push its customers out. */
    rowsOf<PRow>(DB.prepare(
      `SELECT ${P_COLS} FROM crm_project_prospects WHERE account_id = ? AND project_id = ? AND (${KEPT} OR ${NO_EMAIL} OR ${KNOWN})
        ORDER BY CASE WHEN status = 'added' THEN 0 WHEN ${KNOWN} THEN 1 WHEN status IN ('ready', 'candidate') THEN 2 ELSE 3 END, found_at DESC LIMIT ${LOOK_AT}`).bind(accountId, projectId)),
    rowsOf<{ id: string; name: string }>(DB.prepare('SELECT id, name FROM crm_project_workflows WHERE account_id = ? AND project_id = ? ORDER BY position, created_at').bind(accountId, projectId)),
    rowsOf<{ id: string; workflow_id: string }>(DB.prepare('SELECT id, workflow_id FROM crm_prospect_finders WHERE account_id = ? AND project_id = ?').bind(accountId, projectId)),
    rowsOf<JRow>(DB.prepare(`SELECT ${J_COLS} FROM crm_journeys WHERE account_id = ? AND demo = 0 ORDER BY updated_at DESC LIMIT 500`).bind(accountId)),
    liveCalls(env, accountId),
  ]);
  const flowIds = JSON.stringify(flows.map(f => f.id));
  const runs = await rowsOf<RunRow>(DB.prepare(
    `SELECT ${RUN_COLS} FROM crm_automation_runs WHERE account_id = ? AND automation_id IN (SELECT value FROM json_each(?)) AND workflow_source = 'project'
      ORDER BY (status = 'active') DESC, created_at DESC LIMIT 1500`).bind(accountId, flowIds));
  const runOf = new Map<string, RunRow>();
  for (const r of runs) if (!runOf.has(r.contact_id)) runOf.set(r.contact_id, r);
  const knownIds = new Set(foundRows.map(p => p.contact_id).filter(Boolean)), knownMail = new Set(foundRows.map(p => p.email.toLowerCase()).filter(Boolean));
  const given: PRow[] = [];
  for (const r of runOf.values()) {
    const mail = r.email.toLowerCase();
    if (given.length >= LOOK_AT || knownIds.has(r.contact_id) || (mail && knownMail.has(mail)) || !(r.name || mail || r.phone)) continue;
    if (mail) knownMail.add(mail);
    given.push(personOf(r));
  }
  const prospects = [...foundRows, ...given];
  const emails = JSON.stringify([...new Set(prospects.map(p => p.email.toLowerCase()).filter(Boolean))]);
  const journeyOf = matchJourneys(prospects, journeys);
  const jids = JSON.stringify([...journeyOf.values()].map(j => j.id));
  const SENT = "account_id = ? AND recipient IN (SELECT value FROM json_each(?)) AND channel = 'email' AND status IN ('sent', 'delivered')";

  const [log, old, hosted, drafts, calls, quotes, bookings, answered] = await Promise.all([
    rowsOf<Sent>(DB.prepare(`SELECT recipient, source_id, COUNT(*) AS n, MIN(created_at) AS first_at, MAX(created_at) AS last_at FROM crm_delivery_log WHERE ${SENT} GROUP BY recipient, source_id`).bind(accountId, emails)),
    rowsOf<Sent>(DB.prepare('SELECT recipient, source_id, sent AS n, first_at, last_at FROM crm_email_totals WHERE account_id = ? AND recipient IN (SELECT value FROM json_each(?))').bind(accountId, emails)),
    rowsOf<{ a: string; n: number; last_at: string }>(DB.prepare(
      `SELECT lower(from_addr) AS a, COUNT(*) AS n, MAX(received_at) AS last_at FROM crm_hosted_messages
        WHERE account_id = ? AND lower(from_addr) IN (SELECT value FROM json_each(?)) GROUP BY lower(from_addr)`).bind(accountId, emails)),
    rowsOf<{ a: string; n: number; waiting: number; last_at: string }>(DB.prepare(
      `SELECT lower(to_email) AS a, COUNT(*) AS n, SUM(CASE WHEN status = 'waiting' THEN 1 ELSE 0 END) AS waiting, MAX(created_at) AS last_at FROM crm_reply_drafts
        WHERE account_id = ? AND lower(to_email) IN (SELECT value FROM json_each(?)) GROUP BY lower(to_email)`).bind(accountId, emails)),
    rowsOf<{ journey_id: string; n: number; last_at: string }>(DB.prepare(
      `SELECT journey_id, COUNT(*) AS n, MAX(created_at) AS last_at FROM crm_voice_sessions
        WHERE account_id = ? AND journey_id IN (SELECT value FROM json_each(?)) AND purpose NOT LIKE 'owner_%' AND outcome != 'not placed' GROUP BY journey_id`).bind(accountId, jids)),
    rowsOf<{ journey_id: string; status: string; currency: string; total_cents: number; advance_cents: number; accepted_at: string; advance_paid_at: string }>(DB.prepare(
      `SELECT journey_id, status, currency, total_cents, advance_cents, accepted_at, advance_paid_at FROM crm_service_quotes
        WHERE account_id = ? AND journey_id IN (SELECT value FROM json_each(?)) AND sent_at != '' ORDER BY created_at DESC`).bind(accountId, jids)),
    rowsOf<{ id: string; status: string; email: string | null; starts: string | null; created_at: string }>(DB.prepare(
      `SELECT id, status, lower(json_extract(data, '$.guestEmail')) AS email, json_extract(data, '$.startsAt') AS starts, created_at FROM crm_bookings
        WHERE account_id = ? AND json_valid(data) ORDER BY slot_date DESC LIMIT 1000`).bind(accountId)),
    /* Answers to the client finder's emails arrive at the sending network, not in a mailbox of this account (lib/clientSending.ts). */
    rowsOf<{ id: string; n: number; last_at: string }>(DB.prepare("SELECT prospect_id AS id, COUNT(*) AS n, MAX(at) AS last_at FROM crm_client_replies WHERE account_id = ? AND project_id = ? AND kind <> 'auto' GROUP BY prospect_id").bind(accountId, projectId)),
  ]);

  const sent = new Map<string, Sent[]>();
  for (const r of [...log, ...old]) sent.set(r.recipient, [...(sent.get(r.recipient) ?? []), r]);
  const hostedOf = new Map(hosted.map(r => [r.a, r])), draftOf = new Map(drafts.map(r => [r.a, r]));
  const foundReplies = new Map(answered.map(r => [r.id, r]));
  const callsOf = new Map(calls.map(r => [r.journey_id, r]));
  const bookingById = new Map(bookings.map(b => [b.id, b]));
  const finderFlow = new Map(finders.map(f => [f.id, f.workflow_id]));
  const flowSet = new Set(flows.map(f => f.id));
  /* A call with another workspace's customer is not this one's news. */
  const ours = new Set([...journeyOf.values()].map(j => j.id));
  const live = calling.filter(l => ours.has(l.journeyId));
  const liveJourneys = new Set(live.map(l => l.journeyId));
  const money: Record<string, { quoted: number; paid: number }> = {};

  const all = prospects.map(p => {
    const email = p.email.toLowerCase(), j = journeyOf.get(p.id);
    const mails = email ? sent.get(email) ?? [] : [];
    const n = mails.reduce((a, m) => a + Number(m.n), 0);
    const h = hostedOf.get(email), dr = draftOf.get(email);
    /* The assistant reads the hosted mailbox too, so one message can be in both: the larger, not the sum. */
    const fr = foundReplies.get(p.id);
    const replies = Math.max(Number(h?.n ?? 0), Number(dr?.n ?? 0)) + Number(fr?.n ?? 0);
    const c = j && callsOf.get(j.id);
    /* Every version of a quotation is a row; the newest that was sent is the offer. */
    const q = j && quotes.find(x => x.journey_id === j.id);
    const paidQ = j && quotes.find(x => x.journey_id === j.id && x.advance_paid_at);
    const own = bookings.filter(b => b.status !== 'cancelled' && b.starts && email && b.email === email).map(b => b.starts!);
    if (j?.booking_at && bookingById.get(j.booking_id)?.status !== 'cancelled') own.push(j.booking_at);
    const ahead = own.filter(t => Date.parse(t) > now - 60 * 60_000).sort()[0] ?? '';
    if (q) {
      const m = money[q.currency] ??= { quoted: 0, paid: 0 };
      m.quoted += Number(q.total_cents);
      if (paidQ) m.paid += Number(paidQ.advance_cents);
    }

    let marks: Partial<Record<Step, string>> = {};
    try { marks = JSON.parse(j?.steps || '{}') as typeof marks; } catch { /* none */ }
    const steps: Partial<Record<Step, string>> = { ...marks, found: p.found_at };
    if (n && !steps.written) steps.written = mails.map(m => m.first_at).filter(Boolean).sort()[0] || nowIso();
    if (c && !steps.called) steps.called = c.last_at;
    if (own.length && !steps.booked) steps.booked = own[0];

    const run = p.contact_id ? runOf.get(p.contact_id) : undefined;
    const wrote = mails.filter(m => flowSet.has(m.source_id)).sort((a, b) => b.last_at.localeCompare(a.last_at))[0];
    const foundBy = finderFlow.get(p.finder_id) ?? '';
    const workflowId = wrote?.source_id || run?.wf || (flowSet.has(foundBy) ? foundBy : '');
    const facts: Facts = {
      live: !!j && liveJourneys.has(j.id), appointmentAt: ahead, paid: !!paidQ, accepted: !!q?.accepted_at, quoted: !!q,
      /* Not "unread": nothing ever marks a hosted message as read, so that would never clear. */
      waitingReply: Number(dr?.waiting ?? 0) > 0, replies, calls: Number(c?.n ?? 0), emails: n, email,
    };
    const lastAt = [p.added_at || p.found_at, c?.last_at ?? '', h?.last_at ?? '', dr?.last_at ?? '', fr?.last_at ?? '', ...mails.map(m => m.last_at)].reduce(later, '');
    return {
      id: p.id, name: p.person_name || p.name, business: p.person_name ? p.name : p.person_role || p.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, ''),
      email: p.email, journeyId: j?.id ?? '', workflowId, foundBy, emails: n, replies, calls: facts.calls, steps,
      appointmentAt: ahead, booked: !!ahead, state: stateOf(facts, now), needsYou: facts.waitingReply,
      quote: q ? { currency: q.currency, totalCents: Number(q.total_cents), advanceCents: Number(q.advance_cents) } : null,
      nextStepAt: run?.status === 'active' ? run.due_at : '', lastAt, known: p.status === 'known' || p.reject_reason === 'duplicate',
    };
  })
    /* Somebody who was in Contacts already is a prospect of this workspace only once it has done something with them. */
    .filter(r => !r.known || r.emails || r.replies || r.journeyId || r.booked);

  const rows = inOrder(all);
  const knownIn = all.filter(r => r.known).length;
  const found = counts.reduce((a, c) => a + Number(c.kept) + Number(c.no_email), 0) + knownIn + given.length;
  const reached = Object.fromEntries(STEPS.map(k => [k, k === 'found' ? found : rows.filter(r => r.steps[k]).length]));
  const sum = (k: 'emails' | 'replies' | 'calls') => rows.reduce((a, r) => a + r[k], 0);

  return {
    now: nowIso(), live,
    totals: { emails: sum('emails'), replies: sum('replies'), calls: sum('calls'), appointments: rows.filter(r => r.booked).length, money, reached },
    /* What a finder looked at, beside the people under it: most businesses it reads have nobody to write to. */
    looked: Object.fromEntries(flows.map(f => {
      const mine = counts.filter(c => finderFlow.get(c.finder_id) === f.id);
      return [f.id, { looked: mine.reduce((a, c) => a + Number(c.looked), 0), kept: mine.reduce((a, c) => a + Number(c.kept), 0) }];
    })),
    prospects: rows, more: Math.max(0, found - rows.length),
  };
}

/** Everything about one prospect: what was sent, what came back, each call, and what is next. */
export async function prospectDetail(env: Env, accountId: string, projectId: string, id: string) {
  const DB = env.DB;
  const run = id.startsWith('run:') ? await DB.prepare(
    `SELECT ${RUN_COLS} FROM crm_automation_runs WHERE account_id = ? AND contact_id = ? AND workflow_source = 'project'
      AND automation_id IN (SELECT id FROM crm_project_workflows WHERE account_id = ? AND project_id = ?) ORDER BY created_at DESC LIMIT 1`)
    .bind(accountId, id.slice(4), accountId, projectId).first<RunRow>() : null;
  const p = run ? personOf(run)
    : await DB.prepare(`SELECT ${P_COLS} FROM crm_project_prospects WHERE id = ? AND account_id = ? AND project_id = ?`).bind(id, accountId, projectId).first<PRow>();
  if (!p) return null;
  const email = p.email.toLowerCase();
  const js = await rowsOf<JRow>(DB.prepare(`SELECT ${J_COLS} FROM crm_journeys WHERE account_id = ? AND demo = 0 ORDER BY updated_at DESC LIMIT 500`).bind(accountId));
  const j = matchJourneys([p], js).get(p.id);
  const none = Promise.resolve([] as never[]);
  const [mails, inbox, drafts, calls, quotes, meeting, job, consent] = await Promise.all([
    email ? rowsOf<{ subject: string; status: string; at: string; via: string }>(DB.prepare(
      "SELECT subject, status, created_at AS at, source_name AS via FROM crm_delivery_log WHERE account_id = ? AND recipient = ? AND channel = 'email' AND status != 'suppressed' ORDER BY created_at DESC LIMIT 20").bind(accountId, email)) : none,
    email ? rowsOf<{ subject: string; words: string; at: string }>(DB.prepare(
      'SELECT subject, snippet AS words, received_at AS at FROM crm_hosted_messages WHERE account_id = ? AND lower(from_addr) = ? ORDER BY received_at DESC LIMIT 20').bind(accountId, email)) : none,
    email ? rowsOf<{ subject: string; words: string; at: string; status: string }>(DB.prepare(
      'SELECT in_subject AS subject, substr(in_body, 1, 240) AS words, created_at AS at, status FROM crm_reply_drafts WHERE account_id = ? AND lower(to_email) = ? ORDER BY created_at DESC LIMIT 20').bind(accountId, email)) : none,
    j ? rowsOf<{ purpose: string; status: string; outcome: string; seconds: number; at: string }>(DB.prepare(
      "SELECT purpose, status, outcome, duration_s AS seconds, created_at AS at FROM crm_voice_sessions WHERE account_id = ? AND journey_id = ? AND purpose NOT LIKE 'owner_%' ORDER BY created_at DESC LIMIT 20").bind(accountId, j.id)) : none,
    j ? rowsOf<{ number: string; status: string; currency: string; total_cents: number; advance_cents: number; sent_at: string; accepted_at: string; advance_paid_at: string; start_date: string }>(DB.prepare(
      "SELECT number, status, currency, total_cents, advance_cents, sent_at, accepted_at, advance_paid_at, start_date FROM crm_service_quotes WHERE account_id = ? AND journey_id = ? AND sent_at != '' ORDER BY created_at DESC LIMIT 5").bind(accountId, j.id)) : none,
    j ? DB.prepare("SELECT customer_joined_at AS at, ended_at AS endedAt, notes FROM crm_meetings WHERE account_id = ? AND journey_id = ? AND customer_joined_at != '' ORDER BY created_at DESC LIMIT 1").bind(accountId, j.id).first<{ at: string; endedAt: string; notes: string }>() : null,
    j ? DB.prepare("SELECT purpose, due_at FROM crm_call_jobs WHERE account_id = ? AND journey_id = ? AND status = 'waiting' ORDER BY due_at LIMIT 1").bind(accountId, j.id).first<{ purpose: string; due_at: string }>() : null,
    j ? DB.prepare("SELECT 1 AS n FROM crm_call_consents WHERE account_id = ? AND phone = ? AND revoked_at = '' LIMIT 1").bind(accountId, j.phone).first() : null,
  ]);
  let work = '';
  try { work = String((JSON.parse(meeting?.notes || '{}') as { work?: string }).work ?? '').slice(0, 300); } catch { /* none */ }
  /* The mailbox holds every message; the assistant's queue only those it answered. Never both, or one reply shows twice. */
  const replies = inbox.length ? inbox : drafts.map(({ subject, words, at }) => ({ subject, words, at }));
  return {
    id: p.id, name: p.name, person: p.person_name, email: p.email, phone: p.phone, website: p.website, contactId: p.contact_id,
    journeyId: j?.id ?? '', stoppedAt: j?.stopped_at ?? '', mayCall: !!consent,
    mails, replies, waitingReply: drafts.some(x => x.status === 'waiting'),
    calls: calls.map(c => ({ label: isPurpose(c.purpose) ? PURPOSES[c.purpose].label : 'A call', status: c.status, outcome: c.outcome, seconds: Number(c.seconds) || 0, at: c.at })),
    meeting: meeting ? { at: meeting.at, endedAt: meeting.endedAt, work } : null,
    quotes: quotes.map(q => ({ number: q.number, status: q.status, currency: q.currency, totalCents: q.total_cents, advanceCents: q.advance_cents, sentAt: q.sent_at, acceptedAt: q.accepted_at, paidAt: q.advance_paid_at, startDate: q.start_date })),
    nextCall: job && isPurpose(job.purpose) ? { label: PURPOSES[job.purpose].label, at: job.due_at } : null,
  };
}
