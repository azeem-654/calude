/**
 * The corner of every screen: the owner's messages, and an offer of help.
 *
 * ── Why help is offered, not just available ──
 *
 * The round help button has always been there, and a stuck trial customer
 * almost never presses it. They conclude the product is hard, close the tab,
 * and the trial ends on day seven with nobody having heard from them. So this
 * card asks — at the two moments somebody is most likely to be stuck:
 *
 *  1. Something just went wrong on this screen: a server error, a form asking
 *     for a box it does not show, a crash (fieldGuard.ts `signalTrouble`).
 *     Always offered, trial or not; it is the moment a customer decides
 *     whether to leave.
 *  2. They have been on a screen a while during their trial. Once per screen
 *     per day, after 75 seconds of the tab being visible — long enough that
 *     somebody who knew what they were doing would have done it.
 *
 * The card names the screen and offers only what will work: a call in the
 * browser, screen sharing, chat and a ticket when the help widget has them
 * switched on — named exactly as the widget's own home panel names them, so
 * the card and the panel it opens never disagree — and a booked call when the
 * owner has set a kickoff booking link. A card with nothing behind its buttons would
 * be worse than no card, so with none of those it is not drawn at all.
 *
 * Nothing here for the install owner, who is the person being asked for.
 *
 * ── The owner's messages ──
 *
 * Unread notices from routes/customers.ts sit above the help offer until they
 * are closed. They come from the owner, so their button is the owner's link —
 * the server has already refused anything that is not http(s).
 *
 * ── Out of the way of a dialog ──
 *
 * While a modal is open the whole corner steps aside. It sits above the page
 * at a fixed spot, and a wizard's footer button lives in the same corner: the
 * welcome notice covered "Continue" on the New project wizard, so a brand-new
 * customer's first project could not get past its first screen. Nothing is
 * lost — the notices stay unread and come back when the dialog closes.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, CalendarCheck, LifeBuoy, MessageSquare, Monitor, Phone, Send, ShieldCheck, Video, X } from 'lucide-react';
import { getSession } from '../../services/auth';
import { myAccount, onMyAccount, readNotice, type MyAccount, type Notice } from '../../services/customers';
import { desk } from '../../services/supportDesk';
import { TROUBLE_EVENT } from '../../services/fieldGuard';
import { NAV_GROUPS } from '../Layout/navModel';
import { clientFinder } from '../../services/clientFinder';

interface Chat { open: (view?: string) => void; features: () => string[]; online?: () => boolean | null; isOpen?: () => boolean }
declare global { interface Window { ProtectedCentralChat?: Chat } }

const OFF_KEY = 'pc_help_offer_off';
const DWELL_MS = 75_000;

/** The screen's own name, from the nav, so the offer says where they are. */
function screenName(path: string): string {
  const items = NAV_GROUPS.flatMap(g => g.items);
  const hit = items.find(i => i.path.split('?')[0] === path);
  if (hit) return hit.label;
  if (path === '/') return 'the dashboard';
  return 'this screen';
}

/** Whether a modal dialog is open anywhere on the page. Watched rather than
    asked for, because the dialogs are spread over twenty components and the
    one that broke this was not written with the corner in mind. */
function useModalOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const check = () => setOpen(!!document.querySelector('[aria-modal="true"]'));
    check();
    const mo = new MutationObserver(check);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-modal'] });
    return () => mo.disconnect();
  }, []);
  return open;
}

const dayKey = (path: string) => `pc_help_offered_${new Date().toISOString().slice(0, 10)}_${path}`;
/* The dwell offer is made once per person, not once per screen per day: on
   every page it read as nagging (audit E6-10). Trouble is still offered. */
const onceKey = (email: string) => `pc_help_offered_once_${email.toLowerCase()}`;

/** Something else is already asking for attention: the help panel, a menu. */
function busyCorner(): boolean {
  if (window.ProtectedCentralChat?.isOpen?.()) return true;
  return !!document.querySelector('[data-pc-menu]');
}

/** Phone width, where a card in the corner sits on the page's own buttons. */
function usePhone(): boolean {
  const q = '(max-width: 700px)';
  const [phone, setPhone] = useState(() => window.matchMedia?.(q).matches ?? false);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

export default function CornerHelp() {
  const session = getSession();
  const isOwner = !!session && session.user.accountId == null && session.user.role === 'agency';
  const loc = useLocation();
  const [acct, setAcct] = useState<MyAccount | null>(null);
  const [features, setFeatures] = useState<string[]>(() => window.ProtectedCentralChat?.features() ?? []);
  const [offer, setOffer] = useState<{ path: string; why: 'trouble' | 'dwell' } | null>(null);
  const shownFor = useRef(new Set<string>());
  const modalOpen = useModalOpen();

  useEffect(() => {
    let alive = true;
    void myAccount().then(a => { if (alive) setAcct(a); });
    const off = onMyAccount(a => { if (alive) setAcct(a); });
    const ready = () => setFeatures(window.ProtectedCentralChat?.features() ?? []);
    window.addEventListener('pc-widget-ready', ready);
    return () => { alive = false; off(); window.removeEventListener('pc-widget-ready', ready); };
  }, []);

  const canChat = features.includes('chat');
  const canScreen = features.includes('screen');
  const canCall = features.includes('voice');
  const canTicket = features.includes('ticket');
  const kickoff = acct?.kickoffUrl ?? '';
  const anything = canChat || canScreen || canCall || canTicket || !!kickoff || features.length > 0;

  /* 1. Something went wrong here. */
  useEffect(() => {
    if (isOwner) return;
    const onTrouble = () => {
      const path = window.location.pathname;
      if (shownFor.current.has(`t:${path}`)) return;
      shownFor.current.add(`t:${path}`);
      setOffer({ path, why: 'trouble' });
    };
    window.addEventListener(TROUBLE_EVENT, onTrouble);
    return () => window.removeEventListener(TROUBLE_EVENT, onTrouble);
  }, [isOwner]);

  /* 2. A while on one screen, during the trial. Counted only while the tab is
     visible — a tab left open over lunch is not somebody stuck. */
  const onTrial = acct?.trial.kind === 'trial';
  useEffect(() => {
    if (isOwner || !onTrial) return;
    const path = loc.pathname;
    const me = session?.user.email ?? '';
    let off = false;
    try { off = localStorage.getItem(OFF_KEY) === '1' || localStorage.getItem(dayKey(path)) === '1' || localStorage.getItem(onceKey(me)) === '1'; } catch { /* private mode */ }
    if (off) return;
    let spent = 0;
    let last = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (document.visibilityState === 'visible') spent += now - last;
      last = now;
      if (spent < DWELL_MS) return;
      /* Not over an open help panel or menu — one thing at a time. */
      if (busyCorner()) return;
      window.clearInterval(timer);
      try { localStorage.setItem(dayKey(path), '1'); localStorage.setItem(onceKey(me), '1'); } catch { /* shown once more tomorrow instead */ }
      setOffer(o => o ?? { path, why: 'dwell' });
    }, 5_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the person is fixed for the life of this component
  }, [isOwner, onTrial, loc.pathname]);

  const name = useMemo(() => screenName(loc.pathname), [loc.pathname]);
  const phone = usePhone();
  /* The stock welcome sends people to "AI Autopilot", a name the client finder does not use; its first screen says where to start.
     An AI staff member's morning note opens the office, which it hides: the note waits, unread, for the old layout.
     Who answered stands on the dashboard and in the Inbox already: there the same news as a card covered the list. So does a campaign we paused, on the dashboard and under Campaigns. */
  const notices = (acct?.notices ?? []).filter(n => !(clientFinder() && (n.body.startsWith('Start in AI Autopilot') || /^(https?:\/\/[^/]+)?\/office\b/.test(n.link) || (/^\/($|replies\b)/.test(loc.pathname) && /\/replies\?who=/.test(n.link)) || (/^\/($|campaigns\b)/.test(loc.pathname) && n.title.startsWith('We paused a campaign:')))));
  /* On a phone a plain message (the welcome, a note from the owner) is a
     toast across the top that goes by itself, shown once: as a card in the
     corner it sat on Create Campaign and the dashboard's tiles at 390px
     (audit 2026-12-05). A message that wants an answer — a reply, a call, a
     request to open the account — stays a card until it is answered. */
  const toast = phone ? notices.find(n => (n.kind ?? 'notice') === 'notice') ?? null : null;
  const cards = notices.filter(n => n !== toast);
  /* One popup at a time: no offer of help while a message is showing. */
  const showOffer = !!offer && offer.path === loc.pathname && anything && !isOwner && !cards.length && !toast;
  const drop = (id: string) => setAcct(a => (a ? { ...a, notices: a.notices.filter(x => x.id !== id) } : a));
  /* A "need a hand?" offer made because they lingered goes the moment they click or type anywhere
     else: they are working, not stuck, and the card sat over the very buttons they needed — the
     SMS settings' Save among them (Duet, 14 Dec). An offer after something failed stays until closed. */
  const lingerOffer = showOffer && offer?.why === 'dwell';
  useEffect(() => {
    if (!lingerOffer) return;
    const away = (e: Event) => { if (!(e.target as Element | null)?.closest?.('[data-corner-help]')) setOffer(null); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', away, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', away, true); };
  }, [lingerOffer]);
  if (modalOpen || (!notices.length && !showOffer)) return null;

  const openChat = (view: string) => { window.ProtectedCentralChat?.open(view); setOffer(null); };

  return (
    <>
    {toast && <NoticeToast key={toast.id} n={toast} onDone={() => drop(toast.id)} />}
    {(cards.length > 0 || showOffer) && (
    <div data-corner-help style={{
      position: 'fixed', right: 'calc(var(--pt-dock-w, 0px) + 16px)', bottom: 84, zIndex: 890, width: 'min(360px, calc(100vw - 32px))',
      display: 'grid', gap: 10,
    }}>
      {cards.slice(0, phone ? 1 : 2).map(n => (
        <NoticeItem key={n.id} n={n} onDone={() => drop(n.id)} />
      ))}

      {showOffer && (
        <div role="dialog" aria-label="Help with this screen" style={CARD}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <LifeBuoy size={18} color="#5b46e5" style={{ flexShrink: 0, marginTop: 1 }} />
            <b style={{ fontSize: 14, lineHeight: 1.35, flex: 1 }}>
              {offer?.why === 'trouble'
                ? 'That did not go through. Want a hand?'
                : `Need a hand with ${name}?`}
            </b>
            <button type="button" aria-label="Not now" style={CLOSE} onClick={() => setOffer(null)}><X size={14} /></button>
          </div>
          <p style={{ margin: '6px 0 10px', fontSize: 13, lineHeight: 1.55, color: '#4b5563' }}>
            {offer?.why === 'trouble'
              ? 'A real person can look at it with you now — we see which screen you are on.'
              : `A real person can walk you through it — ${ways({ call: canCall, screen: canScreen, chat: canChat, ticket: canTicket, book: !!kickoff })}.`}
          </p>
          <div style={{ display: 'grid', gap: 6 }}>
            {/* The widget's own names and order, the first one the strong one. */}
            {canCall && <button type="button" style={PRIMARY} onClick={() => openChat('voice')}><Phone size={14} /> Start an online call</button>}
            {canScreen && <button type="button" style={canCall ? SECONDARY : PRIMARY} onClick={() => openChat('screen')}><Monitor size={14} /> Share your screen with us</button>}
            {canChat && <button type="button" style={canCall || canScreen ? SECONDARY : PRIMARY} onClick={() => openChat('chat')}><MessageSquare size={14} /> Live chat</button>}
            {/* The screenshot sheet (shared/ReportProblemHost.tsx), through the widget's own option. */}
            {canTicket && <button type="button" style={!canChat && !canScreen && !canCall ? PRIMARY : SECONDARY} onClick={() => openChat('report')}><AlertTriangle size={14} /> Report a problem</button>}
            {!canChat && !canScreen && !canCall && !canTicket && features.length > 0 && (
              <button type="button" style={PRIMARY} onClick={() => openChat('home')}><LifeBuoy size={14} /> Get help</button>
            )}
            {kickoff && (
              <a href={kickoff} target="_blank" rel="noopener noreferrer" style={SECONDARY} onClick={() => setOffer(null)}>
                <CalendarCheck size={14} /> Book a call
              </a>
            )}
          </div>
          {offer?.why === 'dwell' && (
            <button type="button" style={{ ...CLOSE, width: 'auto', marginTop: 8, fontSize: 12, color: '#6b7280', textDecoration: 'underline' }}
              onClick={() => { try { localStorage.setItem(OFF_KEY, '1'); } catch { /* private mode */ } setOffer(null); }}>
              Don&rsquo;t offer this again
            </button>
          )}
        </div>
      )}
    </div>
    )}
    </>
  );
}

/**
 * A plain message as a toast on a phone: under the top bar, the title and two
 * lines, its link and a close; gone by itself after twelve seconds and marked
 * read, so it is shown once. Tapping it holds it open.
 */
function NoticeToast({ n, onDone }: { n: Notice; onDone: () => void }) {
  const [held, setHeld] = useState(false);
  const close = () => void readNotice(n.id).then(onDone);
  useEffect(() => {
    if (held) return;
    const t = window.setTimeout(close, 12_000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per message
  }, [held, n.id]);
  return (
    /* `pc-menu`: solid in the dark theme, not the cards' glass — the trial
       bar showed through it. */
    <div role="status" data-testid="notice-toast" className="pc-menu" onClick={() => setHeld(true)} style={{
      ...CARD, position: 'fixed', zIndex: 890, left: 12, right: 12,
      top: 'calc(env(safe-area-inset-top, 0px) + 66px)', padding: '10px 12px',
      display: 'flex', gap: 10, alignItems: 'flex-start',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b style={{ display: 'block', fontSize: 13.5, lineHeight: 1.35 }}>{n.title}</b>
        {n.body && <p style={{ margin: '3px 0 0', fontSize: 12.5, lineHeight: 1.45, color: '#4b5563', display: '-webkit-box', WebkitLineClamp: held ? 12 : 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-line' }}>{n.body}</p>}
        {n.link && (
          <a href={n.link} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 6, fontSize: 12.5, fontWeight: 700, color: '#5b46e5' }}>
            {n.linkLabel || 'Open'} →
          </a>
        )}
      </div>
      <button type="button" aria-label="Close this message" style={CLOSE} onClick={e => { e.stopPropagation(); close(); }}><X size={14} /></button>
    </div>
  );
}

/**
 * One message in the corner. A plain notice has its link; a message from
 * support can be answered here (it goes back to the owner's support inbox);
 * a call offer is joined or turned down — the owner hears either way; a
 * request to open the account is approved or declined, and approving says
 * for how long in the button itself.
 */
function NoticeItem({ n, onDone }: { n: Notice; onDone: () => void }) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [err, setErr] = useState('');
  const close = () => void readNotice(n.id).then(onDone);
  const kind = n.kind ?? 'notice';

  const answerCall = async (answer: 'join' | 'decline') => {
    setBusy(true); setErr('');
    /* Opened before the request, inside the click: a window opened after an
       await is a popup the browser blocks. */
    const w = answer === 'join' && n.link ? window.open(n.link, '_blank') : null;
    if (w) w.opener = null;
    const r = await desk('notice_answer', { id: n.id, answer });
    setBusy(false);
    if (!r.success) { setErr(String(r.error ?? 'Could not send that.')); return; }
    if (answer === 'join' && !w && n.link) window.location.href = n.link;
    void myAccount(true); onDone();
  };
  const sendReply = async () => {
    if (!reply.trim()) { setErr('Write something first.'); return; }
    setBusy(true); setErr('');
    const r = await desk('notice_reply', { id: n.id, message: reply.trim() });
    setBusy(false);
    if (!r.success) { setErr(String(r.error ?? 'Could not send that.')); return; }
    setReply(''); setSaid('Sent — we will answer here and by email.');
  };
  const decide = async (approve: boolean) => {
    setBusy(true); setErr('');
    const r = await desk('access_decide', { id: n.ref, approve });
    setBusy(false);
    if (!r.success) { setErr(String(r.error ?? 'Could not send that.')); return; }
    setSaid(approve ? 'Approved. Support can open your account for the time you gave; we have emailed you a way to end it sooner.' : 'Declined — nothing has changed.');
    window.setTimeout(() => { void myAccount(true); onDone(); }, 2500);
  };

  return (
    <div role="status" data-testid={`notice-${kind}`} style={CARD}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        {kind === 'call' && <Video size={17} color="#5b46e5" style={{ flexShrink: 0, marginTop: 1 }} />}
        {kind === 'access' && <ShieldCheck size={17} color="#b45309" style={{ flexShrink: 0, marginTop: 1 }} />}
        {kind === 'direct' && <MessageSquare size={17} color="#5b46e5" style={{ flexShrink: 0, marginTop: 1 }} />}
        <b style={{ fontSize: 14, lineHeight: 1.35, flex: 1 }}>{n.title}</b>
        <button type="button" aria-label="Close this message" style={CLOSE} onClick={close}><X size={14} /></button>
      </div>
      {n.body && <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.55, color: '#4b5563', whiteSpace: 'pre-line' }}>{kind === 'access' ? `What for: ${n.body}` : n.body}</p>}
      {said && <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#15803d', fontWeight: 600 }}>{said}</p>}
      {err && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12.5, color: '#b42318', fontWeight: 600 }}>{err}</p>}

      {kind === 'notice' && n.link && (
        <a href={n.link} target="_blank" rel="noopener noreferrer" style={{ ...PRIMARY, marginTop: 10 }}>
          <CalendarCheck size={14} /> {n.linkLabel || 'Open'}
        </a>
      )}
      {kind === 'call' && (
        <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          <button type="button" disabled={busy} style={PRIMARY} onClick={() => void answerCall('join')}><Video size={14} /> {n.linkLabel || 'Join the call'}</button>
          <button type="button" disabled={busy} style={SECONDARY} onClick={() => void answerCall('decline')}>Not now</button>
        </div>
      )}
      {(kind === 'direct' || kind === 'call') && !said && (
        <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
          <input value={reply} onChange={e => setReply(e.target.value)} data-field="notice.reply" placeholder="Write a reply…" aria-label="Reply"
            onKeyDown={e => { if (e.key === 'Enter') void sendReply(); }}
            style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 13, fontFamily: 'inherit' }} />
          <button type="button" disabled={busy} aria-label="Send reply" style={{ ...PRIMARY, padding: '8px 11px' }} onClick={() => void sendReply()}><Send size={14} /></button>
        </div>
      )}
      {kind === 'access' && !said && (
        <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          <button type="button" disabled={busy} style={PRIMARY} onClick={() => void decide(true)}><ShieldCheck size={14} /> Approve</button>
          <button type="button" disabled={busy} style={SECONDARY} onClick={() => void decide(false)}>Decline</button>
        </div>
      )}
    </div>
  );
}

/* Only the ways that are on the card. The sentence used to list all three
   whatever was switched on, so a card with one "Book a call" button offered a
   chat and a screen share that were nowhere on it. */
function ways(o: { call: boolean; screen: boolean; chat: boolean; ticket: boolean; book: boolean }): string {
  const w = [
    o.call && 'call us now from your browser', o.screen && 'share your screen', o.chat && 'chat',
    o.ticket && 'report a problem with a screenshot', o.book && 'book a call',
  ].filter(Boolean) as string[];
  if (!w.length) return 'press Get help';
  return w.length === 1 ? w[0] : `${w.slice(0, -1).join(', ')} or ${w[w.length - 1]}`;
}

const CARD: React.CSSProperties = {
  background: '#fff', borderRadius: 16, padding: '14px 14px 12px', border: '1px solid #e5e7eb',
  boxShadow: '0 18px 40px -16px rgba(15,23,42,.35)', fontFamily: 'inherit', color: '#111827',
};
const CLOSE: React.CSSProperties = {
  border: 'none', background: 'transparent', padding: 2, cursor: 'pointer', color: '#6b7280',
  display: 'inline-flex', flexShrink: 0,
};
const PRIMARY: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: '9px 12px',
  borderRadius: 10, border: 'none', background: '#5b46e5', color: '#fff', fontWeight: 700, fontSize: 13,
  cursor: 'pointer', textDecoration: 'none', fontFamily: 'inherit',
};
const SECONDARY: React.CSSProperties = {
  ...PRIMARY, background: '#fff', color: '#111827', border: '1px solid #e5e7eb',
};
