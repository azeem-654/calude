/**
 * The owner's side of the engagement platform.
 *
 * Everything here needs a session and every single query is scoped by the
 * account the session was checked against — never by an id in the request. That
 * is the whole of the tenant isolation story on this route: there is no code
 * path that reads a row without `account_id = ?` bound to the checked value, so
 * naming another workspace's conversation returns nothing rather than a refusal
 * that confirms it exists.
 */
import { findPhi, phiRefusal } from '../lib/phiGuard';
import { body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import { cleanSlug, publicKey, recordEvent, rid } from '../lib/engagement';
import { voiceStatus } from '../lib/voice';
import { enrolInto, enrolOnEvent } from '../lib/automationEngine';
import { cleanSdp, iceServers, markPresent, offers, RING_SECONDS, sweepLive } from '../lib/liveHelp';
import { clearAvatar, saveAvatar } from '../lib/widgetAvatar';
import { createEvent } from '../lib/googleCalendar';
import { rateLimit } from '../lib/rateLimit';
import { decodeImage, fileResponse, storeChatFile } from '../lib/chatFiles';

interface Req {
  token?: string;
  accountId?: string;
  action?: string;
  id?: string;
  /* Conversations */
  conversationId?: string;
  message?: string;
  internal?: boolean;
  status?: string;
  assignedTo?: string;
  /* Tickets */
  subject?: string;
  bodyText?: string;
  priority?: string;
  category?: string;
  resolution?: string;
  personId?: string;
  /* Automations — which graph's runs, and which run's history */
  automationId?: string;
  /** enrol_contacts: who goes into the chosen workflow. */
  contacts?: Record<string, unknown>[];
  runId?: string;
  /* Forms, agents, knowledge, widgets — saved whole */
  record?: Record<string, unknown>;
  /* Live help — the answering browser's half of the handshake */
  sdp?: string;
  /* The inbox, kept current: `since` is the cursor the last answer handed
     back for the list, `msgSince` for the open thread; `seen` says the thread
     is on a screen somebody is looking at. A picture in a reply, and one to
     fetch back. `image` is also a widget's photo for widget_avatar, as a
     data URL made in the browser; '' removes it. */
  since?: string;
  msgSince?: string;
  seen?: boolean;
  image?: string;
  w?: number;
  h?: number;
  fileId?: string;
}

/* Same overlap as the visitor's poll (routes/engage.ts), for the same reason. */
const OVERLAP_MS = 10_000;

/* The visitor messages nobody here has had on screen yet. Worked out only for
   a row whose two stamps already say there are some, so a list of two hundred
   quiet conversations costs two hundred comparisons and no reads. */
const UNREAD_SQL = `CASE WHEN c.last_visitor_at > c.agent_seen_at THEN (
    SELECT count(*) FROM crm_conversation_messages m
    WHERE m.conversation_id = c.id AND m.role = 'visitor' AND m.created_at > c.agent_seen_at
  ) ELSE 0 END`;

const LIST_COLS = `c.id, c.channel, c.status, c.handled_by AS handledBy, c.assigned_to AS assignedTo,
              c.subject, c.intent, c.ai_summary AS aiSummary, c.page_url AS pageUrl,
              c.last_at AS lastAt, c.created_at AS createdAt, c.updated_at AS updatedAt,
              c.needs_human_since AS needsHumanSince, ${UNREAD_SQL} AS unread,
              p.name AS personName, p.email AS personEmail, p.id AS personId`;

const s = (v: unknown, max = 400) => String(v ?? '').trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number) =>
  Math.min(Math.max(Math.round(Number(v) || 0), lo), hi);

export async function handleEngagement(req: Request, env: Env): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  const accountId = s(d.accountId, 64);
  const access = await workspaceAccess(env.DB, user, accountId);
  /*
   * Two different refusals, and the status has to tell them apart.
   *
   * `workspaceAccess` returns `not_yours` for a missing session as well as for
   * a wrong workspace, so mapping that code alone gave 403 to somebody whose
   * session had simply expired — and a client seeing 403 does not try to sign
   * in again, it shows "not allowed" to a person who is allowed. Whether there
   * is a user at all is the distinction, so it is checked first.
   */
  if (!user) return fail('Sign in again — this needs a current session.', 401, { code: 'unauthorised' });
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403);

  const act = s(d.action, 40);
  const now = nowIso();
  /* Bound once: every write below stamps the acting user, and `userFromToken`
     has already been proven non-null by `workspaceAccess` refusing otherwise. */
  const who = user?.email ?? '';

  /* ── Overview ─────────────────────────────────────────────────────────── */
  if (act === 'overview') {
    const one = async (sql: string) =>
      Number((await env.DB.prepare(sql).bind(accountId).first<{ n: number }>())?.n ?? 0);

    return json({
      success: true,
      counts: {
        openConversations: await one("SELECT count(*) AS n FROM crm_conversations WHERE account_id = ? AND status = 'open'"),
        /* Somebody who wrote and has not had a person answer — not every
           conversation a person once touched, which kept counting threads
           the customer had long since stopped reading. */
        waitingOnHuman: await one("SELECT count(*) AS n FROM crm_conversations WHERE account_id = ? AND status = 'open' AND needs_human_since != ''"),
        openTickets: await one("SELECT count(*) AS n FROM crm_tickets WHERE account_id = ? AND status NOT IN ('resolved','closed')"),
        newSubmissions: await one("SELECT count(*) AS n FROM crm_form_submissions WHERE account_id = ? AND status = 'new'"),
        people: await one('SELECT count(*) AS n FROM crm_engage_people WHERE account_id = ?'),
        liveAgents: await one("SELECT count(*) AS n FROM crm_ai_agents WHERE account_id = ? AND status = 'live'"),
        liveWidgets: await one("SELECT count(*) AS n FROM crm_widgets WHERE account_id = ? AND status = 'live'"),
        liveForms: await one("SELECT count(*) AS n FROM crm_forms WHERE account_id = ? AND status = 'live'"),
        liveWaiting: await one("SELECT count(*) AS n FROM crm_live_sessions WHERE account_id = ? AND status = 'waiting'"),
      },
      /* The one number that is a judgement rather than a count: how often the
         assistant finished the job. Escalations over conversations, inverted. */
      resolution: {
        conversations: await one('SELECT count(*) AS n FROM crm_conversations WHERE account_id = ?'),
        escalated: await one("SELECT count(*) AS n FROM crm_engage_events WHERE account_id = ? AND kind = 'conversation.escalated'"),
      },
      recent: (await env.DB.prepare(
        `SELECT kind, summary, created_at AS createdAt, ref_id AS refId, person_id AS personId
         FROM crm_engage_events WHERE account_id = ? ORDER BY created_at DESC LIMIT 30`,
      ).bind(accountId).all()).results ?? [],
    });
  }

  /* ── The inbox ────────────────────────────────────────────────────────── */
  if (act === 'conversations') {
    const { results } = await env.DB.prepare(
      `SELECT ${LIST_COLS}
       FROM crm_conversations c
       LEFT JOIN crm_engage_people p ON p.id = c.person_id AND p.account_id = c.account_id
       WHERE c.account_id = ?
       ORDER BY c.last_at DESC LIMIT 200`,
    ).bind(accountId).all();
    return json({ success: true, conversations: results ?? [], cursor: now });
  }

  /* ── The inbox, kept current without a refresh ──
   *
   * Asked every few seconds while somebody has Customer Engagement open, so
   * it answers only what changed: the conversations touched since the last
   * cursor (one range read on account + updated_at), and, for the thread on
   * screen, the messages since its own cursor. A thread that is on screen and
   * visible counts as read — that is what makes the unread dot go away for
   * the person answering and stay for everybody else's next look. */
  if (act === 'inbox_sync') {
    const back = (v: unknown) => {
      const ms = Date.parse(String(v ?? ''));
      return Number.isFinite(ms) ? new Date(ms - OVERLAP_MS).toISOString() : '';
    };
    const from = back(d.since);
    const changed = from
      ? (await env.DB.prepare(
          `SELECT ${LIST_COLS}
           FROM crm_conversations c
           LEFT JOIN crm_engage_people p ON p.id = c.person_id AND p.account_id = c.account_id
           WHERE c.account_id = ? AND c.updated_at >= ?
           ORDER BY c.updated_at ASC LIMIT 100`,
        ).bind(accountId, from).all()).results ?? []
      : [];

    const convId = s(d.conversationId, 80);
    let messages: unknown[] = [];
    let thread: Record<string, unknown> | null = null;
    if (convId) {
      thread = await env.DB.prepare(
        `SELECT id, status, handled_by, needs_human_since AS needsHumanSince, updated_at AS updatedAt
         FROM crm_conversations WHERE id = ? AND account_id = ?`,
      ).bind(convId, accountId).first<Record<string, unknown>>();
      const msgFrom = back(d.msgSince);
      if (thread && msgFrom && String(thread.updatedAt) >= msgFrom) {
        messages = (await env.DB.prepare(
          `SELECT id, role, author, body, sources, internal, attachments, created_at AS createdAt
           FROM crm_conversation_messages WHERE conversation_id = ? AND account_id = ? AND created_at >= ?
           ORDER BY created_at ASC LIMIT 200`,
        ).bind(convId, accountId, msgFrom).all()).results ?? [];
      }
      /* Written only when something new has arrived, not on every poll — a
         thread left open all afternoon must not be a write every four seconds. */
      if (thread && d.seen && messages.some(m => (m as { role?: string }).role === 'visitor')) {
        await env.DB.prepare('UPDATE crm_conversations SET agent_seen_at = ? WHERE id = ? AND account_id = ? AND agent_seen_at < ?')
          .bind(now, convId, accountId, now).run();
      }
    }
    return json({ success: true, cursor: now, conversations: changed, messages, thread });
  }

  if (act === 'conversation') {
    const conv = await env.DB.prepare(
      `SELECT c.*, p.name AS personName, p.email AS personEmail, p.phone AS personPhone
       FROM crm_conversations c
       LEFT JOIN crm_engage_people p ON p.id = c.person_id AND p.account_id = c.account_id
       WHERE c.id = ? AND c.account_id = ?`,
    ).bind(s(d.conversationId, 80), accountId).first();
    if (!conv) return fail('That conversation could not be found.', 404);
    /* Opening it is reading it. Without touching updated_at: being read is not
       a change the rest of the team's lists need to fetch. */
    await env.DB.prepare('UPDATE crm_conversations SET agent_seen_at = ? WHERE id = ? AND account_id = ?')
      .bind(now, s(d.conversationId, 80), accountId).run();

    const { results: messages } = await env.DB.prepare(
      `SELECT id, role, author, body, sources, internal, attachments, created_at AS createdAt
       FROM crm_conversation_messages WHERE conversation_id = ? AND account_id = ?
       ORDER BY created_at ASC LIMIT 500`,
    ).bind(s(d.conversationId, 80), accountId).all();

    /* Everything a human needs to pick this up without asking the customer to
       start again — section 9, in one payload. */
    const personId = String((conv as Record<string, unknown>).person_id ?? '');
    const { results: tickets } = personId
      ? await env.DB.prepare(
          'SELECT id, reference, subject, status FROM crm_tickets WHERE person_id = ? AND account_id = ? ORDER BY created_at DESC LIMIT 10',
        ).bind(personId, accountId).all()
      : { results: [] };
    const { results: timeline } = personId
      ? await env.DB.prepare(
          'SELECT kind, summary, created_at AS createdAt FROM crm_engage_events WHERE person_id = ? AND account_id = ? ORDER BY created_at DESC LIMIT 30',
        ).bind(personId, accountId).all()
      : { results: [] };

    return json({ success: true, conversation: conv, messages: messages ?? [], tickets: tickets ?? [], timeline: timeline ?? [], cursor: now });
  }

  if (act === 'reply') {
    const conv = await env.DB.prepare('SELECT id, channel, person_id AS personId FROM crm_conversations WHERE id = ? AND account_id = ?')
      .bind(s(d.conversationId, 80), accountId).first<{ id: string; channel: string; personId: string }>();
    if (!conv) return fail('That conversation could not be found.', 404);
    const text = s(d.message, 4000);
    const hasImage = typeof d.image === 'string' && d.image.length > 0;
    if (!text && !hasImage) return fail('Write something first.', 200, { field: 'message' });
    const phiMsg = phiRefusal(findPhi(text), 'a chat');
    if (phiMsg) return fail(phiMsg, 200, { field: 'message', code: 'phi' });

    const msgId = rid('msg');
    let attachments = '[]';
    if (hasImage) {
      /* Per conversation, like the visitor's side: a reply box is not a bulk
         upload, and every picture is a row of up to 1.5 MB. */
      const room = await rateLimit(env, { what: 'engagement-attach', who: s(d.conversationId, 80), max: 20, windowSeconds: 600 });
      if (!room.allowed) return fail('That is a lot of pictures at once — wait a few minutes before sending another.', 429, { field: 'image' });
      const img = decodeImage(d.image);
      if (!img.ok) return fail(img.message, img.code === 'too_large' ? 413 : 422, { code: img.code, field: 'image' });
      const a = await storeChatFile(env, {
        accountId, conversationId: s(d.conversationId, 80), messageId: msgId, uploadedBy: 'agent',
        bytes: img.bytes, mime: img.mime, w: d.w, h: d.h, now,
      });
      attachments = JSON.stringify([a]);
    }

    await env.DB.prepare(
      `INSERT INTO crm_conversation_messages (id, conversation_id, account_id, role, author, body, internal, attachments, created_at)
       VALUES (?,?,?, 'agent', ?,?,?,?,?)`,
    ).bind(msgId, s(d.conversationId, 80), accountId, who, text, d.internal ? 1 : 0, attachments, now).run();

    /* Replying *is* taking over. Making that a separate button is how a bot
       ends up answering over the top of a colleague mid-sentence. An internal
       note is not a reply, so it leaves the AI where it was — and leaves the
       visitor waiting, which is what they still are. */
    if (!d.internal) {
      await env.DB.prepare(
        `UPDATE crm_conversations SET handled_by = 'human', last_at = ?, updated_at = ?, agent_seen_at = ?,
                needs_human_since = ''
         WHERE id = ? AND account_id = ?`,
      ).bind(now, now, now, s(d.conversationId, 80), accountId).run();
      /* A direct thread with one of the owner's customers (routes/supportDesk.ts)
         has no widget on their side to poll it: the reply reaches them as the
         corner card in their app, where they can answer it again. */
      if (conv.channel === 'direct' && text) {
        const p = await env.DB.prepare('SELECT email FROM crm_engage_people WHERE id = ? AND account_id = ?')
          .bind(conv.personId, accountId).first<{ email: string }>();
        if (p?.email) {
          await env.DB.prepare(
            `INSERT INTO crm_notices (id, to_email, title, body, link, link_label, emailed, created_at, kind, conversation_id)
             VALUES (?,?,?,?, '', '', 'skipped', ?, 'direct', ?)`,
          ).bind(crypto.randomUUID(), p.email, `A reply from ${user?.name || 'support'}`, text.slice(0, 2000), now, conv.id).run().catch(() => null);
        }
      }
    } else {
      await env.DB.prepare('UPDATE crm_conversations SET updated_at = ? WHERE id = ? AND account_id = ?')
        .bind(now, s(d.conversationId, 80), accountId).run();
    }
    return json({ success: true, id: msgId });
  }

  /* ── One picture from a thread, for the business ──
   * Scoped like every other read here: a file id from another workspace is
   * "not found", never "not yours". */
  if (act === 'file') {
    const row = await env.DB.prepare('SELECT bytes FROM crm_chat_files WHERE id = ? AND account_id = ?')
      .bind(s(d.fileId, 80), accountId).first<{ bytes: unknown }>();
    return (row ? fileResponse(row.bytes) : null) ?? fail('That picture could not be found.', 404);
  }

  /* ── Who is waiting for a person, everywhere ──
   *
   * The dashboard card and the badge in the nav both read this, so it is one
   * round trip of small aggregate reads. Waiting means: a conversation with
   * an unanswered visitor (`needs_human_since`), a ticket nobody has closed or
   * put back to the customer, and a live-help request — of any kind — that
   * nobody has answered and whose page is still asking. `hasData` lets the
   * dashboard stay silent for a workspace that has never used any of this. */
  if (act === 'support_waiting') {
    const liveCut = new Date(Date.now() - 3 * 60_000).toISOString();
    const [conv, unread, tick, live, any] = await env.DB.batch([
      env.DB.prepare(
        `SELECT count(*) AS n, min(needs_human_since) AS oldest,
                (SELECT id FROM crm_conversations WHERE account_id = ?1 AND status = 'open' AND needs_human_since != ''
                 ORDER BY needs_human_since ASC LIMIT 1) AS oldestId
         FROM crm_conversations WHERE account_id = ?1 AND status = 'open' AND needs_human_since != ''`,
      ).bind(accountId),
      env.DB.prepare(
        "SELECT count(*) AS n FROM crm_conversations WHERE account_id = ? AND status != 'closed' AND last_visitor_at > agent_seen_at",
      ).bind(accountId),
      env.DB.prepare(
        `SELECT count(*) AS n, min(created_at) AS oldest,
                (SELECT id FROM crm_tickets WHERE account_id = ?1 AND status NOT IN ('resolved','closed','waiting')
                 ORDER BY created_at ASC LIMIT 1) AS oldestId
         FROM crm_tickets WHERE account_id = ?1 AND status NOT IN ('resolved','closed','waiting')`,
      ).bind(accountId),
      env.DB.prepare(
        `SELECT count(*) AS n, min(created_at) AS oldest,
                (SELECT id FROM crm_live_sessions WHERE account_id = ?1 AND status = 'waiting' AND seen_at >= ?2
                 ORDER BY created_at ASC LIMIT 1) AS oldestId
         FROM crm_live_sessions WHERE account_id = ?1 AND status = 'waiting' AND seen_at >= ?2`,
      ).bind(accountId, liveCut),
      env.DB.prepare(
        `SELECT EXISTS(SELECT 1 FROM crm_widgets WHERE account_id = ?1)
             OR EXISTS(SELECT 1 FROM crm_conversations WHERE account_id = ?1)
             OR EXISTS(SELECT 1 FROM crm_tickets WHERE account_id = ?1)
             OR EXISTS(SELECT 1 FROM crm_live_sessions WHERE account_id = ?1) AS any`,
      ).bind(accountId),
    ]);
    type Agg = { n: number; oldest: string | null; oldestId: string | null };
    const first = <T,>(r: D1Result) => ((r.results ?? [])[0] ?? {}) as T;
    const pick = (r: D1Result) => {
      const a = first<Agg>(r);
      return { count: Number(a.n ?? 0), oldestAt: a.oldest || null, oldestId: a.oldestId || null };
    };
    return json({
      success: true,
      hasData: !!Number(first<{ any: number }>(any).any ?? 0),
      conversations: pick(conv),
      unread: Number(first<{ n: number }>(unread).n ?? 0),
      tickets: pick(tick),
      live: pick(live),
    });
  }

  if (act === 'set_conversation') {
    const allowed = new Set(['open', 'pending', 'closed']);
    const status = allowed.has(s(d.status, 20)) ? s(d.status, 20) : 'open';
    await env.DB.prepare(
      'UPDATE crm_conversations SET status = ?, assigned_to = ?, updated_at = ? WHERE id = ? AND account_id = ?',
    ).bind(status, s(d.assignedTo, 190), now, s(d.conversationId, 80), accountId).run();
    return json({ success: true });
  }

  /* Give it back to the assistant — the other half of the human override. */
  if (act === 'resume_ai') {
    await env.DB.prepare(
      /* The assistant answers the next message, so nobody is left waiting on
         a person any more. */
      "UPDATE crm_conversations SET handled_by = 'ai', needs_human_since = '', updated_at = ? WHERE id = ? AND account_id = ?",
    ).bind(now, s(d.conversationId, 80), accountId).run();
    return json({ success: true });
  }

  /* ── Tickets ──────────────────────────────────────────────────────────── */
  if (act === 'tickets') {
    const { results } = await env.DB.prepare(
      `SELECT t.id, t.reference, t.subject, t.status, t.priority, t.category, t.assigned_to AS assignedTo,
              t.source, t.created_at AS createdAt, t.updated_at AS updatedAt, t.csat_score AS csatScore,
              p.name AS personName, p.email AS personEmail
       FROM crm_tickets t
       LEFT JOIN crm_engage_people p ON p.id = t.person_id AND p.account_id = t.account_id
       WHERE t.account_id = ? ORDER BY t.created_at DESC LIMIT 300`,
    ).bind(accountId).all();
    return json({ success: true, tickets: results ?? [] });
  }

  if (act === 'ticket') {
    const t = await env.DB.prepare(
      `SELECT t.*, p.name AS personName, p.email AS personEmail
       FROM crm_tickets t
       LEFT JOIN crm_engage_people p ON p.id = t.person_id AND p.account_id = t.account_id
       WHERE t.id = ? AND t.account_id = ?`,
    ).bind(s(d.id, 80), accountId).first();
    if (!t) return fail('That ticket could not be found.', 404);
    const { results } = await env.DB.prepare(
      `SELECT role, author, body, internal, created_at AS createdAt FROM crm_ticket_messages
       WHERE ticket_id = ? AND account_id = ? ORDER BY created_at ASC LIMIT 300`,
    ).bind(s(d.id, 80), accountId).all();
    /* The guest key is never returned. It is what lets a customer read their own
       ticket, and a screen that shows it teaches people to paste it around. */
    const row = t as Record<string, unknown>;
    delete row.guest_key;
    /* A reported problem's screenshots are kept beside its ticket
       (lib/problemReport.ts) and fetched one by one through `file`. */
    const { results: pics } = await env.DB.prepare(
      'SELECT id, mime, size FROM crm_chat_files WHERE conversation_id = ? AND account_id = ? ORDER BY created_at ASC LIMIT 8',
    ).bind(s(d.id, 80), accountId).all();
    return json({ success: true, ticket: row, messages: results ?? [], pictures: pics ?? [] });
  }

  if (act === 'ticket_reply') {
    const t = await env.DB.prepare('SELECT id FROM crm_tickets WHERE id = ? AND account_id = ?')
      .bind(s(d.id, 80), accountId).first();
    if (!t) return fail('That ticket could not be found.', 404);
    const text = s(d.message, 6000);
    if (!text) return fail('Write something first.', 200, { field: 'message' });
    const phiMsg = phiRefusal(findPhi(text), 'a support ticket');
    if (phiMsg) return fail(phiMsg, 200, { field: 'message', code: 'phi' });
    await env.DB.prepare(
      `INSERT INTO crm_ticket_messages (id, ticket_id, account_id, role, author, body, internal, created_at)
       VALUES (?,?,?, 'agent', ?,?,?,?)`,
    ).bind(rid('tmsg'), s(d.id, 80), accountId, who, text, d.internal ? 1 : 0, now).run();
    await env.DB.prepare('UPDATE crm_tickets SET updated_at = ? WHERE id = ? AND account_id = ?')
      .bind(now, s(d.id, 80), accountId).run();
    return json({ success: true });
  }

  if (act === 'set_ticket') {
    const allowed = new Set(['open', 'in_progress', 'waiting', 'resolved', 'closed']);
    const status = allowed.has(s(d.status, 20)) ? s(d.status, 20) : 'open';
    const prio = new Set(['low', 'normal', 'high', 'urgent']);
    const priority = prio.has(s(d.priority, 10)) ? s(d.priority, 10) : 'normal';
    const done = status === 'resolved' || status === 'closed';
    await env.DB.prepare(
      `UPDATE crm_tickets SET status = ?, priority = ?, category = ?, assigned_to = ?,
              resolution = ?, resolved_at = CASE WHEN ? = 1 THEN ? ELSE resolved_at END, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    ).bind(
      status, priority, s(d.category, 60), s(d.assignedTo, 190), s(d.resolution, 2000),
      done ? 1 : 0, now, now, s(d.id, 80), accountId,
    ).run();
    await recordEvent(env, accountId, { kind: 'ticket.updated', refId: s(d.id, 80), summary: `Moved to ${status}` });
    return json({ success: true });
  }

  if (act === 'create_ticket') {
    const subject = s(d.subject, 200);
    if (!subject) return fail('Give the ticket a subject.');
    const phiMsg = phiRefusal(findPhi(`${subject}\n${s(d.bodyText, 6000)}`), 'a support ticket');
    if (phiMsg) return fail(phiMsg, 200, { code: 'phi' });
    const { nextTicketRef, guestKey } = await import('../lib/engagement');
    const reference = await nextTicketRef(env, accountId);
    const id = rid('tkt');
    await env.DB.prepare(
      `INSERT INTO crm_tickets
       (id, account_id, reference, person_id, subject, body, category, priority, assigned_to, source, guest_key, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?, 'manual', ?,?,?)`,
    ).bind(
      id, accountId, reference, s(d.personId, 80), subject, s(d.bodyText, 6000),
      s(d.category, 60), s(d.priority, 10) || 'normal', s(d.assignedTo, 190), guestKey(), now, now,
    ).run();
    await recordEvent(env, accountId, { kind: 'ticket.created', personId: s(d.personId, 80), refId: id, summary: `${reference}: ${subject}` });
    return json({ success: true, id, reference });
  }

  /* ── Forms, agents, knowledge, widgets ────────────────────────────────── */
  /*
   * One save and one delete each, rather than a bespoke endpoint per field.
   * The shape is validated on the way in; anything not named here is dropped
   * rather than written, so a caller cannot set `account_id` by sending it.
   */
  /* What "not specified" means, per column. Only presentational fields belong
     here: a blank business description must stay blank, because inventing one
     is how an agent starts describing a business nobody described to it. */
  const DEFAULTS: Record<string, string> = {
    accent: '#5b46e5', position: 'right', launcher: 'Chat with us',
    submit_label: 'Send', priority: 'normal', purpose: 'support',
    personality: 'professional', escalation: 'human',
    hours_from: '09:00', hours_to: '17:00', hours_days: 'Mon,Tue,Wed,Thu,Fri',
    timezone: 'UTC', kind: 'article', name: 'Website chat',
  };

  const saveable: Record<string, { table: string; cols: string[]; slugCol?: string }> = {
    form: {
      table: 'crm_forms',
      cols: ['name', 'slug', 'headline', 'blurb', 'submit_label', 'success_message', 'redirect_url',
        'fields', 'create_person', 'notify_emails', 'workflow_id', 'ai_triage', 'consent_text', 'status'],
      slugCol: 'slug',
    },
    agent: {
      table: 'crm_ai_agents',
      cols: ['name', 'avatar_url', 'purpose', 'personality', 'greeting', 'instructions', 'business_info',
        'qualifying', 'tools', 'hours_from', 'hours_to', 'hours_days', 'timezone', 'fallback', 'escalation', 'status'],
    },
    article: {
      table: 'crm_kb_articles',
      cols: ['title', 'body', 'kind', 'tags', 'source_url', 'status'],
    },
    widget: {
      table: 'crm_widgets',
      cols: ['name', 'agent_id', 'allowed_hosts', 'title', 'subtitle', 'welcome', 'launcher', 'accent',
        'position', 'offline_text', 'consent_text', 'features', 'form_id', 'booking_slug', 'show_branding', 'in_app',
        'agent_name', 'status'],
    },
    voice_agent: {
      table: 'crm_voice_agents',
      cols: ['name', 'agent_id', 'provider', 'phone_number', 'greeting', 'objectives', 'transfer_to',
        'record_calls', 'consent_text', 'status'],
    },
  };

  if (act.startsWith('list_')) {
    const what = act.slice(5);
    const spec = saveable[what];
    if (!spec) return fail('Unknown list.', 400);
    const { results } = await env.DB.prepare(
      `SELECT * FROM ${spec.table} WHERE account_id = ? ORDER BY created_at DESC LIMIT 300`,
    ).bind(accountId).all();
    /* A widget's public key is meant to be public, but a *list* of them is the
       owner's own screen and no other tenant's key is ever in it. */
    return json({ success: true, items: results ?? [] });
  }

  /* Only the record types above. `save_settings` shares the prefix and has its
     own handler further down; answering it here as an unknown record type is
     how the Settings tab's Save — the business name the widget shows as
     "Azeem from …" — silently never saved. */
  if (act.startsWith('save_') && saveable[act.slice(5)]) {
    const what = act.slice(5);
    const spec = saveable[what];

    const rec = d.record ?? {};
    const id = s(rec.id, 80) || rid(what.slice(0, 3));
    const existing = await env.DB.prepare(`SELECT id FROM ${spec.table} WHERE id = ? AND account_id = ?`)
      .bind(id, accountId).first();

    const values: Record<string, string | number> = {};
    for (const col of spec.cols) {
      /* The client sends camelCase; the columns are snake. Converted here rather
         than in fifteen call sites. */
      const camel = col.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
      const raw = rec[camel] ?? rec[col];
      if (col === 'fields' || col === 'qualifying' || col === 'tools' || col === 'features' || col === 'objectives') {
        const asText = typeof raw === 'string' ? raw.slice(0, 40_000) : JSON.stringify(raw ?? []).slice(0, 40_000);
        /* A widget with no features is a launcher that opens nothing. Chat is
           the one every widget has, so it is what "unspecified" means. */
        values[col] = (asText === '[]' && col === 'features') ? '["chat"]' : asText;
      } else if (col === 'create_person' || col === 'ai_triage' || col === 'show_branding' || col === 'record_calls') {
        values[col] = raw === false || raw === 0 ? 0 : 1;
      } else if (col === 'in_app') {
        /* Off unless asked for, the opposite of the flags above: switching a
           widget into the corner of every customer's app is not a default. */
        /* And only the install owner's: houseWidgetKey ignores anybody
           else's, and a customer's widget stored as the app's help button
           read, on their own screen, as if it were (2026-12-05). */
        const owner = user.accountId == null && user.role === 'agency';
        values[col] = owner && (raw === true || raw === 1 || raw === '1') ? 1 : 0;
      } else if (col === 'status') {
        const ok = new Set(['draft', 'live', 'published', 'archived']);
        values[col] = ok.has(String(raw)) ? String(raw) : 'draft';
      } else {
        const text = s(raw, col === 'body' || col === 'instructions' || col === 'business_info' ? 40_000 : 400);
        /*
         * An omitted presentational field falls back to the schema's default
         * rather than to empty.
         *
         * Writing '' looked harmless and was not: a widget saved from a form
         * that did not ask about colour came back with no accent, no launcher
         * text and no position, and rendered as an unstyled box on a customer's
         * website. The column defaults are the designed answer to "not
         * specified", and blanking them threw that away.
         */
        values[col] = text || (DEFAULTS[col] ?? '');
      }
    }

    if (!s(values.name ?? values.title, 200)) return fail('Give it a name.');

    /* A voice agent's provider is a name the server knows, and its number is
       a real one in E.164 — or the inbound webhook could never match it and
       the screen would show an agent that "answers" a number nobody can ring.
       Ownership of the number is proven where it is connected (voice.php
       connect_number) and again on every call by Twilio's signature. */
    if (what === 'voice_agent') {
      /* Vapi and its number are set and left only by voice.php
         (vapi_free_number, vapi_import_number, vapi_use_twilio). The form does
         not know them, so a plain Save wrote provider = '' and the number went
         dead the moment its agent was edited or made live (2026-12-24). */
      const stored = existing
        ? await env.DB.prepare('SELECT provider, phone_number, vapi_phone_number_id FROM crm_voice_agents WHERE id = ? AND account_id = ?')
          .bind(id, accountId).first<{ provider: string; phone_number: string; vapi_phone_number_id: string }>()
        : null;
      if (stored?.provider === 'vapi' && stored.vapi_phone_number_id) {
        values.provider = 'vapi';
        values.phone_number = stored.phone_number;
      } else if (values.provider !== '' && values.provider !== 'twilio') values.provider = '';
      const num = String(values.phone_number ?? '').replace(/[\s()-]/g, '');
      if (num && !/^\+[1-9]\d{6,14}$/.test(num)) return fail('Enter the number in international format, e.g. +15551234567.', 200, { field: 'phoneNumber' });
      values.phone_number = num;
      const tr = String(values.transfer_to ?? '').replace(/[\s()-]/g, '');
      if (tr && !/^\+[1-9]\d{6,14}$/.test(tr)) return fail('Enter the transfer number in international format, e.g. +15551234567.', 200, { field: 'transferTo' });
      values.transfer_to = tr;
    }

    /* A slug has to be unique across the install — a submission arrives with
       nothing else to say whose form it is. Suffixed rather than refused, the
       same way the shop's collections do it. */
    if (spec.slugCol) {
      let slug = cleanSlug(values[spec.slugCol] || values.name);
      if (!slug) return fail('That name cannot be turned into a web address.');
      const clash = await env.DB.prepare(`SELECT id FROM ${spec.table} WHERE ${spec.slugCol} = ? AND id != ?`)
        .bind(slug, id).first();
      if (clash) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
      values[spec.slugCol] = slug;
    }

    const cols = Object.keys(values);
    if (existing) {
      await env.DB.prepare(
        `UPDATE ${spec.table} SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND account_id = ?`,
      ).bind(...cols.map(c => values[c]), now, id, accountId).run();
    } else {
      const extra = what === 'widget' ? ', public_key' : '';
      const extraVal = what === 'widget' ? [publicKey()] : [];
      await env.DB.prepare(
        `INSERT INTO ${spec.table} (id, account_id, ${cols.join(', ')}${extra}, created_at, updated_at)
         VALUES (?,?,${cols.map(() => '?').join(',')}${extra ? ',?' : ''},?,?)`,
      ).bind(id, accountId, ...cols.map(c => values[c]), ...extraVal, now, now).run();
    }

    const saved = await env.DB.prepare(`SELECT * FROM ${spec.table} WHERE id = ? AND account_id = ?`)
      .bind(id, accountId).first();
    return json({ success: true, id, item: saved });
  }

  if (act.startsWith('delete_')) {
    const what = act.slice(7);
    const spec = saveable[what];
    if (!spec) return fail('Unknown record type.', 400);
    await env.DB.prepare(`DELETE FROM ${spec.table} WHERE id = ? AND account_id = ?`)
      .bind(s(d.id, 80), accountId).run();
    /* Its photo goes with it; left behind it would still answer at its address. */
    if (what === 'widget') {
      await env.DB.prepare('DELETE FROM crm_widget_avatars WHERE widget_id = ? AND account_id = ?')
        .bind(s(d.id, 80), accountId).run();
    }
    return json({ success: true });
  }

  /*
   * The photo on a widget. Its own action rather than a field of save_widget:
   * the picture is checked by its bytes and stored apart from the row
   * (lib/widgetAvatar.ts), and a widget saved from a form that never showed
   * the picture must not lose it.
   */
  if (act === 'widget_avatar') {
    const id = s(d.id, 80);
    const w = await env.DB.prepare('SELECT id FROM crm_widgets WHERE id = ? AND account_id = ?')
      .bind(id, accountId).first();
    if (!w) return fail('Save the widget first, then add a photo.', 404, { field: 'agentAvatar' });
    if (!d.image) {
      await clearAvatar(env, accountId, id);
      return json({ success: true, key: '' });
    }
    const r = await saveAvatar(env, accountId, id, d.image);
    if (!r.ok) return fail(r.message, 422, { field: 'agentAvatar' });
    return json({ success: true, key: r.key });
  }

  /* ── Submissions ──────────────────────────────────────────────────────── */
  if (act === 'submissions') {
    const { results } = await env.DB.prepare(
      `SELECT sub.id, sub.form_id AS formId, sub.answers, sub.context, sub.status, sub.created_at AS createdAt,
              sub.ai_summary AS aiSummary, sub.ai_intent AS aiIntent, sub.ai_quality AS aiQuality,
              f.name AS formName, p.name AS personName, p.email AS personEmail
       FROM crm_form_submissions sub
       LEFT JOIN crm_forms f ON f.id = sub.form_id AND f.account_id = sub.account_id
       LEFT JOIN crm_engage_people p ON p.id = sub.person_id AND p.account_id = sub.account_id
       WHERE sub.account_id = ? ORDER BY sub.created_at DESC LIMIT 300`,
    ).bind(accountId).all();
    return json({ success: true, submissions: results ?? [] });
  }

  /* ── People captured from public channels ─────────────────────────────── */
  /*
   * The merge the whole design turns on. The browser asks for anything it has
   * not seen, writes it into `crm_contacts` itself, and tells us which CRM id it
   * used. Nothing here ever writes the contacts blob, so a public capture and an
   * owner with the app open cannot overwrite one another.
   */
  if (act === 'unmerged_people') {
    const { results } = await env.DB.prepare(
      `SELECT id, email, phone, name, company, source, context, created_at AS createdAt
       FROM crm_engage_people WHERE account_id = ? AND crm_id = '' ORDER BY created_at ASC LIMIT 200`,
    ).bind(accountId).all();
    return json({ success: true, people: results ?? [] });
  }

  if (act === 'mark_merged') {
    const pairs = Array.isArray(d.record?.pairs) ? d.record.pairs as { id: string; crmId: string }[] : [];
    for (const pair of pairs.slice(0, 200)) {
      await env.DB.prepare(
        "UPDATE crm_engage_people SET crm_id = ?, merged_at = ? WHERE id = ? AND account_id = ? AND crm_id = ''",
      ).bind(s(pair.crmId, 80), now, s(pair.id, 80), accountId).run();

      /*
       * Point any automation already running at the real contact.
       *
       * A form submission enrols somebody the instant it arrives, which is
       * before the CRM contact exists — the contact list is the browser's
       * document and nothing has written to it yet. So a run starts holding the
       * *engagement* person's id and the name and address it was given.
       *
       * This is the moment a CRM contact exists. From here the run finds the
       * full record, so a condition on a tag or a field the customer has since
       * edited reads the real thing rather than the snapshot taken at capture.
       */
      await env.DB.prepare(
        'UPDATE crm_automation_runs SET contact_id = ?, updated_at = ? WHERE account_id = ? AND contact_id = ?',
      ).bind(s(pair.crmId, 80), now, accountId, s(pair.id, 80)).run();

      /* And anything the engine has already asked to be changed on that person.
         A tag added by an automation thirty seconds after the form was sent is
         recorded against the engagement id, because that is the only id that
         existed. Without this line it would be addressed to a contact the
         browser has never heard of and would sit unapplied for ever. */
      await env.DB.prepare(
        'UPDATE crm_contact_changes SET contact_id = ? WHERE account_id = ? AND contact_id = ? AND applied_at IS NULL',
      ).bind(s(pair.crmId, 80), accountId, s(pair.id, 80)).run();
    }
    return json({ success: true, merged: pairs.length });
  }

  /* ── Voice ────────────────────────────────────────────────────────────── */
  /*
   * Asked of the server rather than hardcoded on the screen. Whether voice can
   * work is a property of the deployment, not of the browser looking at it — so
   * the day a provider is added, every tenant's screen stops saying it cannot.
   */
  if (act === 'voice_status') {
    return json({ success: true, ...(await voiceStatus(env, accountId)) });
  }

  if (act === 'voice_sessions') {
    const { results } = await env.DB.prepare(
      `SELECT id, direction, from_number AS fromNumber, duration_s AS durationSeconds,
              ai_summary AS aiSummary, outcome, created_at AS createdAt
       FROM crm_voice_sessions WHERE account_id = ? ORDER BY created_at DESC LIMIT 200`,
    ).bind(accountId).all();
    return json({ success: true, sessions: results ?? [] });
  }

  if (act === 'set_submission') {
    const allowed = new Set(['new', 'seen', 'actioned', 'spam']);
    const status = allowed.has(s(d.status, 20)) ? s(d.status, 20) : 'seen';
    await env.DB.prepare('UPDATE crm_form_submissions SET status = ? WHERE id = ? AND account_id = ?')
      .bind(status, s(d.id, 80), accountId).run();
    return json({ success: true });
  }

  /* ── The delivery log ─────────────────────────────────────────────────── */
  /*
   * "Did Rita get the email?" — the one question the enrolment history could
   * never answer, because it lived inside a JSON blob that cannot be filtered.
   * Optional filters rather than one fixed view: the same rows answer "what did
   * this campaign send" and "what has this address ever been sent", and those
   * are the two ways anybody ever comes at it.
   */
  /* ── What the automations actually did ──────────────────────────────────
   *
   * The builder has always been able to draw one. Until the engine existed,
   * "enrolled: 0" was the only thing any screen could say about it, and it was
   * indistinguishable from an automation nobody had triggered yet and from one
   * that could never run at all. These two actions are what make the difference
   * visible.
   */
  /*
   * An event the *browser* saw, handed to the engine.
   *
   * Tags, deals and field changes all happen in the app, on records the app
   * owns. The Worker never sees them — so without this, "when a tag is added"
   * was a trigger the builder offered and nothing could ever fire, which is the
   * same class of bug as the missing engine itself.
   *
   * Authenticated and workspace-scoped, unlike the public path: only somebody
   * already inside a workspace can say something happened in it.
   */
  if (act === 'enrol_event') {
    const kind = s(d.record?.kind, 40);
    const contactId = s(d.record?.contactId, 80);
    if (!kind || !contactId) return fail('Which event, and for whom?', 400);
    const started = await enrolOnEvent(env, accountId, {
      kind,
      ref: s(d.record?.ref, 160),
      contactId,
      contactName: s(d.record?.contactName, 120),
      contactEmail: s(d.record?.contactEmail, 190),
      contactPhone: s(d.record?.contactPhone, 40),
    });
    return json({ success: true, started });
  }

  /* Named contacts into one chosen workflow (AI Prospecting's "Add to a workflow"). */
  if (act === 'enrol_contacts') {
    const automationId = s(d.automationId, 80);
    const people = (Array.isArray(d.contacts) ? d.contacts : []).slice(0, 200).map((c: Record<string, unknown>) => ({
      id: s(c?.id, 80), name: s(c?.name, 120), email: s(c?.email, 190), phone: s(c?.phone, 40),
    })).filter((c: { id: string }) => c.id);
    if (!automationId) return fail('Choose a workflow.', 200, { field: 'addto.workflow' });
    if (!people.length) return fail('Nobody to add.');
    const r = await enrolInto(env, accountId, automationId, people);
    if (!r.ok) return fail(r.error, 200, { field: 'addto.workflow' });
    return json({ success: true, started: r.started, already: r.already, name: r.name });
  }

  if (act === 'automation_runs') {
    const id = s(d.automationId, 80);
    const rows = id
      ? await env.DB.prepare(
          `SELECT id, automation_id AS automationId, automation_name AS automationName,
                  contact_id AS contactId, contact_name AS contactName, contact_email AS contactEmail,
                  node_id AS nodeId, due_at AS dueAt, status, detail,
                  trigger_kind AS triggerKind, trigger_ref AS triggerRef,
                  steps_taken AS stepsTaken, created_at AS createdAt, updated_at AS updatedAt
           FROM crm_automation_runs WHERE account_id = ? AND automation_id = ?
           ORDER BY updated_at DESC LIMIT 200`,
        ).bind(accountId, id).all()
      : await env.DB.prepare(
          `SELECT id, automation_id AS automationId, automation_name AS automationName,
                  contact_id AS contactId, contact_name AS contactName, contact_email AS contactEmail,
                  node_id AS nodeId, due_at AS dueAt, status, detail,
                  trigger_kind AS triggerKind, trigger_ref AS triggerRef,
                  steps_taken AS stepsTaken, created_at AS createdAt, updated_at AS updatedAt
           FROM crm_automation_runs WHERE account_id = ?
           ORDER BY updated_at DESC LIMIT 200`,
        ).bind(accountId).all();

    /* Counted in the database rather than from the page of rows above, so a
       workspace with three hundred runs does not read "200 active". */
    const { results: totals } = await env.DB.prepare(
      id
        ? 'SELECT status, COUNT(*) AS n FROM crm_automation_runs WHERE account_id = ? AND automation_id = ? GROUP BY status'
        : 'SELECT status, COUNT(*) AS n FROM crm_automation_runs WHERE account_id = ? GROUP BY status',
    ).bind(...(id ? [accountId, id] : [accountId])).all();

    return json({ success: true, runs: rows.results ?? [], totals: totals ?? [] });
  }

  if (act === 'automation_log') {
    const runId = s(d.runId, 80);
    if (!runId) return fail('Which run?', 400);
    /* Scoped by account as well as by run id: a run id from another workspace
       must read as empty rather than as somebody else's history. */
    const { results } = await env.DB.prepare(
      `SELECT id, node_id AS nodeId, node_type AS nodeType, status, detail, created_at AS createdAt
       FROM crm_automation_log WHERE account_id = ? AND run_id = ? ORDER BY created_at ASC LIMIT 400`,
    ).bind(accountId, runId).all();
    return json({ success: true, entries: results ?? [] });
  }

  /* ── Changes the engine wants made to a contact ──
   *
   * Read and then confirmed by the browser, which is the only writer of the
   * contact list. Exactly the shape `unmerged_people` / `mark_merged` already
   * take, for exactly the same reason. */
  if (act === 'pending_contact_changes') {
    const { results } = await env.DB.prepare(
      `SELECT id, contact_id AS contactId, kind, field, value, source, source_id AS sourceId, created_at AS createdAt
       FROM crm_contact_changes WHERE account_id = ? AND applied_at IS NULL
       ORDER BY created_at ASC LIMIT 300`,
    ).bind(accountId).all();
    return json({ success: true, changes: results ?? [] });
  }

  if (act === 'mark_changes_applied') {
    const ids = Array.isArray(d.record?.ids) ? d.record.ids as string[] : [];
    for (const id of ids.slice(0, 300)) {
      /* `applied_at IS NULL` in the WHERE, so replaying a batch is harmless —
         the same guarantee `mark_merged` gives, and the reason both are safe to
         call on a timer. */
      await env.DB.prepare(
        'UPDATE crm_contact_changes SET applied_at = ? WHERE id = ? AND account_id = ? AND applied_at IS NULL',
      ).bind(now, s(id, 80), accountId).run();
    }
    return json({ success: true, applied: ids.length });
  }

  if (act === 'delivery_log') {
    const sourceId = s(d.id, 80);
    const who = s(d.assignedTo, 200);   // reused as the recipient filter
    const where: string[] = ['account_id = ?'];
    const bind: (string | number)[] = [accountId];
    if (sourceId) { where.push('source_id = ?'); bind.push(sourceId); }
    if (who) { where.push('recipient = ?'); bind.push(who.toLowerCase()); }
    if (s(d.status, 20)) { where.push('status = ?'); bind.push(s(d.status, 20)); }
    /* The SMS tab's log shows texts only, the mailbox tab's emails only (live test, 2026-12-14: the SMS tab listed email sends). */
    const channel = s((d as { channel?: unknown }).channel, 10);
    if (channel === 'sms' || channel === 'email') { where.push('channel = ?'); bind.push(channel); }

    const { results } = await env.DB.prepare(
      `SELECT id, channel, source, source_id AS sourceId, source_name AS sourceName,
              step_index AS stepIndex, contact_id AS contactId, recipient, subject,
              status, detail, sent_from AS sentFrom, created_at AS createdAt
       FROM crm_delivery_log WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC LIMIT 500`,
    ).bind(...bind).all();

    const totals = await env.DB.prepare(
      `SELECT status, count(*) AS n FROM crm_delivery_log WHERE account_id = ? GROUP BY status`,
    ).bind(accountId).all<{ status: string; n: number }>();

    return json({ success: true, entries: results ?? [], totals: totals.results ?? [] });
  }

  /* ── Live help: watching somebody's screen ───────────────────────────── */
  /*
   * The answering side. A request arrives from a widget (engage.ts); whoever
   * joins first writes the answer, and from then on the two browsers talk
   * directly. Everything is scoped to the checked workspace like the rest of
   * this route, and the share key and descriptions never leave it except to
   * the one person joining.
   */
  if (act === 'live_sessions') {
    await sweepLive(env, accountId);
    const { results } = await env.DB.prepare(
      `SELECT id, name, email, topic, page_url AS pageUrl, verified_email AS verifiedEmail,
              verified_account AS verifiedAccount, status, ended_reason AS endedReason,
              sharer_state AS sharerState, agent_email AS agentEmail, agent_name AS agentName,
              meet_url AS meetUrl, (offer != '') AS ready, kind,
              created_at AS createdAt, joined_at AS joinedAt, ended_at AS endedAt
       FROM crm_live_sessions WHERE account_id = ? ORDER BY created_at DESC LIMIT 60`,
    ).bind(accountId).all();
    const { results: widgets } = await env.DB.prepare(
      "SELECT features FROM crm_widgets WHERE account_id = ? AND status = 'live'",
    ).bind(accountId).all<{ features: string }>();
    const meet = await env.DB.prepare(
      "SELECT 1 AS ok FROM crm_calendar_connections WHERE account_id = ? AND status = 'connected' LIMIT 1",
    ).bind(accountId).first();
    return json({
      success: true, sessions: results ?? [],
      /* Said rather than implied by an empty list: "nobody has asked" and
         "nobody can ask" are different, and only one is fixed on this screen. */
      enabled: (widgets ?? []).some(w => offers(w.features, 'screen') || offers(w.features, 'voice')),
      screen: (widgets ?? []).some(w => offers(w.features, 'screen')),
      voice: (widgets ?? []).some(w => offers(w.features, 'voice')),
      relay: !!(env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN),
      meetReady: !!meet,
    });
  }

  /* The app-wide alert asks this from every open, visible tab — every few
     seconds when the workspace takes calls, because a call rings for barely a
     minute — so it is reads and nothing else: no sweep, and the one write
     (presence, for the widget's "online" dot) happens at most once a minute.
     A request whose page stopped asking is left out by its heartbeat rather
     than by closing it here, and a call that has rung out by its age. */
  if (act === 'live_waiting') {
    const cut = new Date(Date.now() - 3 * 60_000).toISOString();
    const { results: widgets } = await env.DB.prepare(
      "SELECT features, in_app AS inApp FROM crm_widgets WHERE account_id = ? AND status = 'live'",
    ).bind(accountId).all<{ features: string; inApp: number }>();
    const voice = (widgets ?? []).some(w => offers(w.features, 'voice'));
    const screen = (widgets ?? []).some(w => offers(w.features, 'screen'));
    /* The owner's help button (in_app) shows "online" in its chat, so the
       owner's own visible pages keep saying they are here — every thirty
       seconds, the same as a screen-share-only workspace. Only the install
       owner can be the house (a tenant's in_app is ignored by engage.ts). */
    const house = !!user && user.role === 'agency' && !user.accountId && (widgets ?? []).some(w => w.inApp && offers(w.features, 'chat'));
    if (!voice && !screen && !house) return json({ success: true, waiting: 0, calls: [], enabled: false, voice, screen });
    await markPresent(env, accountId);
    if (!voice && !screen) return json({ success: true, waiting: 0, calls: [], enabled: true, voice, screen });
    const row = await env.DB.prepare(
      "SELECT count(*) AS n FROM crm_live_sessions WHERE account_id = ? AND status = 'waiting' AND kind != 'voice' AND seen_at >= ?",
    ).bind(accountId, cut).first<{ n: number }>();
    const ringCut = new Date(Date.now() - RING_SECONDS * 1000).toISOString();
    const { results: calls } = voice ? await env.DB.prepare(
      `SELECT id, name, email, verified_email AS verifiedEmail, topic, (offer != '') AS ready, created_at AS createdAt
       FROM crm_live_sessions
       WHERE account_id = ? AND status = 'waiting' AND kind = 'voice' AND seen_at >= ? AND created_at >= ?
       ORDER BY created_at ASC LIMIT 5`,
    ).bind(accountId, cut, ringCut).all() : { results: [] };
    return json({ success: true, waiting: Number(row?.n ?? 0), calls: calls ?? [], enabled: true, voice, screen });
  }

  /* Not taking this call. Said to the caller at once (their page asks every
     two seconds while it rings) with a message and a ticket offered instead,
     rather than leaving them listening to a ring nobody will answer. */
  if (act === 'live_decline') {
    const res = await env.DB.prepare(
      `UPDATE crm_live_sessions SET status = 'ended', ended_reason = 'declined', ended_at = ?, updated_at = ?
       WHERE id = ? AND account_id = ? AND status = 'waiting' AND kind = 'voice'`,
    ).bind(now, now, s(d.id, 80), accountId).run();
    if (!res.meta.changes) return fail('That call has already been answered or has ended.', 409, { code: 'gone' });
    await recordEvent(env, accountId, {
      kind: 'live.declined', refId: s(d.id, 80), summary: `${user?.name || who} declined a call from the website`,
    });
    return json({ success: true });
  }

  if (act === 'live_session') {
    const row = await env.DB.prepare(
      `SELECT id, name, email, topic, status, offer, answer, agent_email AS agentEmail,
              sharer_state AS sharerState, meet_url AS meetUrl, ended_reason AS endedReason, kind
       FROM crm_live_sessions WHERE id = ? AND account_id = ?`,
    ).bind(s(d.id, 80), accountId).first<Record<string, string>>();
    if (!row) return fail('That session could not be found.', 404);
    /* The ICE servers are minted only for somebody about to join — a TURN
       credential is a small bill, and a list screen refreshing every few
       seconds would mint one each time. */
    const ice = row.status === 'waiting' && row.offer ? await iceServers(env) : { servers: [], relay: false };
    return json({ success: true, session: row, iceServers: ice.servers, relay: ice.relay });
  }

  if (act === 'live_answer') {
    const sdp = cleanSdp(d.sdp);
    if (!sdp) return fail('That connection description was not usable.', 422);
    /* First to join wins, in one statement. Two people pressing Join at once
       must not both believe they are connected while one of them is looking at
       nothing. A call that has rung out is not answerable even if no poll
       has closed it yet: its caller has been, or is about to be, told that
       nobody was free. */
    const ringCut = new Date(Date.now() - RING_SECONDS * 1000).toISOString();
    const res = await env.DB.prepare(
      `UPDATE crm_live_sessions
       SET answer = ?, status = 'live', agent_email = ?, agent_name = ?, joined_at = ?, updated_at = ?
       WHERE id = ? AND account_id = ? AND status = 'waiting' AND answer = '' AND offer != ''
         AND (kind != 'voice' OR created_at >= ?)`,
    ).bind(sdp, who, user?.name ?? '', now, now, s(d.id, 80), accountId, ringCut).run();
    if (!res.meta.changes) {
      return fail('Somebody else has joined this one already, or they have left.', 409, { code: 'taken' });
    }
    const k = await env.DB.prepare('SELECT kind FROM crm_live_sessions WHERE id = ? AND account_id = ?')
      .bind(s(d.id, 80), accountId).first<{ kind: string }>();
    await recordEvent(env, accountId, {
      kind: 'live.joined', refId: s(d.id, 80),
      summary: `${user?.name || who} ${k?.kind === 'voice' ? 'answered a call' : 'joined a screen share'}`,
    });
    return json({ success: true });
  }

  if (act === 'live_end') {
    await env.DB.prepare(
      `UPDATE crm_live_sessions SET status = 'ended', ended_reason = 'agent', ended_at = ?, updated_at = ?
       WHERE id = ? AND account_id = ? AND status != 'ended'`,
    ).bind(now, now, s(d.id, 80), accountId).run();
    return json({ success: true });
  }

  /*
   * The fallback: a Google Meet, made now, for this session.
   *
   * For the networks a direct connection cannot cross, and for anybody on a
   * phone — mobile browsers cannot share a screen from a web page, and the Meet
   * app can. Needs a connected calendar on this workspace; without one it says
   * so by name rather than handing back a link to nowhere.
   */
  if (act === 'live_meet') {
    const row = await env.DB.prepare(
      `SELECT id, name, email, verified_email AS verifiedEmail, topic, meet_url AS meetUrl, status
       FROM crm_live_sessions WHERE id = ? AND account_id = ?`,
    ).bind(s(d.id, 80), accountId).first<Record<string, string>>();
    if (!row) return fail('That session could not be found.', 404);
    if (row.meetUrl) return json({ success: true, meetUrl: row.meetUrl });
    if (row.status === 'ended') return fail('That session has ended.', 409);

    const conn = await env.DB.prepare(
      "SELECT owner_email AS ownerEmail FROM crm_calendar_connections WHERE account_id = ? AND status = 'connected' LIMIT 1",
    ).bind(accountId).first<{ ownerEmail: string }>();
    if (!conn) {
      return fail('No Google Calendar is connected on this workspace, so a Meet cannot be made. Connect one under Meetings.', 200, { code: 'no-calendar' });
    }

    /* UTC wall-clock with the zone named, the same contract the booking path
       uses; "now" is the same instant in every zone. */
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);
    const start = Date.now();
    const guest = row.verifiedEmail || row.email;
    const ev = await createEvent(env, accountId, {
      ownerEmail: conn.ownerEmail,
      summary: `Live help — ${row.name || guest || 'a customer'}`,
      description: row.topic || 'Screen-sharing support session.',
      startIso: iso(start), endIso: iso(start + 30 * 60_000), timezone: 'UTC',
      guestEmail: guest || undefined, guestName: row.name || undefined,
    });
    if (!ev.ok || !ev.data?.meetingUrl) {
      return fail(ev.error || 'Google made the event but gave it no Meet link.', 200, { code: 'meeting' });
    }
    await env.DB.prepare('UPDATE crm_live_sessions SET meet_url = ?, updated_at = ? WHERE id = ? AND account_id = ?')
      .bind(ev.data.meetingUrl, now, row.id, accountId).run();
    await recordEvent(env, accountId, {
      kind: 'meeting.created', refId: row.id,
      summary: `Google Meet made for ${row.name || guest || 'a live-help session'}`,
      detail: { meetingUrl: ev.data.meetingUrl },
    });
    return json({ success: true, meetUrl: ev.data.meetingUrl });
  }

  /* ── Settings ─────────────────────────────────────────────────────────── */
  if (act === 'settings') {
    const row = await env.DB.prepare('SELECT * FROM crm_engage_settings WHERE account_id = ?')
      .bind(accountId).first();
    return json({ success: true, settings: row ?? null });
  }

  if (act === 'save_settings') {
    const r = d.record ?? {};
    await env.DB.prepare(
      `INSERT INTO crm_engage_settings
       (account_id, business_name, support_email, logo_url, accent,
        notify_new_conversation, notify_new_ticket, notify_new_submission, notify_emails, retain_days, nudge_unread, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(account_id) DO UPDATE SET
         business_name=excluded.business_name, support_email=excluded.support_email,
         logo_url=excluded.logo_url, accent=excluded.accent,
         notify_new_conversation=excluded.notify_new_conversation,
         notify_new_ticket=excluded.notify_new_ticket,
         notify_new_submission=excluded.notify_new_submission,
         notify_emails=excluded.notify_emails, retain_days=excluded.retain_days,
         nudge_unread=excluded.nudge_unread, updated_at=excluded.updated_at`,
    ).bind(
      accountId, s(r.businessName, 160), s(r.supportEmail, 190), s(r.logoUrl, 400), s(r.accent, 20) || '#5b46e5',
      r.notifyNewConversation === false ? 0 : 1,
      r.notifyNewTicket === false ? 0 : 1,
      r.notifyNewSubmission === false ? 0 : 1,
      s(r.notifyEmails, 600), int(r.retainDays, 0, 3650),
      /* Unset stays unset (the default: on for the owner's own support only). */
      r.nudgeUnread === true ? 1 : r.nudgeUnread === false ? 0 : null, now,
    ).run();
    return json({ success: true });
  }

  return fail('Unknown action.', 400);
}
