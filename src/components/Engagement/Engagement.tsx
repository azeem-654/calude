/**
 * Customer Support (was Customer Engagement, renamed 2026-11-25) — one module.
 *
 * ── Why this is one module and not eight nav entries ──
 *
 * A chat, a form, a ticket and a knowledge article are four faces of the same
 * job: a stranger trying to reach this business, and somebody here answering.
 * Splitting them across the nav would make a customer configure four products
 * to get one behaviour, and would hide the fact that the AI agent answering the
 * chat is the same one triaging the form.
 *
 * ── The one number worth reading twice ──
 *
 * "Waiting on a person" is on the overview in its own right, because it is the
 * only count where a delay costs something. Open conversations and open tickets
 * are workload; a conversation the assistant has already handed over and nobody
 * has picked up is a customer sitting in front of a chat window.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bug, UserRound, MessageSquare, Ticket as TicketIcon, FileText, BookOpen, Code2, Settings as SettingsIcon, LayoutDashboard, Loader, RefreshCw, Users, Mic, Inbox, CalendarCheck, Send, Monitor, Copy } from 'lucide-react';
import { usePhone } from '../../services/phone';
import { embedSnippet, listOf } from '../../services/engagement';
import { ProtronMark, type IconLike } from '../Protron/ProtronAvatar';
import { useApp } from '../../context/AppContext';
import {
  listConversations, listTickets, mergeCaptured, applyContactChanges, overview,
  type Conversation, type EngageCounts, type Ticket,
} from '../../services/engagement';
import EngageInbox from './EngageInbox';
import EngageTickets from './EngageTickets';
import EngageBuilder from './EngageBuilder';
import EngageSettings from './EngageSettings';
import LeadRoutingPanel from './LeadRoutingPanel';
import EngageSetup from './EngageSetup';
import EngageSubmissions from './EngageSubmissions';
import EngageMeetings from './EngageMeetings';
import EngageDelivery from './EngageDelivery';
import EngageLive from './EngageLive';
import EngageCustomers from './EngageCustomers';
import EngageFixes from './EngageFixes';
import PhoneCalls from './PhoneCalls';
import CustomerJourney from './CustomerJourney';
import { getSession } from '../../services/auth';

const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e6e9f0';
const ACCENT = '#5b46e5';

type Tab = 'overview' | 'inbox' | 'live' | 'tickets' | 'forms' | 'submissions' | 'agents'
  | 'knowledge' | 'widgets' | 'meetings' | 'voice' | 'delivery' | 'settings' | 'customers' | 'fixes';

const TABS: { id: Tab; label: string; icon: IconLike }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'inbox', label: 'Conversations', icon: MessageSquare },
  /* Next to conversations: somebody waiting to share their screen is a chat
     that needs a person, only more urgently. */
  { id: 'live', label: 'Live help', icon: Monitor },
  { id: 'tickets', label: 'Tickets', icon: TicketIcon },
  { id: 'forms', label: 'Forms', icon: FileText },
  { id: 'submissions', label: 'Submissions', icon: Inbox },
  { id: 'agents', label: 'AI agents', icon: ProtronMark },
  { id: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { id: 'widgets', label: 'Widgets', icon: Code2 },
  { id: 'meetings', label: 'Meetings', icon: CalendarCheck },
  /* Beside the channels rather than buried in Marketing: "did it arrive" is
     asked of every send, not only of a campaign. */
  { id: 'delivery', label: 'Delivery log', icon: Send },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

/* The install owner's own customers (EngageCustomers.tsx). Shown to the owner
   alone; the server refuses every one of its actions to anybody else. */
const OWNER_TAB: { id: Tab; label: string; icon: IconLike } = { id: 'customers', label: 'Customers', icon: UserRound };
/* Problems customers reported and their fixes by Claude Code (EngageFixes.tsx), owner only too. */
const FIXES_TAB: { id: Tab; label: string; icon: IconLike } = { id: 'fixes', label: 'Problem fixes', icon: Bug };

export default function Engagement() {
  const { addNotification } = useApp();
  /*
   * The chosen tab lives in the address.
   *
   * Eleven tabs, and every other module that points at one of them — "your
   * forms are here", "the delivery log is here", the AI Autopilot board's own
   * links — needs to be able to say which. `useState` made all eleven the same
   * URL, so every one of those links landed on Overview and left somebody to
   * find the rest themselves. Same pattern as Marketing and Websites.
   */
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  const session = getSession();
  const isOwner = !!session && session.user.accountId == null && session.user.role === 'agency';
  const tabs = isOwner ? [TABS[0], OWNER_TAB, FIXES_TAB, ...TABS.slice(1)] : TABS;
  const tab: Tab = tabs.some(t => t.id === asked) ? (asked as Tab) : 'overview';
  const setTab = (id: Tab, extra: Record<string, string> = {}) => setParams(id === 'overview' ? {} : { tab: id, ...extra }, { replace: true });
  /* A phone picks the section from a list instead (build-4 audit: the owner
     looked for Widgets for over 90 s — the scrolling row hid 9 of 15 tabs off
     the screen's edge with no sign there were more). */
  const phone = usePhone();
  /* On a phone the tabs are one row that scrolls (mobile.css): fifteen of them
     wrapped into five rows and pushed the screen 470px down (mobile audit #30).
     The open one is brought into view, opened by a link or picked. */
  const tabStrip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = tabStrip.current, on = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!strip || !on || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollLeft += on.getBoundingClientRect().left - strip.getBoundingClientRect().left - 12;
  }, [tab]);
  const [counts, setCounts] = useState<EngageCounts | null>(null);
  const [recent, setRecent] = useState<{ kind: string; summary: string; createdAt: string }[]>([]);
  const [resolution, setResolution] = useState({ conversations: 0, escalated: 0 });
  /* Bumped when a voice agent is saved, so Phone calls re-reads the list. */
  const [voiceRev, setVoiceRev] = useState(0);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [busy, setBusy] = useState(true);
  const [merging, setMerging] = useState(false);
  /* Why the overview could not be read, if it could not. Until it has been
     read once, the counts are "reading", never 0 — live test, 2026-12-14: the
     page showed every count as 0 and "No conversations yet" for a moment
     before the 11 open conversations arrived. */
  const [overviewError, setOverviewError] = useState('');

  const refresh = useCallback(async () => {
    setBusy(true);
    const [o, c, t] = await Promise.all([overview(), listConversations(), listTickets()]);
    setOverviewError(o.success ? '' : String(o.error ?? 'The overview could not be read.'));
    if (o.success) {
      setCounts(o.counts as EngageCounts);
      setRecent((o.recent ?? []) as typeof recent);
      setResolution((o.resolution ?? { conversations: 0, escalated: 0 }) as typeof resolution);
    }
    if (c.success) setConversations((c.conversations ?? []) as Conversation[]);
    if (t.success) setTickets((t.tickets ?? []) as Ticket[]);
    setBusy(false);
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  /* What the inbox's own sync loop learnt: changed conversations merged in by
     id and the list kept in last-activity order, so a new enquiry appears at
     the top without anybody pressing Refresh. */
  const mergeRows = useCallback((rows: (Partial<Conversation> & { id: string })[]) => {
    setConversations(prev => {
      const byId = new Map(prev.map(c => [c.id, c]));
      for (const r of rows) {
        const had = byId.get(r.id);
        if (had) byId.set(r.id, { ...had, ...r });
        else if (r.lastAt) byId.set(r.id, r as Conversation);
      }
      return [...byId.values()].sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0));
    });
  }, []);
  /* Live from the list rather than the last overview: somebody waiting, or
     something nobody here has read yet. */
  const inboxBadge = conversations.filter(c => (c.status === 'open' && !!c.needsHumanSince) || Number(c.unread ?? 0) > 0).length;

  /*
   * Pulling public captures into the CRM.
   *
   * On the browser because the browser is the only writer of `crm_contacts` —
   * see the note in services/engagement.ts. Run on open rather than behind a
   * button: a lead that arrived overnight should be in the contact list by the
   * time somebody looks, not waiting for them to press something they do not
   * know about.
   */
  useEffect(() => {
    let alive = true;
    void (async () => {
      const r = await mergeCaptured();
      if (!alive) return;
      /* After the merge, not before: a tag the engine wants on a contact that
         this same pass has just created would otherwise be skipped and wait a
         whole cycle for a contact that already exists. */
      await applyContactChanges();
      if (!alive) return;
      /* A routing that could not run is a lead nobody is working, so it is
         said even when nothing new arrived — silence about it is how a week
         of enquiries ends up sitting in a list. */
      for (const p of r.problems ?? []) addNotification(p, 'error');
      if (!r.added && !r.deals && !r.enrolled) return;
      const bits = [
        r.added ? `${r.added} new ${r.added === 1 ? 'contact' : 'contacts'}` : '',
        r.deals ? `${r.deals} ${r.deals === 1 ? 'deal' : 'deals'} on the board` : '',
        r.enrolled ? `${r.enrolled} put into follow-up` : '',
      ].filter(Boolean);
      addNotification(`${bits.join(', ')} from forms, chat and voice.`, 'success');
    })();
    return () => { alive = false; };
  }, [addNotification]);

  const card: React.CSSProperties = {
    background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: 18,
  };

  /* null: not read yet — a reading mark, never a 0 that is not true. */
  const stat = (label: string, value: number | null, hint?: string, warn?: boolean) => (
    <div key={label} style={{ ...card, padding: 16 }} aria-busy={value === null}>
      <div style={{ fontSize: 26, fontWeight: 800, color: warn && (value ?? 0) > 0 ? '#b42318' : INK, letterSpacing: '-0.02em', minHeight: 32 }}>
        {value === null ? <span style={{ color: '#cbd5e1' }} aria-label="Reading">—</span> : value}
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: INK, marginTop: 2 }}>{label}</div>
      {hint && <div style={{ fontSize: 11.5, color: MUTED, marginTop: 3, lineHeight: 1.5 }}>{hint}</div>}
    </div>
  );

  return (
    <div className="eg-root" style={{ padding: 'clamp(16px, 3vw, 28px)', maxWidth: 1400, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap', marginBottom: 18 }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <h1 style={{ fontSize: 'clamp(21px, 3vw, 27px)', fontWeight: 800, color: INK, margin: 0, letterSpacing: '-0.03em' }}>
            Customer Support
          </h1>
          <p className="eg-intro" style={{ fontSize: 13.5, color: MUTED, margin: '5px 0 0', lineHeight: 1.6, maxWidth: '70ch' }}>
            Everything a customer of yours can use to reach you — a chat on your website, a form, a ticket,
            a booking — and everything you use to answer. It is the same system Protected Central uses for
            its own customers.
          </p>
        </div>
        <button onClick={() => void refresh()} disabled={busy} style={{
          display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 14px',
          border: `1px solid ${LINE}`, borderRadius: 10, background: '#fff', color: INK,
          fontSize: 13, fontWeight: 700, cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit',
        }}>
          {busy ? <Loader size={14} className="spin" /> : <RefreshCw size={14} />} Refresh
        </button>
      </div>

      {phone && (
        <label className="eg-tab-pick" style={{ display: 'grid', gap: 5, marginBottom: 16, fontSize: 12, fontWeight: 700, color: MUTED }}>
          Section
          <select value={tab} onChange={e => setTab(e.target.value as Tab)} data-testid="eg-section"
            style={{ minHeight: 44, padding: '0 12px', border: `1px solid ${LINE}`, borderRadius: 10, background: '#fff', color: INK, fontSize: 15, fontWeight: 700, fontFamily: 'inherit' }}>
            {tabs.map(({ id, label }) => {
              const n = id === 'inbox' ? inboxBadge : id === 'live' ? (counts?.liveWaiting ?? 0) : id === 'tickets' ? (counts?.openTickets ?? 0) : id === 'submissions' ? (counts?.newSubmissions ?? 0) : 0;
              return <option key={id} value={id}>{label}{n > 0 ? ` (${n})` : ''}</option>;
            })}
          </select>
        </label>
      )}
      {!phone && <div role="tablist" ref={tabStrip} className="eg-tabs" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 20, borderBottom: `1px solid ${LINE}`, paddingBottom: 10 }}>
        {tabs.map(({ id, label, icon: Ic }) => {
          const on = tab === id;
          const badge = id === 'inbox' ? inboxBadge
            : id === 'live' ? (counts?.liveWaiting ?? 0)
            : id === 'tickets' ? (counts?.openTickets ?? 0)
              : id === 'submissions' ? (counts?.newSubmissions ?? 0) : 0;
          return (
            <button key={id} role="tab" aria-selected={on} onClick={() => setTab(id)} style={{
              display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 13px',
              borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
              background: on ? 'rgba(91,70,229,0.08)' : 'transparent',
              color: on ? ACCENT : '#475569', fontSize: 13, fontWeight: on ? 800 : 600,
            }}>
              <Ic size={14} /> {label}
              {badge > 0 && (
                <span style={{
                  fontSize: 10.5, fontWeight: 800, background: ACCENT, color: '#fff',
                  borderRadius: 999, padding: '1px 6px',
                }}>{badge}</span>
              )}
            </button>
          );
        })}
      </div>}

      {tab === 'overview' && (
        <div style={{ display: 'grid', gap: 18 }}>
          <ChatOnSiteCard onOpen={hasOne => setTab('widgets', hasOne ? {} : { new: '1' })} />
          <EngageSetup onGo={t => setTab(t as Tab)} />

          {overviewError && !counts && <p role="alert" style={{ margin: 0, color: '#b42318', fontSize: 13 }}>{overviewError} Press Refresh to try again.</p>}
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))' }}>
            {stat('Waiting on a person', counts ? counts.waitingOnHuman ?? 0 : null,
              'Somebody is sitting in front of a chat window', true)}
            {stat('Waiting to share a screen', counts ? counts.liveWaiting ?? 0 : null,
              'Open Live help to join them', true)}
            {stat('Open conversations', counts ? counts.openConversations ?? 0 : null)}
            {stat('Open tickets', counts ? counts.openTickets ?? 0 : null)}
            {stat('New submissions', counts ? counts.newSubmissions ?? 0 : null)}
            {stat('People captured', counts ? counts.people ?? 0 : null, 'From forms, chat and voice')}
          </div>

          <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))' }}>
            <div style={card}>
              <h3 style={{ fontSize: 14.5, fontWeight: 800, color: INK, margin: '0 0 4px' }}>How much the assistant handles</h3>
              {!counts ? (
                <p style={{ fontSize: 13, color: MUTED, margin: 0, display: 'flex', gap: 6, alignItems: 'center' }}>
                  {busy ? <><Loader size={13} className="spin" /> Reading…</> : 'Not read yet.'}
                </p>
              ) : resolution.conversations === 0 ? (
                <p style={{ fontSize: 13, color: MUTED, margin: 0, lineHeight: 1.6 }}>
                  No conversations yet. This fills in once a widget is live on a website.
                </p>
              ) : (
                <>
                  <div style={{ fontSize: 26, fontWeight: 800, color: INK, letterSpacing: '-0.02em' }}>
                    {Math.round(((resolution.conversations - resolution.escalated) / resolution.conversations) * 100)}%
                  </div>
                  <p style={{ fontSize: 12.5, color: MUTED, margin: '4px 0 0', lineHeight: 1.6 }}>
                    finished without asking for a person — {resolution.escalated} of {resolution.conversations} were
                    handed over. A number that is too high is worth reading as a knowledge base with gaps in it,
                    not as a good assistant.
                  </p>
                </>
              )}
            </div>

            <div style={{ ...card, gridColumn: 'span 2', minWidth: 0 }}>
              <h3 style={{ fontSize: 14.5, fontWeight: 800, color: INK, margin: '0 0 10px' }}>What has happened</h3>
              {!counts ? (
                <p style={{ fontSize: 13, color: MUTED, margin: 0, display: 'flex', gap: 6, alignItems: 'center' }}>
                  {busy ? <><Loader size={13} className="spin" /> Reading…</> : 'Not read yet.'}
                </p>
              ) : recent.length === 0 ? (
                <p style={{ fontSize: 13, color: MUTED, margin: 0, lineHeight: 1.6 }}>
                  Nothing yet. Build an AI agent, put a widget on your website, and this becomes the log of
                  everybody who got in touch.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 7 }}>
                  {recent.slice(0, 12).map((e, i) => (
                    <div key={`${e.createdAt}-${i}`} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: 13 }}>
                      <span style={{ color: MUTED, fontSize: 11.5, width: 96, flexShrink: 0 }}>
                        {new Date(e.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span style={{ color: INK, minWidth: 0 }}>{e.summary || e.kind}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div style={{ ...card, background: '#f8fafc' }}>
            <div style={{ display: 'flex', gap: 9, alignItems: 'center', marginBottom: 7 }}>
              <Users size={15} color={ACCENT} />
              <h3 style={{ fontSize: 14, fontWeight: 800, color: INK, margin: 0 }}>How captures reach your contacts</h3>
            </div>
            <p style={{ fontSize: 12.5, color: MUTED, margin: 0, lineHeight: 1.65 }}>
              Anything a form or a chat captures is stored on the server first, then added to your contact list
              when you open this screen. It works that way round on purpose: your contacts are edited in this
              browser, and a server writing them at the same time would overwrite a lead the moment you had the
              app open. Nothing is ever overwritten — an address you already have is matched and left alone.
            </p>
            <button onClick={() => void (async () => {
              setMerging(true);
              const r = await mergeCaptured();
              setMerging(false);
              for (const p of r.problems ?? []) addNotification(p, 'error');
              addNotification(
                r.error
                  ? r.error
                  : `${r.added} added, ${r.matched} already in your contacts`
                    + (r.deals ? `, ${r.deals} new ${r.deals === 1 ? 'deal' : 'deals'}` : '')
                    + (r.enrolled ? `, ${r.enrolled} into follow-up` : '')
                    + '.',
                r.error ? 'error' : 'success',
              );
              void refresh();
            })()} disabled={merging} style={{
              marginTop: 11, display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 13px',
              border: `1px solid ${LINE}`, borderRadius: 9, background: '#fff', color: INK,
              fontSize: 12.5, fontWeight: 700, cursor: merging ? 'default' : 'pointer', fontFamily: 'inherit',
            }}>
              {merging ? <Loader size={13} className="spin" /> : <RefreshCw size={13} />} Pull new captures now
            </button>
          </div>
        </div>
      )}

      {tab === 'customers' && isOwner && <EngageCustomers />}
      {tab === 'fixes' && isOwner && <EngageFixes />}
      {tab === 'inbox' && <EngageInbox conversations={conversations} onChange={() => void refresh()} onRows={mergeRows} />}
      {tab === 'live' && <EngageLive onChange={() => void refresh()} />}
      {tab === 'tickets' && <EngageTickets tickets={tickets} onChange={() => void refresh()} />}
      {tab === 'forms' && <EngageBuilder kind="form" onChange={() => void refresh()} />}
      {tab === 'submissions' && <EngageSubmissions />}
      {tab === 'agents' && <EngageBuilder kind="agent" onChange={() => void refresh()} />}
      {tab === 'knowledge' && <EngageBuilder kind="article" onChange={() => void refresh()} />}
      {tab === 'widgets' && <EngageBuilder kind="widget" startNew={params.get('new') === '1'} onChange={() => void refresh()} />}
      {tab === 'meetings' && <EngageMeetings />}
      {tab === 'delivery' && <EngageDelivery />}
      {tab === 'voice' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <EngageBuilder kind="voice_agent" onChange={() => { setVoiceRev(n => n + 1); void refresh(); }} />
          {/* Re-read when an agent is saved, so a new one can be given a number at once. */}
          <PhoneCalls rev={voiceRev} />
          <CustomerJourney rev={voiceRev} />
        </div>
      )}
      {tab === 'settings' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <EngageSettings />
          <LeadRoutingPanel />
        </div>
      )}
    </div>
  );
}

/**
 * "Put chat on your website", first on the Overview (build-4 audit, job 4):
 * the one line most owners come here for was the 11th of 13 tabs. With a live
 * chat window it shows that line to copy; with none it opens Widgets on a new
 * one. Reads the real list — nothing is made until the owner saves.
 */
function ChatOnSiteCard({ onOpen }: { onOpen: (hasOne: boolean) => void }) {
  const { addNotification } = useApp();
  const [key, setKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void listOf('widget').then(r => {
      if (!alive) return;
      const rows = (r.success ? r.items ?? [] : []) as Record<string, unknown>[];
      const live = rows.find(w => w.status === 'live' && w.public_key) ?? rows.find(w => w.public_key);
      setKey(live ? String(live.public_key) : null);
    }).catch(() => { if (alive) setKey(null); });
    return () => { alive = false; };
  }, []);
  const snippet = key ? embedSnippet(key) : '';
  return (
    <div data-testid="chat-on-site" style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: '16px 18px', display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ width: 34, height: 34, borderRadius: 10, background: 'rgba(91,70,229,0.1)', color: ACCENT, display: 'grid', placeItems: 'center', flexShrink: 0 }}><Code2 size={17} /></span>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <h3 style={{ fontSize: 15, fontWeight: 800, color: INK, margin: 0 }}>Put chat on your website</h3>
          <p style={{ fontSize: 12.5, color: MUTED, margin: '2px 0 0', lineHeight: 1.5 }}>
            {key ? 'Paste this line just before </body> on every page of your site.' : 'Make your chat window, then paste one line into your site.'}
          </p>
        </div>
        {key === undefined ? <Loader size={14} className="spin" /> : (
          <button type="button" onClick={() => onOpen(!!key)} style={{ padding: '9px 14px', borderRadius: 10, border: key ? `1px solid ${LINE}` : 'none', background: key ? '#fff' : ACCENT, color: key ? INK : '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
            {key ? 'Change how it looks' : 'Make my chat window'}
          </button>
        )}
      </div>
      {key && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input readOnly value={snippet} aria-label="Chat embed code" onFocus={e => e.currentTarget.select()}
            style={{ flex: '1 1 240px', minWidth: 0, padding: '8px 10px', border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 11.5, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: MUTED, background: '#f8fafc' }} />
          <button type="button" onClick={() => {
            void navigator.clipboard.writeText(snippet)
              .then(() => addNotification('Copied. Paste it before </body> on your site.', 'success'))
              .catch(() => addNotification('Could not copy — select it from the box instead.', 'error'));
          }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', borderRadius: 10, border: 'none', background: ACCENT, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
            <Copy size={13} /> Copy code
          </button>
        </div>
      )}
    </div>
  );
}
