/**
 * Sending on a schedule, with nobody logged in.
 *
 * Until now the app's "due work" ran on a heartbeat inside the browser. That
 * worked while somebody had a tab open and did nothing at all otherwise — a
 * campaign scheduled for 9am Tuesday went out only if that customer happened
 * to be looking at the app at 9am Tuesday. For a product whose whole point is
 * scheduled follow-up, that is the feature not existing.
 *
 * Two things had to be true before this could move to the server, and now both
 * are: the workspace's mail credentials live in D1 rather than a browser, and
 * the app syncs its sequences, enrolments and contacts up through data.php.
 * So this reads what is due, sends it with that workspace's own mail server,
 * and writes the enrolments back.
 *
 * It is deliberately conservative. A cron that double-sends is worse than one
 * that misses a tick — the recipient sees the mistake either way, but only
 * one of them is embarrassing twice.
 */
import { businessFor, personalise, textToHtml, type Business, type Person } from './lib/mergeFields';
import { hasResearch } from './lib/emailStyle';
import { researchFor } from './lib/prospectResearch';
import { signTrackedLinks } from './lib/trackSign';
import type { Env } from './lib/db';
import { dataGet, dataPut, dataUpdate } from './lib/db';
import { logDelivery } from './lib/deliveryLog';
import { loadMailbox } from './routes/mailbox';
import { loadSmsConfig, sendSms } from './lib/sms';
import { optInLink, prospectSmsBlock } from './lib/smsConsent';
import { canSend, cannotSendReason, CAN_SEND_SQL, deliver, fromAddressOf } from './lib/deliver';
import { suppressedSet, unsubscribeUrl, withUnsubscribe } from './lib/suppression';
import { emailFare, writtenByAi, type EmailFare } from './lib/allowanceStore';

/* Keys the browser syncs up. Same names it uses locally. */
const ENROLL_KEY = 'crm_sequence_enrollments';
const SEQ_KEY = 'crm_sequences';
const CONTACTS_KEY = 'crm_contacts';
const EMAILS_KEY = 'crm_contact_emails';

interface Enrollment {
  id: string;
  contactId: string;
  sequenceId: string;
  sequenceName: string;
  status: 'active' | 'paused' | 'completed' | 'cancelled';
  currentStep: number;
  totalSteps: number;
  enrolledAt: string;
  nextSendAt?: string;
  history: { step: number; at: string; action: string }[];
}

/**
 * A step in a sequence.
 *
 * `channel` is optional and absent means email. Every sequence written before
 * SMS existed has no such field, and defaulting to email is what keeps those
 * running unchanged — a required field here would have stopped every existing
 * campaign at its next step.
 */
interface Step {
  id: string; day: number; waitUnit: 'hours' | 'days';
  subject: string; body: string;
  channel?: 'email' | 'sms';
  /** The Sequences builder's step kind ('auto_email', 'phone_call', 'li_connect'…). */
  type?: string;
}

/**
 * A step that is a job for a person, not a message.
 *
 * The Sequences builder offers phone calls and LinkedIn steps, and their body
 * is a note to the salesperson — "Call to introduce yourself and reference the
 * email sent on Day 0." Nothing here can ring anybody or touch LinkedIn, and
 * the step has no `channel`, so it used to fall through to email: the call
 * script went to the prospect with an empty subject line. It is stepped over
 * instead, and said to be the customer's to do.
 */
export function isPersonStep(step: { type?: string } | undefined): boolean {
  const t = String(step?.type ?? '');
  return t === 'phone_call' || t.startsWith('li_');
}
interface Sequence { id: string; name: string; status: string; steps: Step[]; source?: { origin?: string } }
interface Contact { id: string; name?: string; firstName?: string; lastName?: string; email?: string; phone?: string; company?: string; jobTitle?: string; status?: string }

/** The per-run ceiling. A workspace with a huge backlog is spread over ticks
 *  rather than being allowed to exhaust the Worker's time budget in one go. */
const MAX_SENDS_PER_ACCOUNT = 25;

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

/* Merge fields live in lib/mergeFields.ts, shared with the automation engine. */

const note = (report: TickReport, accountId: string, text: string, kind: 'info' | 'problem' = 'problem') => {
  /* Bounded: a workspace with a thousand bad addresses must not write a
     megabyte of JSON into every tick row. */
  if (report.notes.length < 200) report.notes.push({ accountId, text: text.slice(0, 300), kind });
};

function nextSendFor(amount: number, unit: 'hours' | 'days'): string {
  const ms = unit === 'hours' ? amount * 3_600_000 : amount * 86_400_000;
  return new Date(Date.now() + ms).toISOString();
}

/**
 * Notes carry the workspace they belong to.
 *
 * The tick is shared by every customer on the install, and its account of
 * itself is now read back by them — so "no mail server is set up" has to be
 * attributable to one workspace rather than shown to all of them.
 */
export interface TickNote {
  accountId: string;
  text: string;
  /* 'info' is something that went right and is worth seeing; 'problem' is
     something a person has to act on. Told apart because a health screen that
     files "1 contact enrolled" under things that went wrong teaches people to
     stop reading it. */
  kind: 'info' | 'problem';
}
export interface TickReport { accounts: number; sent: number; failed: number; started: number; notes: TickNote[] }

/**
 * One account's due work.
 *
 * Everything is read once, mutated in memory, and written back once — a
 * partial write halfway through a batch would leave enrolments pointing at
 * steps that had already gone out.
 */
async function runAccount(env: Env, accountId: string, report: TickReport): Promise<void> {
  const enrolments = parseJson<Enrollment[]>(await dataGet(env.DB, accountId, ENROLL_KEY), []);
  if (!enrolments.length) return;

  const due = enrolments.filter(e =>
    e.status === 'active' && e.nextSendAt && new Date(e.nextSendAt).getTime() <= Date.now());
  if (!due.length) return;

  const sequences = parseJson<Sequence[]>(await dataGet(env.DB, accountId, SEQ_KEY), []);
  const contacts = parseJson<Contact[]>(await dataGet(env.DB, accountId, CONTACTS_KEY), []);

  const mailbox = await loadMailbox(env, accountId);
  const sms = await loadSmsConfig(env, accountId);

  /*
   * Neither channel is a precondition for the run any more.
   *
   * This used to return early when there was no mail server, which was right
   * when every step was an email and wrong the moment one could be an SMS: a
   * workspace that had only ever set up Twilio would have its texts silently
   * skipped because its SMTP was blank. Each step now checks what *it* needs,
   * and says so per step.
   */
  const canEmail = canSend(mailbox);
  const canSms = !!sms?.accountSid && !!sms.fromNumber;

  if (!canEmail && !canSms) {
    /* Said out loud rather than silently skipped, because "my scheduled
       campaign never went" with no explanation is the worst possible version
       of this. */
    note(report, accountId, `${due.length} message(s) due, but this workspace has no mail server and no SMS sender set up.`);
    return;
  }
  if (mailbox && !canEmail) note(report, accountId, cannotSendReason(mailbox));

  let touched = false;
  let sentHere = 0;

  let biz: Business | null = null;
  /* Read once per run, on the first email step: who has said stop. */
  let optedOut: Set<string> | null = null;
  /* Pay as you go: undefined until asked, null when this plan does not charge for sending. */
  let fare: EmailFare | null | undefined;
  let waiting = 0;
  let waitingWhy = '';
  for (const enr of due) {
    if (sentHere >= MAX_SENDS_PER_ACCOUNT) {
      note(report, accountId, 'Reached this run\'s limit; the rest go on the next tick.');
      break;
    }

    const seq = sequences.find(s => s.id === enr.sequenceId);
    const contact = contacts.find(c => c.id === enr.contactId);
    const step = seq?.steps[enr.currentStep];
    if (!seq || !contact || !step) continue;
    if (seq.status === 'paused') continue;

    if (isPersonStep(step)) {
      /* Advanced, not held: holding it would stop every email after it, and
         the call is the customer's to make whenever they choose. */
      enr.history.push({ step: enr.currentStep, at: new Date().toISOString(), action: 'yours' });
      enr.currentStep += 1;
      if (enr.currentStep >= enr.totalSteps) { enr.status = 'completed'; enr.nextSendAt = undefined; }
      else {
        const next = seq.steps[enr.currentStep];
        enr.nextSendAt = nextSendFor(next?.day ?? 1, next?.waitUnit ?? 'days');
      }
      touched = true;
      note(report, accountId, `"${seq.name}": a ${step.type === 'phone_call' ? 'phone call' : 'LinkedIn'} step for ${contact.name ?? contact.id} is yours to do — nothing was sent.`, 'info');
      continue;
    }

    const isSms = step.channel === 'sms';
    /* The address this step needs, not the one the contact happens to have.
       A text step on a contact with no phone number is a step that can never
       run, and it is worth saying which. */
    const target = isSms ? (contact.phone ?? '').trim() : (contact.email ?? '').trim();
    if (!target) {
      note(report, accountId, `${contact.name ?? contact.id} has no ${isSms ? 'phone number' : 'email address'}, so a ${isSms ? 'text' : 'email'} step could not be sent.`);
      continue;
    }
    if (isSms && !canSms) {
      note(report, accountId, 'A text step is due, but no SMS sender is set up. Add one in Settings → Email & SMS.');
      continue;
    }
    if (!isSms && !canEmail) continue;
    /* A sequence someone paused mid-flight must not keep sending. */
    if (seq.status === 'paused') continue;

    /*
     * On pay as you go an email the AI wrote is paid for here: before the AI
     * researches a line for it and before it is sent, keyed by this person and
     * this step so an interrupted run cannot charge twice. With no credit, or
     * with today's budget used, the step is held where it is, not passed over:
     * the person gets it when there is credit.
     */
    let paidRef = '';
    if (!isSms && writtenByAi({ origin: seq.source?.origin, researched: hasResearch(step.body ?? '') })) {
      if (fare === undefined) fare = await emailFare(env, accountId);
      if (fare) {
        optedOut ??= await suppressedSet(env, accountId);
        if (!optedOut.has(target.toLowerCase())) {
          const ref = `seq:${enr.id}:${enr.currentStep}`;
          const why = await fare.pay(ref);
          if (why) { waiting += 1; waitingWhy = why; continue; }
          paidRef = ref;
        }
      }
    }

    if (!biz) biz = await businessFor(env, accountId, null, mailbox?.from.name ?? '');
    /* Their own opt-in link, only when the step asks for it. */
    let person: Person = (step.body ?? '').includes('smsOptInLink') ? { ...contact, smsOptInLink: await optInLink(env, accountId, contact.id) } : contact;
    /* Every marketing email carries its signed opt-out: a footer link (or
       where `{{unsubscribe}}` was written) and the List-Unsubscribe header. */
    const unsub = isSms ? '' : await unsubscribeUrl(env, accountId, target, seq.id);
    if (unsub) person = { ...person, unsubscribeUrl: unsub };
    /* The researched opening, only for an email step that has a place for it. */
    if (!isSms && hasResearch(step.body ?? '')) {
      const r = await researchFor(env, accountId, { ...(contact as unknown as Record<string, unknown>), email: target }, { myCompany: biz.myCompany, offer: biz.offer ?? '', paid: !!paidRef });
      person = { ...person, personalOpener: r.opener, theirChallenge: r.challenge };
    }
    const html = textToHtml(personalise(step.body ?? '', person, biz));
    const subject = personalise(step.subject ?? '', contact, biz);

    /*
     * One result shape for both channels, so everything below — advancing the
     * step, the history entry, the counters, the note — stays channel-blind.
     * The alternative was two nearly-identical loops, and they would have
     * drifted the first time one of them was fixed.
     */
    let out: { ok: boolean; error: string; id?: string };
    /* Tracked separately from `ok`, because an opt-out is the person's own
       decision rather than a delivery fault — counting it as a failure is how
       a healthy list looks broken. */
    let suppressed = false;

    if (isSms) {
      /* SMS is plain text. Sending the HTML body of an email step would post
         markup to somebody's phone. */
      const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
      /* A found business that has not said yes to texts is never texted —
         treated like an opt-out: the step is passed over, not retried. */
      const block = await prospectSmsBlock(env, accountId, contact, target);
      const r: { ok: boolean; error: string; suppressed?: boolean; id?: string } = block ? { ok: false, error: block, suppressed: true } : await sendSms(env, sms!, target, text, accountId);
      out = { ok: r.ok, error: r.error, id: r.id };
      /* An opt-out is not a failure to retry or a fault to fix — it is the
         person's decision, and it is worth naming as that in the log. */
      if (r.suppressed) {
        suppressed = true;
        note(report, accountId, block || `${target} has opted out, so the text was not sent.`);
      }
    } else {
      /* Somebody who unsubscribed, or is on the do-not-email list, is never
         sent the next step — passed over and logged, not retried. */
      if (!optedOut) optedOut = await suppressedSet(env, accountId);
      if (optedOut.has(target.toLowerCase())) {
        suppressed = true;
        out = { ok: false, error: `${target} has unsubscribed, so the email was not sent.` };
        note(report, accountId, out.error);
      } else {
        const r = await deliver(mailbox!, {
          fromName: mailbox!.from.name || 'CRM',
          fromEmail: fromAddressOf(mailbox!),
          to: target,
          subject,
          html: withUnsubscribe(await signTrackedLinks(env, html, accountId), unsub),
          replyTo: mailbox!.from.replyTo || undefined,
          unsubscribeUrl: unsub || undefined,
        });
        out = { ok: r.ok, error: r.error };
      }
    }

    if (paidRef && !out.ok) await fare?.back(paidRef, `Not sent: ${out.error}`);

    const stepNo = enr.currentStep;
    /* Advance whether or not the send succeeded.
       Leaving currentStep where it was means the next tick — a minute later —
       tries the same message again, and again, writing a failed row each time.
       A permanent failure would become a loop. The failure is recorded on the
       enrolment instead so it can be seen. */
    enr.history.push({
      step: enr.currentStep,
      at: new Date().toISOString(),
      action: out.ok ? 'sent' : 'failed',
    });
    enr.currentStep += 1;
    if (enr.currentStep >= enr.totalSteps) {
      enr.status = 'completed';
      enr.nextSendAt = undefined;
    } else {
      const next = seq.steps[enr.currentStep];
      enr.nextSendAt = nextSendFor(next?.day ?? 1, next?.waitUnit ?? 'days');
    }

    touched = true;
    /* Saved now, before anything else can throw (E-6). The enrolments were
       written once at the end of the run, so an error after the first send —
       a log write, the history write, the next contact's research — lost
       every advance and the next tick sent the same steps again. One write
       per send (at most MAX_SENDS_PER_ACCOUNT) is the price of never
       mailing somebody twice. */
    await dataPut(env.DB, accountId, ENROLL_KEY, JSON.stringify(enrolments));

    /*
     * Written down before anything else happens with the result.
     *
     * Every send, whether it worked or not, and with whatever the server said
     * when it did not. This is the row that answers "did Rita get it", which
     * the enrolment history could never answer — it is inside a JSON blob
     * nobody can filter, on a record nobody thinks to open.
     */
    await logDelivery(env, accountId, {
      channel: isSms ? 'sms' : 'email',
      source: 'sequence',
      sourceId: seq.id,
      sourceName: seq.name ?? '',
      stepIndex: stepNo,
      contactId: String(contact.id ?? ''),
      recipient: target,
      subject: isSms ? '' : subject,
      status: suppressed ? 'suppressed' : out.ok ? 'sent' : 'failed',
      detail: out.error ?? '',
      sentFrom: isSms ? '' : (mailbox?.from.email ?? ''),
      providerRef: isSms && out.ok ? out.id : undefined,
    });

    if (out.ok) { report.sent++; sentHere++; }
    else { report.failed++; note(report, accountId, `${target} — ${out.error.slice(0, 140)}`); }

    /* A record of the send, in the same shape the app keeps locally, so the
       contact's history shows server-sent messages alongside everything else.
       `channel` and `toPhone` distinguish a text from an email — without them
       a contact's history would show every text as an email with no recipient,
       and open and click counts that can never mean anything for SMS. */
    const emails = parseJson<Record<string, unknown>[]>(await dataGet(env.DB, accountId, EMAILS_KEY), []);
    emails.unshift({
      id: `${isSms ? 'sms' : 'em'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      contactId: contact.id,
      channel: isSms ? 'sms' : 'email',
      subject: isSms ? '' : subject,
      body: html,
      status: out.ok ? 'sent' : 'failed',
      direction: 'outbound',
      createdAt: new Date().toISOString(),
      sentAt: out.ok ? new Date().toISOString() : undefined,
      opens: 0, clicks: 0, clickedUrls: [], attachments: [],
      threadId: `th-${enr.id}`,
      toEmail: isSms ? undefined : target,
      toPhone: isSms ? target : undefined,
      sequenceId: seq.id,
      error: out.ok ? undefined : out.error,
    });
    await dataPut(env.DB, accountId, EMAILS_KEY, JSON.stringify(emails.slice(0, 2000)));
  }

  if (waiting) note(report, accountId, `${waiting} email${waiting === 1 ? ' is' : 's are'} waiting for credit. ${waitingWhy}`);
  if (touched) await dataPut(env.DB, accountId, ENROLL_KEY, JSON.stringify(enrolments));
}

/**
 * Every workspace that has a mailbox, once per tick.
 *
 * Driven off crm_mailboxes rather than off every account that exists: an
 * account with no mail server configured has nothing this can do for it, and
 * scanning them all would grow the tick's cost with the customer list.
 */
export async function runScheduledSends(env: Env): Promise<TickReport> {
  const report: TickReport = { accounts: 0, sent: 0, failed: 0, started: 0, notes: [] };

  /*
   * Starts first, sends second, in that order and in the same tick.
   *
   * A campaign told to begin at nine should go out at nine. Enrolling on one
   * tick and sending on the next would make every scheduled start up to five
   * minutes late for no reason — and the enrolments this creates are due
   * immediately, so the pass below picks them up as it goes.
   */
  await runDueSchedules(env, report);

  /*
   * Every workspace that can send *something*.
   *
   * This read crm_mailboxes alone, which was right when email was the only
   * channel and became a silent bug the moment a step could be a text: a
   * workspace with Twilio set up and no SMTP was never visited, so its texts
   * were not skipped with a reason — the tick simply never looked at it.
   *
   * crm_mailbox_accounts rather than crm_mailboxes, because 0007 moved the
   * mailboxes there and left the old table frozen behind them.
   */
  const { results } = await env.DB.prepare(
    `SELECT account_id FROM crm_mailbox_accounts WHERE ${CAN_SEND_SQL}
     UNION
     SELECT account_id FROM crm_sms_config WHERE from_number != '' AND account_sid != ''
     LIMIT 500`,
  ).all<{ account_id: string }>();

  for (const row of results ?? []) {
    report.accounts++;
    try {
      await runAccount(env, row.account_id, report);
      await runOneOffEmails(env, row.account_id, report);
    } catch (e) {
      /* One workspace's bad data must not stop every other workspace's mail. */
      note(report, row.account_id, `This workspace's turn failed — ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return report;
}

/* ── One email to one contact, scheduled for later ───────────────────────────
 *
 * Contacts → Email → "Send later" writes a row with `status: 'scheduled'` into
 * `crm_contact_emails`, and only the browser's due-work loop sent it — so an
 * email scheduled for Monday morning went out whenever somebody next opened
 * the app. This sends it from here, with nobody signed in.
 *
 * It waits until a row is ten minutes overdue. With the app open the
 * browser's loop sends a due row within a minute and syncs that it did, so a
 * row still scheduled ten minutes later is one no browser is going to send;
 * sending sooner would race an open tab and the contact would get it twice.
 *
 * Each row is claimed before it is sent (`sending`, compare-and-swap on the
 * blob), so two ticks — or a tick and a browser save — cannot both send it,
 * and its outcome is written once the provider has answered: `sent`, or
 * `failed` with the reason. A failed row is not retried — the same as the
 * browser, where a failure is shown on the contact for a person to resend.
 */
const ONE_OFF_GRACE_MS = 10 * 60_000;

interface ScheduledEmail {
  id: string; contactId: string; subject?: string; body?: string; status: string;
  scheduledFor?: string; toEmail?: string; sentAt?: string; error?: string; channel?: string;
}

async function runOneOffEmails(env: Env, accountId: string, report: TickReport): Promise<void> {
  const raw = await dataGet(env.DB, accountId, EMAILS_KEY);
  if (!raw || !raw.includes('"scheduled"')) return;
  const cutoff = Date.now() - ONE_OFF_GRACE_MS;
  const isDue = (r: ScheduledEmail) => r.status === 'scheduled' && !!r.scheduledFor
    && new Date(r.scheduledFor).getTime() <= cutoff && r.channel !== 'sms';
  if (!parseJson<ScheduledEmail[]>(raw, []).some(isDue)) return;

  const mailbox = await loadMailbox(env, accountId);
  if (!canSend(mailbox)) {
    note(report, accountId, 'An email scheduled for one contact is due, but this workspace has no working mailbox. Connect one in Settings → Email & SMS.');
    return;
  }

  /* Claim first. Whatever is claimed here is sent below and nowhere else. */
  let claimed: ScheduledEmail[] = [];
  const ok = await dataUpdate(env.DB, accountId, EMAILS_KEY, cur => {
    const rows = parseJson<ScheduledEmail[]>(cur, []);
    claimed = rows.filter(isDue).slice(0, MAX_SENDS_PER_ACCOUNT);
    if (!claimed.length) return null;
    const ids = new Set(claimed.map(r => r.id));
    return JSON.stringify(rows.map(r => (ids.has(r.id) ? { ...r, status: 'sending' } : r)));
  });
  if (!ok || !claimed.length) return;

  const contacts = parseJson<Contact[]>(await dataGet(env.DB, accountId, CONTACTS_KEY), []);
  /* Both suppression keys and every unsubscribe — `crm_suppression_list`
     alone held opt-outs only after somebody opened that screen. */
  const suppressed = await suppressedSet(env, accountId);
  const biz = await businessFor(env, accountId, null, mailbox!.from.name ?? '');
  const outcome = new Map<string, { status: string; error?: string; sentAt?: string }>();

  for (const em of claimed) {
    const contact = contacts.find(c => c.id === em.contactId);
    const to = String(em.toEmail || contact?.email || '').trim().toLowerCase();
    if (!to) { outcome.set(em.id, { status: 'failed', error: 'The contact has no email address.' }); continue; }
    if (suppressed.has(to)) {
      outcome.set(em.id, { status: 'failed', error: `${to} has unsubscribed or is on the do-not-email list, so it was not sent.` });
      await logDelivery(env, accountId, {
        channel: 'email', source: 'manual', sourceId: em.id, sourceName: 'Scheduled email',
        stepIndex: 0, contactId: String(em.contactId ?? ''), recipient: to, subject: em.subject ?? '',
        status: 'suppressed', detail: 'Unsubscribed or on the do-not-email list.', sentFrom: mailbox!.from.email ?? '',
      });
      continue;
    }
    const subject = personalise(em.subject ?? '', contact ?? {}, biz);
    const html = textToHtml(personalise(em.body ?? '', contact ?? {}, biz));
    const r = await deliver(mailbox!, {
      fromName: mailbox!.from.name || 'CRM',
      fromEmail: fromAddressOf(mailbox!),
      to, subject,
      html: await signTrackedLinks(env, html, accountId),
      replyTo: mailbox!.from.replyTo || undefined,
    });
    await logDelivery(env, accountId, {
      channel: 'email', source: 'manual', sourceId: em.id, sourceName: 'Scheduled email',
      stepIndex: 0, contactId: String(em.contactId ?? ''), recipient: to, subject,
      status: r.ok ? 'sent' : 'failed', detail: r.error ?? '', sentFrom: mailbox!.from.email ?? '',
    });
    if (r.ok) { report.sent++; outcome.set(em.id, { status: 'sent', sentAt: new Date().toISOString() }); }
    else { report.failed++; outcome.set(em.id, { status: 'failed', error: r.error || 'Send failed' }); note(report, accountId, `${to} — ${(r.error || 'Send failed').slice(0, 140)}`); }
  }

  await dataUpdate(env.DB, accountId, EMAILS_KEY, cur => {
    const rows = parseJson<ScheduledEmail[]>(cur, []);
    return JSON.stringify(rows.map(r => {
      const o = outcome.get(r.id);
      return o && r.status === 'sending' ? { ...r, ...o, error: o.error } : r;
    }));
  });
}

/* ── Campaigns that start on their own ───────────────────────────────────── */

interface ScheduleRow {
  id: string;
  account_id: string;
  ref_id: string;
  label: string;
  audience: string;
}

interface Audience { status?: string[]; tags?: string[]; limit?: number }

/** Contacts as the app stores them, only the fields the audience filter reads. */
interface AudienceContact { id: string; email?: string; status?: string; tags?: string[] }

/**
 * Who this schedule is for.
 *
 * An empty filter means everybody with an address, which is what somebody who
 * left the fields alone meant. Anything they did name narrows it: statuses are
 * an "any of these" set, tags likewise, and both together is an and.
 */
function matches(c: AudienceContact, a: Audience): boolean {
  if (!c.email) return false;
  if (a.status?.length && !a.status.includes(c.status ?? '')) return false;
  if (a.tags?.length) {
    const tags = c.tags ?? [];
    if (!a.tags.some(t => tags.includes(t))) return false;
  }
  return true;
}

/**
 * Every schedule that has come due, enrolled and switched on.
 *
 * The conservative choices are the interesting ones. A contact already in this
 * sequence is not enrolled twice — somebody who scheduled the same campaign
 * for two dates, or re-ran a flow, would otherwise get their list mailed twice
 * over. And a schedule that finds nobody is marked done with the reason rather
 * than left pending: retrying it every five minutes forever would never find
 * anybody either, and the row would hide the fact that the audience was empty.
 */
async function runDueSchedules(env: Env, report: TickReport): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT id, account_id, ref_id, label, audience FROM crm_schedules
      WHERE status = 'pending' AND kind = 'sequence_start' AND start_at <= ?
      ORDER BY start_at LIMIT 20`,
  ).bind(new Date().toISOString()).all<ScheduleRow>();

  for (const row of results ?? []) {
    try {
      const audience = parseJson<Audience>(row.audience, {});
      const sequences = parseJson<Sequence[]>(await dataGet(env.DB, row.account_id, SEQ_KEY), []);
      const seq = sequences.find(s => s.id === row.ref_id);

      if (!seq || !seq.steps?.length) {
        await finish(env, row.id, 'failed', 'That campaign no longer exists in this workspace.');
        note(report, row.account_id, `"${row.label}" did not start: the campaign is gone.`);
        continue;
      }

      const contacts = parseJson<AudienceContact[]>(await dataGet(env.DB, row.account_id, CONTACTS_KEY), []);
      const enrolments = parseJson<Enrollment[]>(await dataGet(env.DB, row.account_id, ENROLL_KEY), []);
      const already = new Set(
        enrolments.filter(e => e.sequenceId === seq.id && e.status !== 'cancelled').map(e => e.contactId),
      );

      const picked = contacts
        .filter(c => matches(c, audience) && !already.has(c.id))
        .slice(0, audience.limit ?? 2000);

      if (!picked.length) {
        await finish(env, row.id, 'done', 'Nobody matched — either the audience is empty or everyone is already enrolled.');
        note(report, row.account_id, `"${row.label}" started but matched nobody.`);
        continue;
      }

      const now = new Date();
      const first = seq.steps[0];
      /* The first step's own delay is honoured from the start date rather than
         ignored: a sequence whose step one waits two days should wait them. */
      const firstDue = new Date(
        now.getTime()
        + (first?.day ?? 0) * (first?.waitUnit === 'hours' ? 3_600_000 : 86_400_000),
      ).toISOString();

      for (const c of picked) {
        enrolments.push({
          id: `enr-${row.id}-${c.id}`.slice(0, 80),
          contactId: c.id,
          sequenceId: seq.id,
          sequenceName: seq.name,
          status: 'active',
          currentStep: 0,
          totalSteps: seq.steps.length,
          enrolledAt: now.toISOString(),
          nextSendAt: firstDue,
          history: [],
        });
      }

      await dataPut(env.DB, row.account_id, ENROLL_KEY, JSON.stringify(enrolments));

      /* Draft campaigns do not send. The schedule is the act of turning it on,
         so this is what makes a flow written on Friday actually go on Tuesday. */
      if (seq.status !== 'active') {
        const next = sequences.map(s => (s.id === seq.id ? { ...s, status: 'active' } : s));
        await dataPut(env.DB, row.account_id, SEQ_KEY, JSON.stringify(next));
      }

      await finish(env, row.id, 'done', `Enrolled ${picked.length} contact${picked.length === 1 ? '' : 's'} and switched the campaign on.`);
      report.started++;
      note(report, row.account_id, `"${row.label}" started — ${picked.length} contact${picked.length === 1 ? '' : 's'} enrolled.`, 'info');

      /*
       * Said now rather than never.
       *
       * The sending pass only visits workspaces that have a mail server, so a
       * schedule that starts in a workspace without one would enrol everybody
       * and then go quiet with nothing anywhere explaining why. One extra query
       * per started schedule buys the customer the sentence that answers it.
       */
      const hasMail = await env.DB.prepare(
        `SELECT 1 AS n FROM crm_mailbox_accounts WHERE account_id = ? AND ${CAN_SEND_SQL}`,
      ).bind(row.account_id).first<{ n: number }>();
      if (!hasMail) {
        note(report, row.account_id, `"${row.label}" is enrolled and on, but nothing can send until a mail server is set up in Settings → Email.`);
      }
    } catch (e) {
      /* One bad schedule must not stop the others, and the row keeps the reason
         so somebody can see it without reading a log. */
      const why = e instanceof Error ? e.message : String(e);
      await finish(env, row.id, 'failed', why.slice(0, 280));
      note(report, row.account_id, `"${row.label}" failed to start — ${why.slice(0, 140)}`);
    }
  }
}

async function finish(env: Env, id: string, status: 'done' | 'failed', detail: string): Promise<void> {
  await env.DB.prepare('UPDATE crm_schedules SET status = ?, detail = ?, ran_at = ? WHERE id = ?')
    .bind(status, detail.slice(0, 300), new Date().toISOString(), id).run();
}

/* ── The tick's own record ───────────────────────────────────────────────── */

/**
 * What this tick did, written where the customer can read it.
 *
 * Pruned in the same statement that writes: a row every five minutes is a
 * hundred thousand a year, and a health readout nobody prunes eventually costs
 * more to store than the thing it is reporting on. Four days is enough to
 * answer "did last night's campaign go out".
 */
export async function recordTick(env: Env, ms: number, report: TickReport): Promise<void> {
  try {
    await env.DB.prepare(
      'INSERT INTO crm_ticks (id, at, ms, accounts, sent, failed, started, notes) VALUES (?,?,?,?,?,?,?,?)',
    ).bind(
      crypto.randomUUID(), new Date().toISOString(), ms,
      report.accounts, report.sent, report.failed, report.started,
      JSON.stringify(report.notes),
    ).run();

    /* Trimming the tick table moved to `runHousekeeping`, which runs hourly.
       Doing it here meant a delete statement on every one of the 288 daily
       ticks to remove, almost always, nothing. */
  } catch {
    /* A health readout that cannot be written is not a reason to fail a tick
       that has already sent real mail. */
  }
}
