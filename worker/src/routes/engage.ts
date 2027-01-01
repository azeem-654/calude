/**
 * The public face of the engagement platform.
 *
 * ── What makes this route different from every other one here ──
 *
 * Nothing that arrives is trusted and nobody is signed in. A form submission
 * comes from a page on somebody else's domain; a chat message comes from a
 * widget embedded on a site this install has never seen. So every assumption
 * the signed-in routes make has to be re-earned:
 *
 *  - **The tenant is never taken from the request.** It is resolved from a
 *    widget's `public_key` or a form's `slug`, both of which are unique across
 *    the install and map to exactly one workspace. A caller naming an
 *    `accountId` is ignored.
 *  - **A public key unlocks nothing but its own widget.** It is designed to sit
 *    in a browser. It cannot read contacts, cannot list conversations, and
 *    cannot reach another widget — so there is nothing to steal by reading the
 *    page source, which is where it will always be.
 *  - **A conversation is only readable with the key that created it.** The
 *    visitor key is random and returned once; without it a conversation id is
 *    an id and nothing more.
 *  - **Everything is rate limited per address**, because every endpoint here
 *    creates rows for anonymous callers.
 */
import { redactPhi } from '../lib/phiGuard';
import { alertFor, pushToWorkspace } from '../lib/push';
import { body, fail, json } from '../lib/http';
import { nowIso, userFromToken, type Env, type SessionUser } from '../lib/db';
import { rateLimit } from '../lib/rateLimit';
import { gate as contentGate } from '../lib/contentGate';
import {
  browseKnowledge, cleanEmail, guestKey, publicKey, recordEvent, rid, upsertPerson, nextTicketRef,
} from '../lib/engagement';
import { think, type AgentConfig, type Turn } from '../lib/agentBrain';
import { houseAgent, houseFacts, houseStyle } from '../lib/houseKnowledge';
import { runTool } from '../lib/agentTools';
import { enrolOnEvent } from '../lib/automationEngine';
import {
  cleanSdp, iceServers, isPresent, liveKind, offers, RING_SECONDS, SEEN_EVERY_MS, WAIT_MINUTES,
} from '../lib/liveHelp';
import { avatarUrl } from '../lib/widgetAvatar';
import { decodeImage, fileResponse, parseAttachments, storeChatFile } from '../lib/chatFiles';
import { fileProblemTicket, mailProblem, MAX_REPORT_TEXT, readPictures } from '../lib/problemReport';
import { openFix } from '../lib/problemFix';
import { checkLookupCode, issueLookupCode, ticketsFor } from '../lib/ticketLookup';
import { alertMailbox } from '../lib/aiHealth';
import { canSend, deliver, fromAddressOf } from '../lib/deliver';
import { loadMailbox } from './mailbox';

interface Req {
  action?: string;
  /* Identity of the surface being used. One of these, never an accountId. */
  widgetKey?: string;
  formSlug?: string;
  /* A conversation, proven by the key handed back when it was created. */
  conversationId?: string;
  visitorKey?: string;
  /** The poll's: the chat is open and visible, so what it returns is read. */
  seen?: boolean;
  ticketRef?: string;
  guestKey?: string;
  /* Report a problem: what went wrong, a screenshot and their own pictures
     as data URLs. Check ticket status: the six-digit code mailed to them. */
  description?: string;
  screenshot?: string;
  pictures?: unknown[];
  code?: string;
  /* Help articles: the search typed, or the article opened. A ticket's rating: 1–5 and a comment. */
  query?: string;
  articleId?: string;
  score?: number;
  comment?: string;

  message?: string;
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  subject?: string;
  answers?: Record<string, unknown>;
  context?: Record<string, unknown>;
  consent?: boolean;

  /* Live help. `token` is only ever the cookie placeholder, swapped for the
     real session by withCookieToken when — and only when — the widget is on
     this install's own origin. On anybody else's site it stays "cookie" and
     resolves to nobody. */
  token?: string;
  sessionId?: string;
  shareKey?: string;
  sdp?: string;
  state?: string;
  reason?: string;
  /* 'screen' (the default) or 'voice' — "Call us now", no screen. */
  kind?: string;

  /* Chat, live. `since` is the cursor the last poll handed back; `image` a
     picture as a data URL, with its drawn size as a layout hint only; `fileId`
     one picture to fetch back. */
  since?: string;
  image?: string;
  w?: number;
  h?: number;
  fileId?: string;
}

const MAX_BODY = 4000;

/* How far behind its cursor a poll looks again. Two writers can commit out of
   timestamp order by a few milliseconds; reading the last ten seconds twice
   and de-duplicating by id on the page costs nothing and never misses one. */
const OVERLAP_MS = 10_000;

/** A message as the visitor's side may see it — never the author's address. */
const publicMessage = (m: Record<string, unknown>) => ({
  id: String(m.id), role: String(m.role), body: String(m.body ?? ''), createdAt: String(m.createdAt ?? ''),
  attachments: parseAttachments(m.attachments).map(a => ({ id: a.id, w: a.w, h: a.h })),
});

/**
 * The visitor is now waiting for a person: stamped once, from the message
 * they are waiting on, so a second message does not reset the clock. Also the
 * "something changed" bump the business inbox polls for.
 */
async function waitForPerson(env: Env, convId: string, since: string, changedAt: string) {
  await env.DB.prepare(
    `UPDATE crm_conversations SET updated_at = ?, last_at = max(last_at, ?),
            needs_human_since = CASE WHEN needs_human_since = '' THEN ? ELSE needs_human_since END
     WHERE id = ?`,
  ).bind(changedAt, changedAt, since, convId).run();
}

/** The workspace behind a widget key, and the widget's own configuration. */
async function widgetFor(env: Env, key: string) {
  if (!/^[a-f0-9]{24,48}$/.test(key)) return null;
  return env.DB.prepare(
    `SELECT id, account_id AS accountId, agent_id AS agentId, allowed_hosts AS allowedHosts,
            title, subtitle, welcome, launcher, accent, position, offline_text AS offlineText,
            consent_text AS consentText, features, form_id AS formId, booking_slug AS bookingSlug,
            show_branding AS showBranding, status,
            agent_name AS agentName, agent_avatar_key AS agentAvatarKey
     FROM crm_widgets WHERE public_key = ?`,
  ).bind(key).first<Record<string, unknown>>();
}

/**
 * Is this page allowed to embed this widget?
 *
 * An empty list means anywhere, which is right while somebody is testing and
 * wrong once they are live — the configuration screen says so rather than this
 * silently tightening. When a list *is* set, a request with no Origin at all is
 * refused: that is a script calling the endpoint directly, not a browser.
 */
function hostAllowed(allowed: string, origin: string | null): boolean {
  const list = allowed.split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return true;
  if (!origin) return false;
  let host = '';
  try { host = new URL(origin).hostname.toLowerCase(); } catch { return false; }
  return list.some(h => host === h || host.endsWith(`.${h}`));
}

const cors = (origin: string | null) => ({
  /* The widget is meant to be embedded, so the browser has to be allowed to
     call this from another origin. It is safe because the key grants nothing
     beyond this widget, and every write is rate limited and content-gated. */
  'Access-Control-Allow-Origin': origin || '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

/**
 * The install owner's live widget marked `in_app` — the help button inside the
 * app — or '' when there is none. Also asked by the welcome a new account
 * finds (routes/customers.ts), which must not point at a button that is not there.
 */
export async function houseWidgetKey(env: Env): Promise<string> {
  const w = await env.DB.prepare(
    `SELECT public_key AS publicKey FROM crm_widgets
     WHERE in_app = 1 AND status = 'live' AND account_id IN (
       SELECT ws.account_id FROM crm_workspaces ws
       JOIN crm_users u ON u.email = ws.owner_email
       WHERE u.account_id IS NULL AND u.role = 'agency')
     ORDER BY updated_at DESC LIMIT 1`,
  ).first<{ publicKey: string }>().catch(() => null);
  return w?.publicKey ?? '';
}

/** The workspace of the house widget, for a report sent from inside the app. */
export async function houseWidgetAccount(env: Env): Promise<string> {
  const key = await houseWidgetKey(env);
  if (!key) return '';
  const w = await env.DB.prepare('SELECT account_id AS accountId FROM crm_widgets WHERE public_key = ?')
    .bind(key).first<{ accountId: string }>().catch(() => null);
  return w?.accountId ?? '';
}

export async function handleEngage(req: Request, env: Env): Promise<Response> {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });

  const d = await body<Req>(req);
  const act = String(d.action ?? '');
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';

  const withCors = (r: Response) => {
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(cors(origin))) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  };

  /* One budget for the whole public surface. Generous for a person using a chat
     window, nowhere near enough to fill a workspace's inbox with rubbish.

     Except the live-help poll, which has its own. A person waiting for support
     asks every few seconds and creates nothing by asking; charging that to the
     shared budget would lock them out of their own session in ten minutes. */
  /* The chat poll and a picture being fetched back are the same kind of
     thing — read-only, asked every few seconds by somebody mid-conversation —
     and get budgets of their own for the same reason. */
  /* What a page asks for just by loading — the widget's look, the help
     button's key, a form's fields, a ticket's status — writes nothing either.
     Charged to the shared 60 it ran out after ~30 page loads from one address:
     an office of testers behind one IP (AppSumo's, or a customer's staff) lost
     the help button, and a busy site its own embedded form, for ten minutes. */
  const READS = new Set(['widget', 'house', 'form', 'ticket_status', 'articles', 'article']);
  const limit = act === 'live_poll'
    ? await rateLimit(env, { what: 'engage-live', who: ip, max: 600, windowSeconds: 600 })
    : act === 'poll'
      ? await rateLimit(env, { what: 'engage-poll', who: ip, max: 600, windowSeconds: 600 })
      : act === 'file'
        ? await rateLimit(env, { what: 'engage-file', who: ip, max: 300, windowSeconds: 600 })
        : READS.has(act)
          ? await rateLimit(env, { what: 'engage-read', who: ip, max: 600, windowSeconds: 600 })
          : await rateLimit(env, { what: 'engage', who: ip, max: 60, windowSeconds: 600 });
  if (!limit.allowed) {
    return withCors(fail('Too many requests from this connection. Try again shortly.', 429));
  }

  /* ── The widget asks what it should look like ── */
  if (act === 'widget') {
    const w = await widgetFor(env, String(d.widgetKey ?? ''));
    if (!w || w.status !== 'live') {
      return withCors(fail('This chat is not available.', 404, { notFound: true }));
    }
    if (!hostAllowed(String(w.allowedHosts ?? ''), origin)) {
      return withCors(fail('This chat is not enabled for this website.', 403));
    }
    const agent = w.agentId
      ? await env.DB.prepare('SELECT name, greeting, avatar_url AS avatarUrl FROM crm_ai_agents WHERE id = ? AND status = \'live\'')
          .bind(String(w.agentId)).first<Record<string, unknown>>()
      : null;

    /* The business's own name, for "Azeem from Acme" — what they typed in
       Customer Engagement → Settings, or nothing; never guessed. */
    const biz = await env.DB.prepare('SELECT business_name AS name FROM crm_engage_settings WHERE account_id = ?')
      .bind(String(w.accountId)).first<{ name: string }>().catch(() => null);
    const live = offers(w.features, 'voice') || offers(w.features, 'screen');
    const isHouse = String(d.widgetKey ?? '') === await houseWidgetKey(env);

    return withCors(json({
      success: true,
      widget: {
        title: w.title, subtitle: w.subtitle, welcome: w.welcome, launcher: w.launcher,
        accent: w.accent, position: w.position, consentText: w.consentText,
        features: w.features, showBranding: w.showBranding,
        bookingSlug: w.bookingSlug, formId: w.formId,
        offlineText: w.offlineText,
        /* Who the visitor is talking to. The photo is an absolute address on
           this Worker because the page drawing it is somebody else's. */
        agentName: String(w.agentName ?? ''),
        agentAvatar: avatarUrl(new URL(req.url).origin, String(w.agentAvatarKey ?? '')),
        businessName: String(biz?.name ?? ''),
        /* A person at the business has a page open right now (lib/liveHelp.ts
           markPresent). Only known for a widget offering a call or a screen
           share — that check is what writes it — so for any other widget it
           is null, "not known", and the widget claims nothing either way —
           except the owner's own help button, whose owner's signed-in pages
           write it too (engagement.ts live_waiting). */
        online: live || isHouse ? await isPresent(env, String(w.accountId)) : null,
        /* The owner's help button paces its chat like a conversation (the
           owner's request, 2026-11-08): ticks for sent, received and read,
           a typing indicator and replies that take as long as a person's
           would. A customer's widget keeps answering as fast as it can. */
        natural: isHouse,
        /* How many published help articles there are, so the widget offers
           "Search help articles" only when there is something to find. */
        articles: Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_kb_articles WHERE account_id = ? AND status = 'published'")
          .bind(String(w.accountId)).first<{ n: number }>().catch(() => null))?.n ?? 0),
      },
      /* Named rather than assumed: a widget with no live agent can still take a
         ticket, and saying so beats a chat box that answers nothing. */
      agent: agent ? { name: agent.name, greeting: agent.greeting, avatarUrl: agent.avatarUrl }
        /* The owner's help button answers with the built-in assistant (houseKnowledge.ts) when no agent is attached. */
        /* …which is Protron, with its own face (public/protron.svg) and greeting. */
        : isHouse ? { name: houseAgent(env).name, greeting: houseAgent(env).greeting, avatarUrl: `${new URL(req.url).origin}/protron.svg` } : null,
    }));
  }

  /* ── Which widget is the help button inside this app ──
     The install owner's, and only theirs: the round button in the corner of
     Protected Central is Protected Central answering its own customers, with
     the same widget any customer puts on their own site. A tenant ticking the
     same box on their workspace changes nothing here. Answers with a key that
     is public anyway, or with nothing. */
  if (act === 'house') {
    return withCors(json({ success: true, widgetKey: await houseWidgetKey(env) }));
  }

  /* ── Help articles ──
     The widget's workspace's published knowledge articles (Customer
     Engagement → Knowledge): searched as the visitor types, then opened one at
     a time. Drafts never; another workspace's never — the widget key names the
     workspace and nothing in the request can change it. Shown as text. */
  if (act === 'articles' || act === 'article') {
    const w = await widgetFor(env, String(d.widgetKey ?? ''));
    if (!w || w.status !== 'live') return withCors(fail('Help is not available here.', 404));
    if (!hostAllowed(String(w.allowedHosts ?? ''), origin)) return withCors(fail('This is not enabled for this website.', 403));
    const accountId = String(w.accountId);
    if (act === 'articles') {
      const q = String(d.query ?? '').trim().slice(0, 200);
      return withCors(json({ success: true, query: q, articles: await browseKnowledge(env, accountId, q, 8) }));
    }
    const a = await env.DB.prepare(
      `SELECT id, title, body, kind, source_url AS sourceUrl, updated_at AS updatedAt FROM crm_kb_articles
       WHERE id = ? AND account_id = ? AND status = 'published'`,
    ).bind(String(d.articleId ?? '').slice(0, 80), accountId).first<Record<string, unknown>>();
    if (!a) return withCors(fail('That article is not available any more.', 404));
    /* Only a web address may be offered as a link: it lands on a stranger's page. */
    if (!/^https:\/\//i.test(String(a.sourceUrl ?? ''))) a.sourceUrl = '';
    return withCors(json({ success: true, article: a }));
  }

  /* ── How did we do? ──
     The customer's rating of a resolved ticket, proved the way they reached
     it: the reference and its key (ticket_status), or — for the list by email
     (my_tickets), which never hands out keys — the same proof as that list:
     the signed-in session's address, or the address and its mailed code, and
     the ticket must be that address's at this widget's workspace. 1–5 and a
     comment, changeable; only once resolved or closed — a rating of work not
     finished says nothing. */
  if (act === 'rate_ticket') {
    const ref = String(d.ticketRef ?? '').trim().toUpperCase().slice(0, 20);
    const key = String(d.guestKey ?? '');
    const score = Math.round(Number(d.score));
    const same = 'We could not find that ticket.';
    if (!ref) return withCors(fail(same, 200, { code: 'no-match' }));
    if (!(score >= 1 && score <= 5)) return withCors(fail('Choose from 1 to 5.', 200, { field: 'csat.score' }));
    type T = { id: string; account_id: string; status: string; reference: string };
    let t: T | null = null;
    if (key) {
      t = await env.DB.prepare('SELECT id, account_id, status, reference FROM crm_tickets WHERE reference = ? AND guest_key = ?').bind(ref, key).first<T>();
    } else {
      const w = await widgetFor(env, String(d.widgetKey ?? ''));
      if (!w || w.status !== 'live' || !hostAllowed(String(w.allowedHosts ?? ''), origin)) return withCors(fail(same, 200, { code: 'no-match' }));
      const accountId = String(w.accountId);
      let email = (await signedIn(env, d.token))?.email?.toLowerCase() ?? '';
      if (!email) {
        email = cleanEmail(d.email);
        if (!email || await checkLookupCode(env, accountId, email, String(d.code ?? '').trim()) !== 'ok') return withCors(fail('Check your tickets again to rate one — the code has expired.', 200, { code: 'need_code' }));
      }
      t = await env.DB.prepare(
        `SELECT t.id, t.account_id, t.status, t.reference FROM crm_tickets t
         JOIN crm_engage_people p ON p.id = t.person_id AND p.account_id = t.account_id
         WHERE t.account_id = ? AND t.reference = ? AND p.email = ?`,
      ).bind(accountId, ref, email).first<T>();
    }
    if (!t) return withCors(fail(same, 200, { code: 'no-match' }));
    if (t.status !== 'resolved' && t.status !== 'closed') return withCors(fail('You can rate this once it is resolved.', 200, { field: 'csat.score' }));
    const comment = redactPhi(String(d.comment ?? '').trim().slice(0, 1000)).text;
    if (comment) {
      const g = await contentGate(env, t.account_id, 'form', comment);
      if (!g.ok) return withCors(fail(g.message, 422, { code: 'blocked', field: 'csat.comment' }));
    }
    const now = nowIso();
    await env.DB.prepare('UPDATE crm_tickets SET csat_score = ?, csat_comment = ?, csat_at = ? WHERE id = ?').bind(score, comment, now, t.id).run();
    await recordEvent(env, t.account_id, { kind: 'ticket.rated', refId: t.id, summary: `${t.reference}: rated ${score}/5${comment ? ` — ${comment.slice(0, 120)}` : ''}` });
    return withCors(json({ success: true, csatScore: score, csatComment: comment, csatAt: now }));
  }

  /* ── Start a conversation ── */
  if (act === 'start') {
    const w = await widgetFor(env, String(d.widgetKey ?? ''));
    if (!w || w.status !== 'live') return withCors(fail('This chat is not available.', 404));
    if (!hostAllowed(String(w.allowedHosts ?? ''), origin)) {
      return withCors(fail('This chat is not enabled for this website.', 403));
    }

    const accountId = String(w.accountId);
    const key = publicKey();
    const id = rid('conv');
    const now = nowIso();

    await env.DB.prepare(
      `INSERT INTO crm_conversations
       (id, account_id, channel, status, handled_by, page_url, widget_id, visitor_key, last_at, created_at, updated_at)
       VALUES (?,?, 'chat', 'open', 'ai', ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id, accountId, String(d.context?.page ?? '').slice(0, 400), String(w.id), key, now, now, now,
    ).run();

    await recordEvent(env, accountId, {
      kind: 'conversation.created', refId: id, summary: 'A visitor opened the chat',
      detail: { page: d.context?.page ?? '' },
    });

    return withCors(json({ success: true, conversationId: id, visitorKey: key }));
  }

  /* ── Say something ── */
  if (act === 'send') {
    const conv = await env.DB.prepare(
      `SELECT id, account_id AS accountId, handled_by AS handledBy, person_id AS personId,
              widget_id AS widgetId, status, visitor_key AS visitorKey
       FROM crm_conversations WHERE id = ?`,
    ).bind(String(d.conversationId ?? '')).first<Record<string, unknown>>();

    /* One message for "no such conversation" and "wrong key". Telling them apart
       would turn an id into a way of asking whether somebody else's chat exists.
       A conversation with no key is never the widget's — a direct thread with
       one of the owner's customers (routes/supportDesk.ts) has none — so an
       empty key matching an empty key is a refusal, here and below. */
    if (!conv || !conv.visitorKey || String(conv.visitorKey) !== String(d.visitorKey ?? '')) {
      return withCors(fail('That conversation could not be found.', 404));
    }
    if (conv.status === 'closed') return withCors(fail('This conversation has been closed.', 409));

    const accountId = String(conv.accountId);
    /* Redacted rather than refused: a website visitor may not know why a
       box would say no, and what they typed would otherwise be kept and
       read by the AI agent, neither of which is covered by a business
       associate agreement. The message they see back is the redacted one. */
    const text = redactPhi(String(d.message ?? '').trim().slice(0, MAX_BODY)).text;
    if (!text) return withCors(fail('Type a message first.'));

    /* The same gate every other entry point in this app goes through. A public
       chat box is the most exposed text field the product has. */
    const verdict = await contentGate(env, accountId, 'chat', text);
    if (!verdict.ok) {
      return withCors(fail(verdict.message, 422, { code: 'blocked' }));
    }

    const now = nowIso();
    /* Handed back with its id, so the page can tell this message from the
       same one arriving again on its next poll. */
    const mine = { id: rid('msg'), role: 'visitor', body: text, createdAt: now, attachments: [] };
    await env.DB.prepare(
      `INSERT INTO crm_conversation_messages (id, conversation_id, account_id, role, body, created_at)
       VALUES (?,?,?, 'visitor', ?, ?)`,
    ).bind(mine.id, String(conv.id), accountId, text, now).run();
    /* With a person on the thread, writing to it is waiting for them. */
    await env.DB.prepare(
      `UPDATE crm_conversations SET last_at = ?, updated_at = ?, last_visitor_at = ?,
              needs_human_since = CASE WHEN handled_by != 'ai' AND needs_human_since = '' THEN ? ELSE needs_human_since END
       WHERE id = ?`,
    ).bind(now, now, now, now, String(conv.id)).run();

    /* A human has taken over: the AI stays out of it entirely. This is the whole
       of section 54 — an agent who has picked up a conversation is not competing
       with a bot for the next word. */
    if (conv.handledBy !== 'ai') {
      /* …and the person is told on their phone — once every two minutes per
         conversation, so a visitor typing five lines is one buzz, not five. */
      const quiet = await rateLimit(env, { what: 'push-chat', who: String(conv.id), max: 1, windowSeconds: 120 }).catch(() => ({ allowed: false }));
      if (quiet.allowed) {
        const alert = alertFor('chat.message', String(conv.id), text.slice(0, 160));
        if (alert) await Promise.race([pushToWorkspace(env, accountId, alert).catch(() => null), new Promise(r => setTimeout(r, 4000))]);
      }
      return withCors(json({ success: true, handedOver: true, message: mine, messages: [] }));
    }

    const widget = await env.DB.prepare('SELECT agent_id AS agentId, public_key AS publicKey, in_app AS inApp FROM crm_widgets WHERE id = ?')
      .bind(String(conv.widgetId)).first<{ agentId: string; publicKey: string; inApp: number }>();
    /* The owner's own help button (the house widget) answers about Protected
       Central itself: with the owner's agent if one is attached, otherwise the
       built-in one, and either way with the product facts (houseKnowledge.ts).
       A customer's widget is never given them. */
    const house = !!widget?.inApp && !!widget.publicKey && widget.publicKey === await houseWidgetKey(env);
    const own = widget?.agentId
      ? await env.DB.prepare('SELECT * FROM crm_ai_agents WHERE id = ? AND account_id = ?')
          .bind(widget.agentId, accountId).first<AgentConfig>()
      : null;
    const cfg = own ?? (house ? houseAgent(env) : null);

    if (!cfg) {
      /* No agent configured. Said plainly rather than left as a chat box that
         never answers — and the conversation is still in the inbox, so a human
         can pick it up. */
      const said = 'Thanks — a colleague will pick this up. Leave your email and we will come back to you.';
      const sys = { id: rid('msg'), role: 'system', body: said, createdAt: nowIso(), attachments: [] };
      await env.DB.prepare(
        `INSERT INTO crm_conversation_messages (id, conversation_id, account_id, role, body, created_at)
         VALUES (?,?,?, 'system', ?, ?)`,
      ).bind(sys.id, String(conv.id), accountId, said, sys.createdAt).run();
      await waitForPerson(env, String(conv.id), now, sys.createdAt);
      return withCors(json({ success: true, message: mine, messages: [sys] }));
    }

    /* A picture with no words is left out: the assistant cannot see it, and an
       empty turn is something a model answers with nonsense or refuses. */
    const { results: history } = await env.DB.prepare(
      `SELECT role, body FROM crm_conversation_messages
       WHERE conversation_id = ? AND internal = 0 AND body != '' ORDER BY created_at ASC LIMIT 40`,
    ).bind(String(conv.id)).all<Turn>();

    const out = house
      ? await think(env, accountId, cfg, history ?? [], await houseFacts(env), { module: 'house-support', temperature: 0.7, style: houseStyle(env) })
      : await think(env, accountId, cfg, history ?? [], '');

    /* What the AI says goes through the same gate as what the visitor said. It
       is writing in somebody else's brand voice on somebody else's website. */
    const aiGate = await contentGate(env, accountId, 'chat', out.reply);
    const safe = aiGate.ok ? out.reply : (cfg.fallback || 'Let me put you through to a colleague.');

    const aiMsg = { id: rid('msg'), role: 'ai', body: safe, createdAt: nowIso(), attachments: [] };
    await env.DB.prepare(
      `INSERT INTO crm_conversation_messages (id, conversation_id, account_id, role, body, sources, created_at)
       VALUES (?,?,?, 'ai', ?, ?, ?)`,
    ).bind(aiMsg.id, String(conv.id), accountId, safe, JSON.stringify(out.sources), aiMsg.createdAt).run();
    /* An assistant that could not think, or asked for a person, has left the
       visitor waiting for one — counted from their message, not from the
       apology. Otherwise the reply is only a change the inbox should see. */
    if (out.needsHuman || out.unavailable) await waitForPerson(env, String(conv.id), now, aiMsg.createdAt);
    else {
      await env.DB.prepare('UPDATE crm_conversations SET updated_at = ?, last_at = max(last_at, ?) WHERE id = ?')
        .bind(aiMsg.createdAt, aiMsg.createdAt, String(conv.id)).run();
    }

    if (out.intent) {
      await env.DB.prepare('UPDATE crm_conversations SET intent = ? WHERE id = ?')
        .bind(out.intent, String(conv.id)).run();
    }

    /* The tool runs *after* the words are stored, so a tool that fails still
       leaves a conversation that reads correctly. */
    let toolResult: unknown = null;
    if (out.tool) {
      toolResult = await runTool(env, {
        accountId, conversationId: String(conv.id), personId: String(conv.personId ?? ''),
        name: out.tool.name, args: out.tool.args,
      });
    }

    if (out.needsHuman) {
      await env.DB.prepare(
        "UPDATE crm_conversations SET status = 'open', ai_summary = ? WHERE id = ?",
      ).bind(safe.slice(0, 400), String(conv.id)).run();
      await recordEvent(env, accountId, {
        kind: 'conversation.escalated', refId: String(conv.id),
        summary: 'The assistant asked for a person',
      });
    }

    return withCors(json({
      success: true,
      message: mine,
      messages: [{ ...aiMsg, sources: out.sources }],
      tool: toolResult,
      /* Reported, not hidden: a chat that has quietly stopped thinking should
         say so, and the widget offers the human instead. */
      degraded: out.unavailable ?? null,
    }));
  }

  /* ── Poll for what has been said since ──
   *
   * Asked every few seconds while the chat is open, so it is cheap: the
   * conversation row already says when it last changed, and a poll from after
   * that is answered without reading the thread at all. `cursor` is the
   * server's clock, never the page's — a visitor whose computer is an hour out
   * must still get replies. Without `since` it is the recent thread whole, for
   * a page reloaded mid-conversation. */
  if (act === 'poll') {
    const conv = await env.DB.prepare(
      `SELECT id, visitor_key AS visitorKey, handled_by AS handledBy, status, updated_at AS updatedAt
       FROM crm_conversations WHERE id = ?`,
    ).bind(String(d.conversationId ?? '')).first<Record<string, unknown>>();
    if (!conv || !conv.visitorKey || String(conv.visitorKey) !== String(d.visitorKey ?? '')) {
      return withCors(fail('That conversation could not be found.', 404));
    }
    const head = { success: true, cursor: nowIso(), handedOver: conv.handledBy !== 'ai', status: conv.status };
    /* The chat is open and in front of them: what has arrived is read. Only
       written when something is newer than the last mark, so a poll every
       three seconds is not a write every three seconds. The unread-reply
       reminder (lib/unreadNudge.ts) reads it. */
    if (d.seen === true) {
      await env.DB.prepare('UPDATE crm_conversations SET visitor_seen_at = ?1 WHERE id = ?2 AND visitor_seen_at < updated_at')
        .bind(head.cursor, String(conv.id)).run().catch(() => null);
    }
    const sinceMs = Date.parse(String(d.since ?? ''));
    if (Number.isFinite(sinceMs)) {
      const from = new Date(sinceMs - OVERLAP_MS).toISOString();
      if (String(conv.updatedAt) < from) return withCors(json({ ...head, messages: [] }));
      const { results } = await env.DB.prepare(
        `SELECT id, role, body, attachments, created_at AS createdAt FROM crm_conversation_messages
         WHERE conversation_id = ? AND internal = 0 AND created_at >= ? ORDER BY created_at ASC LIMIT 100`,
      ).bind(String(conv.id), from).all<Record<string, unknown>>();
      return withCors(json({ ...head, messages: (results ?? []).map(publicMessage) }));
    }
    const { results } = await env.DB.prepare(
      `SELECT * FROM (SELECT id, role, body, attachments, created_at AS createdAt FROM crm_conversation_messages
         WHERE conversation_id = ? AND internal = 0 ORDER BY created_at DESC LIMIT 200)
       ORDER BY createdAt ASC`,
    ).bind(String(conv.id)).all<Record<string, unknown>>();
    return withCors(json({ ...head, messages: (results ?? []).map(publicMessage) }));
  }

  /* ── A picture from the visitor — a screenshot, usually ──
   *
   * Its own action rather than a field on `send`, because it does not go to
   * the assistant: a model reading this thread cannot see the picture, and
   * answering "I can see the problem" about an image it never saw is the
   * confident nonsense this product refuses to ship. So a picture marks the
   * conversation as waiting for a person, whoever is answering it. */
  if (act === 'attach') {
    const conv = await env.DB.prepare(
      'SELECT id, account_id AS accountId, visitor_key AS visitorKey, status FROM crm_conversations WHERE id = ?',
    ).bind(String(d.conversationId ?? '')).first<Record<string, unknown>>();
    if (!conv || !conv.visitorKey || String(conv.visitorKey) !== String(d.visitorKey ?? '')) {
      return withCors(fail('That conversation could not be found.', 404));
    }
    if (conv.status === 'closed') return withCors(fail('This conversation has been closed.', 409));
    /* Per conversation as well as per address: each one is up to 1.5 MB in
       the database, and one chat is not a photo album. */
    const room = await rateLimit(env, { what: 'engage-attach', who: String(conv.id), max: 8, windowSeconds: 600 });
    if (!room.allowed) return withCors(fail('That is a lot of pictures at once — wait a few minutes before sending another.', 429));

    const img = decodeImage(d.image);
    if (!img.ok) return withCors(fail(img.message, img.code === 'too_large' ? 413 : 422, { code: img.code }));

    const accountId = String(conv.accountId);
    const caption = redactPhi(String(d.message ?? '').trim().slice(0, MAX_BODY)).text;
    if (caption) {
      const g = await contentGate(env, accountId, 'chat', caption);
      if (!g.ok) return withCors(fail(g.message, 422, { code: 'blocked' }));
    }
    const now = nowIso();
    const msgId = rid('msg');
    const a = await storeChatFile(env, {
      accountId, conversationId: String(conv.id), messageId: msgId, uploadedBy: 'visitor',
      bytes: img.bytes, mime: img.mime, w: d.w, h: d.h, now,
    });
    await env.DB.prepare(
      `INSERT INTO crm_conversation_messages (id, conversation_id, account_id, role, body, attachments, created_at)
       VALUES (?,?,?, 'visitor', ?, ?, ?)`,
    ).bind(msgId, String(conv.id), accountId, caption, JSON.stringify([a]), now).run();
    await env.DB.prepare('UPDATE crm_conversations SET last_visitor_at = ? WHERE id = ?').bind(now, String(conv.id)).run();
    await waitForPerson(env, String(conv.id), now, now);
    return withCors(json({
      success: true,
      message: publicMessage({ id: msgId, role: 'visitor', body: caption, attachments: JSON.stringify([a]), createdAt: now }),
    }));
  }

  /* ── One picture back, for the visitor's own thread ──
   * Only a file on a message the visitor could already read: in their
   * conversation, proved by its key, and never on an internal note. One
   * answer for every way of not matching, as for the conversation itself. */
  if (act === 'file') {
    const row = await env.DB.prepare(
      `SELECT f.bytes FROM crm_chat_files f
       JOIN crm_conversations c ON c.id = f.conversation_id AND c.account_id = f.account_id
       JOIN crm_conversation_messages m ON m.id = f.message_id AND m.conversation_id = f.conversation_id
       WHERE f.id = ? AND f.conversation_id = ? AND c.visitor_key = ? AND c.visitor_key != '' AND m.internal = 0`,
    ).bind(String(d.fileId ?? '').slice(0, 80), String(d.conversationId ?? '').slice(0, 80), String(d.visitorKey ?? ''))
      .first<{ bytes: unknown }>();
    const res = row ? fileResponse(row.bytes) : null;
    return withCors(res ?? fail('That picture could not be found.', 404));
  }

  /* ── Tell us who you are ── */
  if (act === 'identify') {
    const conv = await env.DB.prepare(
      'SELECT id, account_id AS accountId, visitor_key AS visitorKey FROM crm_conversations WHERE id = ?',
    ).bind(String(d.conversationId ?? '')).first<Record<string, unknown>>();
    if (!conv || !conv.visitorKey || String(conv.visitorKey) !== String(d.visitorKey ?? '')) {
      return withCors(fail('That conversation could not be found.', 404));
    }
    const accountId = String(conv.accountId);
    const person = await upsertPerson(env, accountId, {
      email: d.email, phone: d.phone, name: d.name, company: d.company,
      source: 'chat', sourceRef: String(conv.id), context: d.context,
    });
    await env.DB.prepare('UPDATE crm_conversations SET person_id = ?, updated_at = ? WHERE id = ?')
      .bind(person.id, nowIso(), String(conv.id)).run();
    await recordEvent(env, accountId, {
      kind: 'contact.captured', personId: person.id, refId: String(conv.id),
      summary: `${person.name || person.email || 'A visitor'} left their details in the chat`,
    });

    /* Somebody who leaves their details in the chat is a new contact, and "when
       a contact is created" is the trigger a customer reaches for to greet one.
       Same reasoning as the form above. */
    await enrolOnEvent(env, accountId, {
      kind: 'contact_created', contactId: person.id,
      contactName: person.name ?? '', contactEmail: person.email ?? '', contactPhone: person.phone ?? '',
    });
    return withCors(json({ success: true }));
  }

  /* ── The form a visitor fills in ── */
  if (act === 'form') {
    const slug = String(d.formSlug ?? '').slice(0, 60);
    const form = await env.DB.prepare(
      `SELECT id, account_id AS accountId, name, headline, blurb, fields, submit_label AS submitLabel,
              success_message AS successMessage, redirect_url AS redirectUrl, consent_text AS consentText, status
       FROM crm_forms WHERE slug = ?`,
    ).bind(slug).first<Record<string, unknown>>();
    if (!form || form.status !== 'live') {
      return withCors(fail('This form is not available.', 404, { notFound: true }));
    }
    /* The account id is deliberately not in this payload. The page rendering the
       form has no use for it, and it is the one value that would make the key
       worth stealing. */
    return withCors(json({
      success: true,
      form: {
        name: form.name, headline: form.headline, blurb: form.blurb, fields: form.fields,
        submitLabel: form.submitLabel, consentText: form.consentText,
      },
    }));
  }

  if (act === 'submit') {
    const slug = String(d.formSlug ?? '').slice(0, 60);
    const form = await env.DB.prepare(
      `SELECT id, account_id AS accountId, name, fields, create_person AS createPerson,
              success_message AS successMessage, redirect_url AS redirectUrl, consent_text AS consentText,
              notify_emails AS notifyEmails, status
       FROM crm_forms WHERE slug = ?`,
    ).bind(slug).first<Record<string, unknown>>();
    if (!form || form.status !== 'live') return withCors(fail('This form is not available.', 404));

    const accountId = String(form.accountId);

    /* Consent is refused rather than recorded as absent. A submission kept
       without the tick is a record nobody can lawfully act on, which is worse
       than not having it. Only a literal `true` counts — "yes", 1 and a
       missing field are all a box nobody ticked. A page that renders a form
       for a visitor (the website/funnel block, the form's own page) reads the
       wording from `form` and shows it beside a box tagged
       `data-field="consent"`, which is the field named here. */
    if (String(form.consentText ?? '').trim() && d.consent !== true) {
      return withCors(fail('Please tick the box to agree before sending.', 422, { code: 'consent', field: 'consent' }));
    }

    const answers: Record<string, string> = {};
    for (const [k, v] of Object.entries(d.answers ?? {})) {
      if (Object.keys(answers).length >= 40) break;
      answers[String(k).slice(0, 60)] = String(v ?? '').slice(0, 2000);
    }

    /* A required box is required here too, not only in the page's own check,
       and a submission with nothing in it is refused: it made a contact
       "New enquiry" with an open deal from an empty form (audit M14). */
    let defs: { key?: string; label?: string; required?: boolean }[] = [];
    try { defs = JSON.parse(String(form.fields ?? '[]')); } catch { defs = []; }
    const missing = (Array.isArray(defs) ? defs : []).find(f => f?.required && f.key && !String(answers[f.key] ?? '').trim());
    if (missing) return withCors(fail(`Please fill in ${String(missing.label || 'this box').slice(0, 60)}.`, 422, { code: 'required', field: String(missing.key) }));
    if (!Object.values(answers).some(v => v.trim())) {
      return withCors(fail('Please fill in the form before sending.', 422, { code: 'empty' }));
    }

    const joined = Object.values(answers).join(' \n');
    const gated = await contentGate(env, accountId, 'form', joined);
    if (!gated.ok) return withCors(fail(gated.message, 422, { code: 'blocked' }));

    const email = cleanEmail(answers.email ?? d.email);
    const now = nowIso();

    let personId = '';
    /* No way to reach them, no contact: the submission is still kept. */
    if (Number(form.createPerson ?? 1) === 1 && (email || String(answers.phone ?? '').trim())) {
      const person = await upsertPerson(env, accountId, {
        email, phone: answers.phone, name: answers.name, company: answers.company,
        source: 'form', sourceRef: String(form.id), context: d.context,
      });
      personId = person.id;
    }

    const subId = rid('sub');
    await env.DB.prepare(
      `INSERT INTO crm_form_submissions
       (id, form_id, account_id, person_id, answers, context, created_at)
       VALUES (?,?,?,?,?,?,?)`,
    ).bind(
      subId, String(form.id), accountId, personId,
      JSON.stringify(answers), JSON.stringify(d.context ?? {}).slice(0, 4000), now,
    ).run();

    await recordEvent(env, accountId, {
      kind: 'form.submitted', personId, refId: subId,
      summary: `${answers.name || email || 'Someone'} sent "${String(form.name)}"`,
      detail: { formId: form.id },
    });

    /*
     * Start any automation waiting on this form.
     *
     * Here rather than on the tick, because the most useful thing an automation
     * does is answer somebody in the moment they asked — and an event that has
     * to wait up to five minutes to be *noticed* cannot do that. The work still
     * happens on the tick; this only decides who is in it.
     *
     * `enrolOnEvent` never throws. A broken graph must not be the reason a
     * stranger's enquiry is refused.
     */
    if (personId) {
      await enrolOnEvent(env, accountId, {
        kind: 'form_submitted', ref: String(form.name ?? ''), refId: String(form.id ?? ''),
        contactId: personId, contactName: answers.name ?? '',
        contactEmail: email, contactPhone: answers.phone ?? '',
      });
    }

    return withCors(json({
      success: true,
      message: String(form.successMessage ?? '') || 'Thank you — we have got that.',
      redirect: String(form.redirectUrl ?? ''),
    }));
  }

  /* ── Raise a ticket from the widget ── */
  if (act === 'ticket') {
    const w = await widgetFor(env, String(d.widgetKey ?? ''));
    if (!w || w.status !== 'live') return withCors(fail('Support is not available here.', 404));
    if (!hostAllowed(String(w.allowedHosts ?? ''), origin)) {
      return withCors(fail('This is not enabled for this website.', 403));
    }
    const accountId = String(w.accountId);
    const email = cleanEmail(d.email) || (await signedIn(env, d.token))?.email || '';
    if (!email) return withCors(fail('Enter an email address so we can reply.'));
    const subject = redactPhi(String(d.subject ?? '').trim().slice(0, 200)).text;
    if (!subject) return withCors(fail('Say what it is about.'));

    /* A support ticket is an ordinary help-desk record, not a place for
       patient details — anything that looks like one is removed before it
       is stored (lib/phiGuard.ts). */
    const text = redactPhi(String(d.message ?? '').trim().slice(0, MAX_BODY)).text;
    const tGate = await contentGate(env, accountId, 'form', `${subject}\n${text}`);
    if (!tGate.ok) return withCors(fail(tGate.message, 422, { code: 'blocked' }));

    /* A signed-in customer of this install raising one from the app is who
       their session says, whatever the form was filled in with. */
    const me = await signedIn(env, d.token);
    const person = await upsertPerson(env, accountId, {
      email: me?.email || email, name: d.name || me?.name, phone: d.phone, source: 'ticket', context: d.context,
    });
    const reference = await nextTicketRef(env, accountId);
    const key = guestKey();
    const id = rid('tkt');
    const now = nowIso();

    await env.DB.prepare(
      `INSERT INTO crm_tickets
       (id, account_id, reference, person_id, conversation_id, subject, body, source, guest_key, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?, 'widget', ?,?,?)`,
    ).bind(
      id, accountId, reference, person.id, String(d.conversationId ?? ''), subject, text, key, now, now,
    ).run();

    await recordEvent(env, accountId, {
      kind: 'ticket.created', personId: person.id, refId: id,
      summary: `${reference}: ${subject}`,
    });

    /* The reference and the key together are what lets them come back to it
       without an account — the same bargain the booking engine makes. */
    return withCors(json({ success: true, reference, guestKey: key }));
  }

  /* ── Look a ticket up again ── */
  if (act === 'ticket_status') {
    const ref = String(d.ticketRef ?? '').trim().toUpperCase().slice(0, 20);
    const key = String(d.guestKey ?? '');
    const same = 'We could not find a ticket with that reference and key.';
    if (!ref || !key) return withCors(fail(same, 200, { code: 'no-match' }));

    const t = await env.DB.prepare(
      `SELECT id, reference, subject, status, priority, created_at AS createdAt, resolution,
              csat_score AS csatScore, csat_comment AS csatComment, guest_key AS guestKey
       FROM crm_tickets WHERE reference = ? AND guest_key = ?`,
    ).bind(ref, key).first<Record<string, unknown>>();
    if (!t) return withCors(fail(same, 200, { code: 'no-match' }));

    const { results } = await env.DB.prepare(
      `SELECT role, body, created_at AS createdAt FROM crm_ticket_messages
       WHERE ticket_id = ? AND internal = 0 ORDER BY created_at ASC LIMIT 100`,
    ).bind(String(t.id)).all();
    /* Opened, so every reply in it has been seen (lib/unreadNudge.ts). */
    await env.DB.prepare('UPDATE crm_tickets SET customer_seen_at = ? WHERE id = ?').bind(nowIso(), String(t.id)).run().catch(() => null);

    return withCors(json({ success: true, ticket: t, messages: results ?? [] }));
  }

  /* ── Report a problem / I'm stuck ──
     The widget's own form, for anybody — a visitor on the marketing site, a
     customer signed out. Signed in inside the app, the page's sheet (with a
     screenshot it takes itself) goes to /api/support-report.php instead.
     Always a ticket in this widget's workspace; on the owner's help button
     also the email to support@ (lib/problemReport.ts). */
  if (act === 'report') {
    const w = await widgetFor(env, String(d.widgetKey ?? ''));
    if (!w || w.status !== 'live') return withCors(fail('Support is not available here.', 404));
    if (!hostAllowed(String(w.allowedHosts ?? ''), origin)) return withCors(fail('This is not enabled for this website.', 403));
    if (!offers(w.features, 'ticket')) return withCors(fail('This help button does not take reports.', 403));
    const accountId = String(w.accountId);
    const me = await signedIn(env, d.token);
    const email = me?.email || cleanEmail(d.email);
    if (!email) return withCors(fail('Enter your email so we can reply.', 200, { field: 'report.email' }));
    const described = redactPhi(String(d.description ?? '').trim().slice(0, MAX_REPORT_TEXT)).text;
    if (described.length < 5) return withCors(fail('Say what went wrong, or where you are stuck, in a sentence or two.', 200, { field: 'report.description' }));
    const read = readPictures(d.screenshot, d.pictures);
    if (!read.ok) return withCors(fail(read.message, 200, { field: read.field ?? 'report.pictures' }));
    const rGate = await contentGate(env, accountId, 'form', described);
    if (!rGate.ok) return withCors(fail(rGate.message, 422, { code: 'blocked' }));
    const perPerson = await rateLimit(env, { what: 'engage-report', who: `${accountId}|${email}`, max: 5, windowSeconds: 3600 });
    if (!perPerson.allowed) return withCors(fail('That is five reports this hour — please wait a little, or use Live chat.', 429));

    const page = String(d.context?.page ?? '').slice(0, 400);
    const name = String(d.name ?? '').trim().slice(0, 120) || me?.name || '';
    const filed = await fileProblemTicket(env, accountId, {
      email, name, described, page, pics: read.pics, context: { page, signedIn: !!me },
    });
    const isHouse = String(d.widgetKey ?? '') === await houseWidgetKey(env);
    const mail = isHouse
      ? await mailProblem(env, {
        described, name, email, pics: read.pics, shot: read.shot, reference: filed.reference, signedIn: !!me,
        rows: [['Page', page], ['Browser', (req.headers.get('user-agent') ?? '').slice(0, 300)]],
      })
      : null;
    /* On the platform's own help button it is also a fix (owner, 2026-12-03:
       "any stranger or customer can report a problem … and it is fixed and
       live"). No workspace: signed out, nothing to tie it to, and the fix
       session is told so and judges it first (lib/problemFix.ts). Three a day
       from one address of the internet, past which it stays a ticket — or a
       stranger could fill the owner's inbox with "start fixing this?" emails. */
    const fix = isHouse && (await rateLimit(env, { what: 'engage-report-fix', who: ip, max: 3, windowSeconds: 86_400 })).allowed
      ? await openFix(env, {
        ticketId: filed.id, reference: filed.reference, email, name, accountId: '', page,
        description: described, pictures: read.pics.length, audio: null, kind: 'bug',
      }).catch(() => null)
      : null;
    return withCors(json({
      success: true, reference: filed.reference, guestKey: filed.guestKey, fixing: fix?.status === 'fixing',
      /* Said as it is: on the owner's button a report whose email could not
         go is still a ticket somebody will read. */
      emailed: mail ? mail.sent : 'n/a',
    }));
  }

  /* ── Check ticket status, by who they are ──
     `ticket_code` mails a six-digit code to an address that has tickets
     here (and says the same thing whether or not it has, so this cannot be
     used to find out who has written in, nor to mail strangers);
     `my_tickets` lists them for the session's email, or for the address and
     its code (lib/ticketLookup.ts, migration 0100). */
  if (act === 'ticket_code') {
    const w = await widgetFor(env, String(d.widgetKey ?? ''));
    if (!w || w.status !== 'live') return withCors(fail('Support is not available here.', 404));
    if (!hostAllowed(String(w.allowedHosts ?? ''), origin)) return withCors(fail('This is not enabled for this website.', 403));
    const accountId = String(w.accountId);
    const email = cleanEmail(d.email);
    if (!email) return withCors(fail('Enter the email you used when you wrote to us.', 200, { field: 'status.email' }));
    const isHouse = String(d.widgetKey ?? '') === await houseWidgetKey(env);
    const box = isHouse ? await alertMailbox(env) : await (async () => {
      const mb = await loadMailbox(env, accountId).catch(() => null);
      return mb && canSend(mb) ? { mb, from: fromAddressOf(mb) } : null;
    })();
    if (!box) {
      return withCors(fail('We cannot email you a code from here yet. Use the reference and key you were shown when you raised the ticket.', 200, { code: 'no_mailbox' }));
    }
    const perAddress = await rateLimit(env, { what: 'ticket-code', who: `${accountId}|${email}`, max: 3, windowSeconds: 900 });
    if (!perAddress.allowed) return withCors(fail('A code was sent a moment ago — check your inbox (and spam), or try again in a few minutes.', 429));
    const same = 'If we have tickets from that address, a six-digit code is on its way to it. It works for 15 minutes.';
    const has = await env.DB.prepare(
      `SELECT 1 FROM crm_tickets t JOIN crm_engage_people p ON p.id = t.person_id AND p.account_id = t.account_id
       WHERE t.account_id = ? AND p.email = ? LIMIT 1`,
    ).bind(accountId, email).first();
    if (!has) return withCors(json({ success: true, message: same }));
    const code = await issueLookupCode(env, accountId, email);
    const biz = await env.DB.prepare('SELECT business_name AS name FROM crm_engage_settings WHERE account_id = ?')
      .bind(accountId).first<{ name: string }>().catch(() => null);
    const who = (isHouse ? 'Protected Central' : String(biz?.name ?? '')) || 'Support';
    const sent = await deliver(box.mb, {
      to: email, fromName: `${who} support`, fromEmail: box.from,
      subject: `${code} is your code to see your support tickets`,
      html: `<div style="font:15px/1.55 system-ui,sans-serif;color:#0f172a"><p>Your code to see your support tickets with ${who.replace(/[<>&"]/g, '')}:</p><p style="font-size:28px;font-weight:800;letter-spacing:.18em">${code}</p><p style="color:#64748b">It works for 15 minutes. If you did not ask for it, ignore this email — nobody can see your tickets without it.</p></div>`,
    }).catch(e => ({ ok: false, error: String(e) }));
    if (!sent.ok) return withCors(fail('The code could not be emailed just now — try again shortly, or use the reference and key.', 200, { code: 'send_failed' }));
    return withCors(json({ success: true, message: same }));
  }

  if (act === 'my_tickets') {
    const w = await widgetFor(env, String(d.widgetKey ?? ''));
    if (!w || w.status !== 'live') return withCors(fail('Support is not available here.', 404));
    if (!hostAllowed(String(w.allowedHosts ?? ''), origin)) return withCors(fail('This is not enabled for this website.', 403));
    const accountId = String(w.accountId);
    const me = await signedIn(env, d.token);
    let email = me?.email?.toLowerCase() ?? '';
    if (!email) {
      email = cleanEmail(d.email);
      if (!email) return withCors(fail('Enter the email you used when you wrote to us.', 200, { field: 'status.email', code: 'need_email' }));
      const verdict = await checkLookupCode(env, accountId, email, String(d.code ?? '').trim());
      if (verdict === 'wrong') return withCors(fail('That code is not right — check the email we sent and try again.', 200, { field: 'status.code', code: 'wrong' }));
      if (verdict === 'dead') return withCors(fail('That code has expired or had too many tries — ask for a new one.', 200, { field: 'status.code', code: 'dead' }));
    }
    const mine = await ticketsFor(env, accountId, email);
    /* Listed with their messages, so every reply in them has been seen. */
    if (mine.length) {
      await env.DB.prepare(`UPDATE crm_tickets SET customer_seen_at = ? WHERE account_id = ? AND id IN (${mine.map(() => '?').join(',')})`)
        .bind(nowIso(), accountId, ...mine.map(t => t.id)).run().catch(() => null);
    }
    return withCors(json({ success: true, email, signedIn: !!me, tickets: mine }));
  }

  /* ══ Live help: sharing a screen with the business ══════════════════════
   *
   * This side is the person sharing. They ask; somebody at the business sees
   * the request in Customer Engagement → Live help and joins; the two
   * browsers then talk directly. What passes through here is the handshake
   * and the state, never the picture.
   */
  if (act === 'live_start') {
    const w = await widgetFor(env, String(d.widgetKey ?? ''));
    if (!w || w.status !== 'live') return withCors(fail('Support is not available here.', 404));
    if (!hostAllowed(String(w.allowedHosts ?? ''), origin)) {
      return withCors(fail('This is not enabled for this website.', 403));
    }
    const kind = liveKind(d.kind);
    if (!offers(w.features, kind)) {
      return withCors(fail(kind === 'voice'
        ? 'Calls are not switched on for this chat.'
        : 'Screen sharing is not switched on for this chat.', 403, { code: 'off' }));
    }
    /* On top of the shared budget: each request is a row and an alert to a
       real person, so a handful an hour from one address is plenty. */
    const starts = await rateLimit(env, { what: 'live-start', who: ip, max: 6, windowSeconds: 3600 });
    if (!starts.allowed) return withCors(fail('Too many requests from this connection. Try again later.', 429));

    const accountId = String(w.accountId);
    const me = await signedIn(env, d.token);
    const name = String(d.name ?? '').trim().slice(0, 120) || me?.name || '';
    /* Signed in, the caller is who the session says — as for a ticket and a
       report — not whatever address the page filled in. */
    const email = me?.email || cleanEmail(d.email) || '';
    const topic = String(d.subject ?? '').trim().slice(0, 500);
    if (topic) {
      const g = await contentGate(env, accountId, 'chat', topic);
      if (!g.ok) return withCors(fail(g.message, 422, { code: 'blocked' }));
    }

    let personId = '';
    if (email) {
      const person = await upsertPerson(env, accountId, {
        email, name, source: 'live', context: d.context,
      });
      personId = person.id;
    }

    const id = rid('live');
    const key = publicKey();
    const now = nowIso();
    await env.DB.prepare(
      `INSERT INTO crm_live_sessions
       (id, account_id, widget_id, conversation_id, person_id, name, email, topic, page_url,
        verified_email, verified_account, share_key, seen_at, created_at, updated_at, kind)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      id, accountId, String(w.id), String(d.conversationId ?? '').slice(0, 80), personId,
      name, email, topic, String(d.context?.page ?? '').slice(0, 400),
      me?.email ?? '', await provenWorkspace(env, me, d.context?.workspace),
      key, now, now, now, kind,
    ).run();

    await recordEvent(env, accountId, {
      kind: kind === 'voice' ? 'live.call' : 'live.requested', personId, refId: id,
      summary: `${name || email || 'A visitor'} ${kind === 'voice' ? 'is calling from the website' : 'wants to share their screen'}${topic ? ` — ${topic.slice(0, 80)}` : ''}`,
    });

    const ice = await iceServers(env);
    return withCors(json({
      success: true, sessionId: id, shareKey: key,
      iceServers: ice.servers, relay: ice.relay,
      /* How long the caller's page should ring before saying nobody is free.
         The server ends it at the same moment, so the two cannot disagree. */
      ringSeconds: kind === 'voice' ? RING_SECONDS : 0,
    }));
  }

  if (['live_offer', 'live_poll', 'live_end'].includes(act)) {
    const row = await env.DB.prepare(
      `SELECT id, account_id AS accountId, share_key AS shareKey, status, ended_reason AS endedReason,
              answer, meet_url AS meetUrl, agent_name AS agentName, sharer_state AS sharerState,
              seen_at AS seenAt, created_at AS createdAt, kind,
              name, email, person_id AS personId
       FROM crm_live_sessions WHERE id = ?`,
    ).bind(String(d.sessionId ?? '').slice(0, 80)).first<Record<string, string>>();
    /* One answer for "no such session" and "wrong key", as for conversations. */
    if (!row || !d.shareKey || row.shareKey !== String(d.shareKey)) {
      return withCors(fail('That session could not be found.', 404));
    }
    const now = nowIso();

    if (act === 'live_offer') {
      if (row.status !== 'waiting') return withCors(fail('This session has already started or ended.', 409));
      const sdp = cleanSdp(d.sdp);
      if (!sdp) return withCors(fail('That connection description was not usable.', 422));
      await env.DB.prepare(
        "UPDATE crm_live_sessions SET offer = ?, updated_at = ?, seen_at = ? WHERE id = ? AND status = 'waiting' AND answer = ''",
      ).bind(sdp, now, now, row.id).run();
      return withCors(json({ success: true }));
    }

    if (act === 'live_end') {
      if (row.status !== 'ended') {
        const reason = d.reason === 'failed' ? 'failed' : 'sharer';
        await env.DB.prepare(
          "UPDATE crm_live_sessions SET status = 'ended', ended_reason = ?, sharer_state = ?, ended_at = ?, updated_at = ? WHERE id = ? AND status != 'ended'",
        ).bind(reason, reason === 'failed' ? 'failed' : row.sharerState, now, now, row.id).run();
      }
      return withCors(json({ success: true }));
    }

    /* live_poll. Nobody has picked it up in time: said, and ended, here rather
       than left for a sweep that only runs when the business looks. */
    let status = row.status;
    let endedReason = row.endedReason;
    const waitMs = row.kind === 'voice' ? RING_SECONDS * 1000 : WAIT_MINUTES * 60_000;
    if (status === 'waiting' && Date.parse(row.createdAt) < Date.now() - waitMs) {
      const res = await env.DB.prepare(
        "UPDATE crm_live_sessions SET status = 'ended', ended_reason = 'expired', ended_at = ?, updated_at = ? WHERE id = ? AND status = 'waiting'",
      ).bind(now, now, row.id).run();
      status = 'ended';
      endedReason = 'expired';
      /* A missed call is worth telling the business about after the fact; a
         screen-share request that waited twenty minutes already sat on their
         Live help screen the whole time. Once, by the row that changed. */
      if (row.kind === 'voice' && res.meta.changes) {
        await recordEvent(env, row.accountId, {
          kind: 'live.missed', personId: row.personId, refId: row.id,
          summary: `Missed call from ${row.name || row.email || 'a website visitor'}${row.email && row.name ? ` (${row.email})` : ''}`,
        });
      }
    }

    /* The heartbeat is written only now and then, and when the connection
       state actually changes — a poll every few seconds that wrote every time
       would be a database write every few seconds for every waiting person. */
    const state = ['new', 'connecting', 'connected', 'failed'].includes(String(d.state)) ? String(d.state) : row.sharerState;
    const stale = Date.parse(row.seenAt) < Date.now() - SEEN_EVERY_MS;
    if (status !== 'ended' && (stale || state !== row.sharerState)) {
      await env.DB.prepare('UPDATE crm_live_sessions SET seen_at = ?, sharer_state = ? WHERE id = ?')
        .bind(now, state, row.id).run();
    }

    return withCors(json({
      success: true, status, endedReason,
      answer: row.answer || '', meetUrl: row.meetUrl || '', agentName: row.agentName || '',
    }));
  }

  return withCors(fail('Unknown action.', 400));
}

/**
 * The signed-in person behind a request, when there is one.
 *
 * Only ever true on this install's own origin: the page sends the cookie
 * placeholder, and withCookieToken swaps in the real session only for a
 * same-origin request carrying the cookie. A widget on a stranger's site sends
 * the same placeholder and gets nobody — so an identity found here was proved,
 * not typed.
 */
async function signedIn(env: Env, token: unknown) {
  const t = String(token ?? '');
  if (!t || t === 'cookie') return null;
  return userFromToken(env.DB, t).catch(() => null);
}

/**
 * The workspace a signed-in sharer was using, if it is really theirs.
 *
 * The page says which one; the database decides whether to believe it. Read
 * only — `workspaceAccess` would claim an unowned id for them, and asking for
 * help must not be a way of creating a workspace.
 */
async function provenWorkspace(env: Env, me: SessionUser | null, claimed: unknown): Promise<string> {
  if (!me) return '';
  const ws = String(claimed ?? '').slice(0, 80);
  if (!ws) return me.accountId ?? '';
  if (me.accountId === ws) return ws;
  const row = await env.DB.prepare('SELECT 1 AS ok FROM crm_workspaces WHERE account_id = ? AND owner_email = ?')
    .bind(ws, me.email).first<{ ok: number }>().catch(() => null);
  return row ? ws : '';
}
