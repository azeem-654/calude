/**
 * Support on a phone (owner, 2026-12-03): one place to answer customers from
 * the same app the business is run from — the separate "PC Support" app is
 * retired. In the teal of the owner's references: a search, quick filters, and
 * one list of the people who wrote in (chats, live-help requests, tickets),
 * newest first, each opening the full conversation or ticket.
 *
 * It reads the support desk's own lists (services/engagement.ts) and the
 * waiting counts the bottom bar already watches; nothing here is made up, and
 * an empty desk says how to get the first message.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, LayoutGrid, LifeBuoy, Loader, MessagesSquare, Search } from 'lucide-react';
import { listConversations, listTickets } from '../../services/engagement';
import { refreshSupport, watchSupport, type SupportPulse } from '../../services/supportPulse';
import './mobile.css';

type Filter = 'all' | 'waiting' | 'live' | 'tickets';

interface Row {
  key: string; kind: 'chat' | 'ticket'; to: string; who: string; text: string; at: string;
  tone: 'wait' | 'live' | 'ok' | 'idle'; status: string; waiting: boolean; live: boolean; open: boolean;
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

function ago(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function chatRow(c: Record<string, unknown>): Row {
  const closed = str(c.status) === 'closed' || str(c.status) === 'resolved';
  const live = str(c.channel) === 'live' && !closed;
  const waiting = !closed && !!c.needsHumanSince;
  const ai = str(c.handledBy) === 'ai';
  return {
    key: `c:${str(c.id)}`, kind: 'chat', to: `/engagement?tab=inbox&c=${encodeURIComponent(str(c.id))}`,
    who: str(c.personName) || str(c.personEmail) || 'A visitor',
    text: str(c.aiSummary) || str(c.subject) || str(c.intent) || 'Chat',
    at: str(c.lastAt) || str(c.updatedAt) || str(c.createdAt),
    tone: live ? 'live' : waiting ? 'wait' : closed ? 'idle' : 'ok',
    status: live ? 'Live help' : waiting ? 'Waiting for you' : closed ? 'Closed' : ai ? 'AI is answering' : 'Open',
    waiting, live, open: !closed,
  };
}

function ticketRow(t: Record<string, unknown>): Row {
  const st = str(t.status) || 'open';
  const open = st !== 'resolved' && st !== 'closed';
  return {
    key: `t:${str(t.id)}`, kind: 'ticket', to: `/engagement?tab=tickets&t=${encodeURIComponent(str(t.id))}`,
    who: str(t.personName) || str(t.personEmail) || 'A customer',
    text: `${str(t.reference) ? `${str(t.reference)} · ` : ''}${str(t.subject) || 'Ticket'}`,
    at: str(t.updatedAt) || str(t.createdAt),
    tone: st === 'open' ? 'wait' : open ? 'ok' : 'idle',
    status: st === 'in_progress' ? 'In progress' : st === 'waiting' ? 'Waiting on customer' : st === 'open' ? 'New ticket' : st[0].toUpperCase() + st.slice(1),
    waiting: st === 'open', live: false, open,
  };
}

export default function MobileSupport() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [pulse, setPulse] = useState<SupportPulse | null>(null);
  useEffect(() => watchSupport(setPulse), []);

  const load = useCallback(async () => {
    const [c, t] = await Promise.all([listConversations(), listTickets()]);
    if (!c.success && !t.success) { setError(str(c.error) || str(t.error) || 'Support could not be loaded.'); setRows([]); return; }
    setError('');
    const list = [
      ...((c.conversations as Record<string, unknown>[] | undefined) ?? []).map(chatRow),
      ...((t.tickets as Record<string, unknown>[] | undefined) ?? []).map(ticketRow),
    ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    setRows(list);
  }, []);

  /* Fresh on open and every 20 s while open — the same pace as the bar's count. */
  useEffect(() => {
    const first = window.setTimeout(() => { void load(); refreshSupport(); }, 0);
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 20_000);
    return () => { window.clearTimeout(first); window.clearInterval(id); };
  }, [load]);

  const counts = useMemo(() => {
    const r = rows ?? [];
    return { waiting: r.filter(x => x.waiting && x.kind === 'chat').length, live: r.filter(x => x.live).length, tickets: r.filter(x => x.kind === 'ticket' && x.open).length };
  }, [rows]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows ?? []).filter(r => {
      if (filter === 'waiting' && !(r.waiting && r.kind === 'chat')) return false;
      if (filter === 'live' && !r.live) return false;
      if (filter === 'tickets' && !(r.kind === 'ticket' && r.open)) return false;
      return !needle || `${r.who} ${r.text} ${r.status}`.toLowerCase().includes(needle);
    }).slice(0, 80);
  }, [rows, q, filter]);

  const chips: { id: Filter; label: string; n?: number }[] = [
    { id: 'all', label: 'Everything' },
    { id: 'waiting', label: 'Waiting for you', n: counts.waiting || (pulse?.state === 'ready' ? pulse.conversations.count : 0) },
    { id: 'live', label: 'Live help', n: counts.live },
    { id: 'tickets', label: 'Open tickets', n: counts.tickets },
  ];

  return (
    <div className="pm pm-screen" data-noinvert="" data-testid="mobile-support">
      <div className="pm-support-top">
        <h1 className="pm-title">Support</h1>
        <div className="pm-support-row">
          <label className="pm-search">
            <Search size={18} aria-hidden />
            <span className="pm-sr">Search conversations and tickets</span>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search people or messages…" enterKeyHint="search" />
          </label>
          {/* Words, not a sliders icon that read as a filter (mobile audit #29). */}
          <Link to="/engagement" className="pm-round-white pm-desk" aria-label="The full support desk: settings, widgets, forms and more">
            <LayoutGrid size={18} aria-hidden /><span aria-hidden>Desk</span>
          </Link>
        </div>
      </div>

      <div className="pm-sub">Show</div>
      <div className="pm-chips" role="group" aria-label="Show">
        {chips.map(c => (
          <button key={c.id} type="button" className="pm-chip" aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>
            {c.label}{c.n ? <b>{c.n}</b> : null}
          </button>
        ))}
      </div>

      {rows === null ? (
        <div className="pm-empty"><Loader size={20} className="spin" aria-hidden /><div>Loading…</div></div>
      ) : error ? (
        <div className="pm-empty" role="alert">{error}</div>
      ) : shown.length === 0 ? (
        <div className="pm-empty" data-testid="support-empty">
          {rows.length === 0
            ? <>Nobody has written in yet. When a customer chats on your website, fills in a form or raises a ticket, it shows up here.</>
            : q ? <>Nothing matches “{q}”.</> : <>Nothing here right now.</>}
        </div>
      ) : (
        <div data-testid="support-list">
          {shown.map(r => (
            <Link key={r.key} to={r.to} className="pm-item">
              <span className="pm-avatar" aria-hidden>{r.who.trim()[0]?.toUpperCase() ?? '?'}</span>
              <span className="pm-item-main">
                <span className="pm-item-top">
                  <span className="pm-item-name">{r.who}</span>
                  <span className="pm-item-time">{ago(r.at)}</span>
                </span>
                <span className="pm-item-text">{r.text}</span>
                <span className="pm-status" data-tone={r.tone}>{r.kind === 'ticket' ? 'Ticket · ' : ''}{r.status}</span>
              </span>
            </Link>
          ))}
        </div>
      )}

      <Link to="/engagement" className="pm-help-card">
        <span className="pm-help-ic"><MessagesSquare size={22} /></span>
        <span style={{ flex: 1 }}><b style={{ fontWeight: 600 }}>The full support desk</b><span className="pm-row-sub">Your chat widget, forms, AI agents, knowledge and settings</span></span>
        <ChevronRight size={18} />
      </Link>
      {window.ProtectedCentralChat && (
        <button type="button" className="pm-help-card" style={{ width: '100%', border: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
          onClick={() => window.ProtectedCentralChat?.open('home')}>
          <span className="pm-help-ic"><LifeBuoy size={22} /></span>
          <span style={{ flex: 1 }}><b style={{ fontWeight: 600 }}>Need help with the app?</b><span className="pm-row-sub">Chat with us — we keep the context, so you never repeat yourself</span></span>
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}
