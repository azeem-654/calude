import { useState, useRef, useEffect, useCallback } from 'react';
import { useBusinessWords } from '../../services/useBusinessWords';
import TaskBadge from './TaskBadge';
import SupportBadge from './SupportBadge';
import CloudBadge from './CloudBadge';
import AppointmentsBadge from './AppointmentsBadge';
import CaptureMerger from './CaptureMerger';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  Search, Mail, Bell, ChevronDown, ChevronLeft,
  Share2, Star, Plus, Calendar as CalIcon, Send, Inbox, BarChart3, Moon,
  Settings as SettingsIcon, Building2, Check, ArrowLeftRight, LogOut, CreditCard, Sun,
  CheckCircle, XCircle, Info, BellOff, Crosshair, Sparkles, Users, Lock, ShieldCheck, LayoutGrid, Briefcase,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { featureReady } from '../../services/features';
import { classicChosen, setClassicLayout } from '../../services/clientFinder';
import CommandPalette from './CommandPalette';
import { NAV_GROUPS, activeGroupId, isItemActive, runsClients } from './navModel';
import { watchPulse, type Pulse } from '../../services/autopilotPulse';
import { loadSubAccounts, activeAccount, switchAccount, activeBranding } from '../../services/tenancy';
import { getSession, logout } from '../../services/auth';
import { accountName } from '../../services/greetingName';
import { isHidden, revealPath, BUSINESS_SETUP_EVENT } from '../../services/businessSetup';
import { enterApp, getTheme, leaveApp, toggleTheme } from '../../services/theme';
import { LogoMark } from '../shared/Logo';
import AiBloom from '../shared/AiBloom';
import UserFace from '../shared/UserFace';

/* ═══ SugarCRM-style top navigation + floating icon rail ═══ */

/* `icon-btn` so the phone stylesheet can shrink these; the size lives here
   because everything else about them does. */
const circleBtn: React.CSSProperties = {
  width: 36, height: 36, borderRadius: 999, border: 'none',
  backgroundColor: 'transparent', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  color: '#e8e9ee', boxShadow: 'none',
};

/** "4m ago" — a timestamp is only useful here as a distance from now. */
function relativeTime(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(s) || s < 0) return 'just now';
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24); if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function TopNav() {
  /* The open panel remembers which address it was opened from. Going somewhere
     — including with the browser's own back button — therefore closes it,
     without an effect chasing the location after the fact. */
  const [openGroup, setOpenGroup] = useState<{ id: string; where: string } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const navMenuRef = useRef<HTMLElement>(null);
  const acctRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const currentGroup = activeGroupId(location.pathname);
  /* The menus re-read which modules are shown when Settings → Features or
     the sign-up questions change them; a module opened by a link comes back
     onto the menu (services/businessSetup.ts, "hidden is never removed"). */
  const [, setFeaturesTick] = useState(0);
  useEffect(() => {
    const on = () => setFeaturesTick(n => n + 1);
    window.addEventListener(BUSINESS_SETUP_EVENT, on);
    return () => window.removeEventListener(BUSINESS_SETUP_EVENT, on);
  }, []);
  useEffect(() => { revealPath(location.pathname); }, [location.pathname]);
  const here = `${location.pathname}${location.search}`;
  const openId = openGroup?.where === here ? openGroup.id : null;
  const openPanel = (id: string | null) => setOpenGroup(id ? { id, where: here } : null);
  /* A group opens on hover, and the click that follows a moment later used to
     toggle it straight shut again — so pointing at "More" and clicking it,
     the natural thing to do, closed the menu you had just seen open. A click
     within half a second of the hover keeps it open; a later one still closes. */
  const hoverAt = useRef(0);
  const hoverOpen = (id: string) => { hoverAt.current = Date.now(); openPanel(id); };
  const clickToggle = (id: string, open: boolean) => openPanel(open && Date.now() - hoverAt.current > 500 ? null : id);
  const session = getSession();
  const isClient = session?.user.role === 'client';
  /* The install owner, not merely an agency — every customer of this product
     is an agency. */
  const isInstallOwner = session?.user.accountId == null && session?.user.role === 'agency';
  const accounts = loadSubAccounts();
  const active = activeAccount();
  const brand = activeBranding();
  const [userOpen, setUserOpen] = useState(false);
  const userRef = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState(getTheme());
  /* The signed-in app is dark unless light was chosen; the public pages
     around it are not (services/theme.ts). */
  useEffect(() => { enterApp(); return leaveApp; }, []);
  const { notificationLog, unreadNotifications, markNotificationsRead, clearNotificationLog } = useApp();
  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);

  /**
   * Publish the bar's height as --app-nav-h.
   *
   * A full-height panel underneath this needs to know how much room is left,
   * and the answer is not a constant: the bar wraps to two rows below 900px.
   * Anything using `calc(100dvh - var(--app-nav-h))` then fills the viewport
   * exactly instead of overflowing by however tall this happens to be.
   */
  /**
   * The pill row as state, not a ref.
   *
   * NavFlow measures the pills inside it, so it needs the element itself and
   * needs to be told when it arrives. A ref does not re-render, so a ref alone
   * meant the diagram measured on the one render where the row was still null
   * and never again.
   */
  const [pillRow, setPillRow] = useState<HTMLElement | null>(null);

  /**
   * Whether anything is actually running.
   *
   * The traces to the other modules carry traffic only when a project would act
   * on the next tick. An animation of data moving between modules while nothing
   * is running is a moving picture of a claim that is not true — and the quiet
   * state reads as idle, which is what it is. Shared with the dashboard panel
   * through the pulse cache, so this costs no extra request.
   */
  const [pulse, setPulse] = useState<Pulse | null>(null);
  useEffect(() => watchPulse(setPulse), []);
  const autopilotLive = (pulse?.state === 'ready' && pulse.running > 0);
  const autopilotWaiting = pulse?.state === 'ready' ? pulse.awaiting : 0;

  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const publish = () => document.documentElement.style.setProperty('--app-nav-h', `${el.offsetHeight}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /*
   * Does the bar fit on one line?
   *
   * The bar's real width is not fixed: a long workspace name, the counts on AI
   * Autopilot and the task badge, and the owner's extra menus all change it,
   * so breakpoints alone let the pills run under the icons on the right. It is
   * measured instead, and the first step that fits wins: the pills as drawn
   * (`full`), a little closer together (`tight`), a smaller, slimmer bar
   * (`compact`), then the same three with the menu folded (`data-menu="1"`):
   * Dashboard, AI Autopilot and AI Prospecting stay, and every other group —
   * with the moon, search and inbox from the corner — goes behind one "More"
   * pill. Only if even that does not fit (a phone) does the row wrap. The
   * owner, 2026-11-14: on a standard laptop at 125–150% scaling the bar took
   * two thick rows and hid the top of the icon rail; one line is what the bar
   * is meant to be.
   *
   * Its height is published as `--app-hdr-h` on <html>, so the icon rail can
   * start below it instead of sliding under it.
   *
   * The step is written straight onto the header as `data-fit`, not through
   * React state: each step has to be laid out and measured in the same frame,
   * and a re-render between them would paint the bar wrong first.
   */
  useEffect(() => {
    const header = navRef.current;
    const pills = navMenuRef.current;
    if (!header || !pills) return;
    const fits = () => {
      const cs = getComputedStyle(header);
      const gap = parseFloat(cs.columnGap || cs.gap || '0') || 0;
      const inner = header.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const kids = [...header.children].filter(k => k !== pills) as HTMLElement[];
      const others = kids.reduce((w, k) => w + k.getBoundingClientRect().width, 0) + gap * kids.length;
      const ps = getComputedStyle(pills);
      const pg = parseFloat(ps.columnGap || '0') || 0;
      const pad = (parseFloat(ps.paddingLeft) || 0) + (parseFloat(ps.paddingRight) || 0);
      /* Margins count: the two lit pills keep a gap between them (index.css). */
      const need = [...pills.children].reduce((w, k) => {
        const m = getComputedStyle(k);
        return w + (k as HTMLElement).getBoundingClientRect().width + (parseFloat(m.marginLeft) || 0) + (parseFloat(m.marginRight) || 0);
      }, 0) + pg * Math.max(0, pills.children.length - 1) + pad + 4;
      return others + need <= inner + 1;
    };
    const measure = () => {
      const publish = () => document.documentElement.style.setProperty('--app-hdr-h', `${header.offsetHeight}px`);
      /* Folded, the bar is always the slim one: with four pills there is
         room to spare, and its height was the owner's complaint. */
      for (const menu of ['0', '1'] as const) {
        header.dataset.menu = menu;
        for (const step of menu === '0' ? ['full', 'tight', 'compact'] as const : ['compact'] as const) {
          header.dataset.fit = step;
          if (fits()) { publish(); return; }
        }
      }
      header.dataset.fit = 'wrap';
      publish();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(header);
    [...header.children].forEach(k => ro.observe(k));
    [...pills.children].forEach(k => ro.observe(k));
    return () => ro.disconnect();
  }, []);
  const onProspecting = location.pathname.startsWith('/prospecting');

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (navMenuRef.current && !navMenuRef.current.contains(e.target as Node)) setOpenGroup(null);
      if (acctRef.current && !acctRef.current.contains(e.target as Node)) setAcctOpen(false);
      if (userRef.current && !userRef.current.contains(e.target as Node)) setUserOpen(false);
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
    };
    /* Escape closes whichever menu is open (audit E6-12: the account menu
       had no way out but a click elsewhere). */
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpenGroup(null); setAcctOpen(false); setUserOpen(false); setBellOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);

  /* ⌘K / Ctrl-K anywhere in the app, which is where people reach for it. */
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(v => !v);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const closePalette = useCallback(() => setPaletteOpen(false), []);

  /* The agency screens, in the menus only for somebody who runs clients (navModel runsClients). */
  const agencyWork = runsClients(isInstallOwner, session?.user.accountId);
  /* Name (or business) first and the address once; with neither, the address
     is the only line. The badge says what the account is only where that
     matters: an agency that runs clients, or a client of one — a single
     business read "AGENCY" (build-4 audit, failure 3). */
  const shownName = accountName();
  const badge = isClient ? 'Client' : agencyWork ? 'Agency' : '';
  const userCard = (
    <div style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
      <UserFace size={32} />
      <div style={{ minWidth: 0 }} data-testid="account-card">
        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#17191c', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shownName || session?.user.email || 'Your account'}</div>
        {shownName && <div style={{ fontSize: 11.5, color: '#5c6066', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{session?.user.email}</div>}
        {badge && <span style={{ display: 'inline-block', marginTop: 6, fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: isClient ? '#eceff9' : '#e9f4e6', color: isClient ? '#3e63dd' : '#3f9142', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{badge}</span>}
      </div>
    </div>
  );

  return (
    <header ref={navRef} className="app-header" data-fit="full" data-menu="0" style={{
      position: 'sticky', top: 0, zIndex: 100,
      display: 'flex', alignItems: 'center', gap: 20,
      padding: '14px 28px',
      backgroundColor: 'rgba(244,245,247,0.82)',
      backdropFilter: 'blur(14px)',
      WebkitBackdropFilter: 'blur(14px)',
    }}>
      {/* Logo — white-labeled per workspace. The mark alone: the name beside it
          cost the pill row ~170px and pushed it onto a second line, and the
          shield is the product's name in this bar the way it is in a browser tab. */}
      <NavLink to="/" title={brand.appName} aria-label={`${brand.appName} — home`} className="nav-logo" style={{ display: 'flex', alignItems: 'center', textDecoration: 'none', flexShrink: 0 }}>
        {brand.logoUrl
          ? <img src={brand.logoUrl} alt="" style={{ height: 32, maxWidth: 96, objectFit: 'contain' }} onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
          : brand.appName === 'Protected Central'
            ? <LogoMark size={36} />
            /* A white-label name with no logo uploaded: its initial on a tile,
               never somebody else's shield. */
            : <span style={{ width: 36, height: 36, borderRadius: 9, background: '#17191c', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 16, fontWeight: 800 }}>{brand.appName.trim()[0]?.toUpperCase() ?? '•'}</span>}
      </NavLink>

      {/* Sub-account switcher — agency only */}
      {active && !isClient && (
        <div ref={acctRef} style={{ position: 'relative', flexShrink: 0 }}>
          <button onClick={() => setAcctOpen(v => !v)} title={active.name}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px 6px 8px', borderRadius: 999, border: 'none', cursor: 'pointer', background: '#fff', boxShadow: '0 1px 2px rgba(23,25,28,0.08)', maxWidth: 190 }}>
            <span style={{ width: 22, height: 22, borderRadius: 7, background: active.color, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>{(active.businessName || active.name || '?')[0].toUpperCase()}</span>
            <span className="ws-name" style={{ fontSize: 12.5, fontWeight: 700, color: '#17191c', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{active.name}</span>
            <ChevronDown size={13} color="#8a8f98" style={{ transform: acctOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0 }} />
          </button>
          {acctOpen && (
            <div className="pc-menu" data-pc-menu="" style={{ position: 'absolute', top: 'calc(100% + 8px)', left: 0, background: '#fff', borderRadius: 16, padding: 6, minWidth: 250, zIndex: 300, boxShadow: '0 16px 40px -8px rgba(23,25,28,0.2)' }}>
              {agencyWork && <button onClick={() => { setAcctOpen(false); navigate('/agency'); }}
                style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '10px 12px', border: 'none', background: location.pathname === '/agency' ? '#f0f1f3' : 'none', borderRadius: 12, cursor: 'pointer', textAlign: 'left', marginBottom: 4 }}>
                <span style={{ width: 30, height: 30, borderRadius: 9, background: '#17191c', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Building2 size={15} color="#fff" /></span>
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#17191c' }}>Agency dashboard</span>
                  <span style={{ display: 'block', fontSize: 11, color: '#8a8f98' }}>Manage all clients & billing</span>
                </span>
                <ArrowLeftRight size={13} color="#8a8f98" />
              </button>}
              <div style={{ fontSize: 10, fontWeight: 700, color: '#b0b4ba', textTransform: 'uppercase', letterSpacing: '0.06em', padding: '6px 12px 4px' }}>Switch workspace</div>
              <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                {accounts.map(a => (
                  <button key={a.id} onClick={() => a.id === active.id ? setAcctOpen(false) : switchAccount(a.id)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '9px 12px', border: 'none', background: 'none', borderRadius: 12, cursor: 'pointer', textAlign: 'left' }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#f6f7f8')} onMouseLeave={e => (e.currentTarget.style.background = 'none')}>
                    <span style={{ width: 26, height: 26, borderRadius: 8, background: a.color, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>{(a.businessName || a.name || '?')[0].toUpperCase()}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#17191c', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
                      <span style={{ display: 'block', fontSize: 10.5, color: '#b0b4ba', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.businessName || a.industry || '—'}</span>
                    </span>
                    {a.id === active.id && <Check size={14} color="#17191c" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/*
        The module menu.

        Seven groups, every module inside one of them, nothing behind a "More".
        A group opens on hover so the whole product is a pointer-move away, and
        on click too, because a hover is not available on a phone. Groups of one
        (Dashboard, Reports) are plain links with no panel at all — a menu that
        opens to reveal a single row is a menu that wastes a movement.

        The panels are positioned against their own group and the row is allowed
        to wrap on a narrow screen (see index.css), so nothing is ever clipped
        by a scroll container — which is what forced the old split between the
        scrolling links and the "More" button.
      */}
      <nav
        ref={el => { navMenuRef.current = el; setPillRow(el); }}
        className="nav-pills"
        aria-label="Modules"
        onMouseLeave={() => openPanel(null)}
        style={{
          display: 'flex', alignItems: 'center', gap: 2, minWidth: 0,
          position: 'relative',
          margin: '0 auto', padding: 4, borderRadius: 999,
          backgroundColor: '#fff', boxShadow: '0 2px 10px rgba(23,25,28,0.07)',
        }}
      >
        {/*
          The traces to every other module used to be drawn here.

          They were accurate — a bus with a branch to each pill, carrying
          traffic only when something was actually running — and they still read
          as a mess: seven thin lines under a row of words, ending in mid-air
          wherever a pill happened to sit, competing with the nav they were
          describing. A diagram that needs explaining is not doing its job in
          40px of chrome.

          The idea it was carrying now lives on the pill itself, where it costs
          nothing and cannot collide with anything.
        */}

        {NAV_GROUPS.map((group, gi) => {
          /* Two rules, and they are different: `agencyOnly` keeps a client login
             out of the agency's screens, `ownerOnly` keeps every customer —
             agencies included — out of the operator's. */
          const items = group.items
            .filter(i => !(i.agencyOnly && isClient))
            .filter(i => !(i.ownerOnly && !isInstallOwner))
            .filter(i => !(i.forAgencies && !agencyWork))
            /* Switched off in Settings → Features, or never on for this kind
               of business (services/businessSetup.ts). Search still finds it. */
            .filter(i => !isHidden(i.path));
          if (items.length === 0) return null;
          /* AI Prospecting has a pill of its own beside AI Autopilot, so the
             Customers pill is not lit as well while it is open. */
          const on = currentGroup === group.id && !(group.id === 'customers' && onProspecting);
          const open = openId === group.id;

          const pill: React.CSSProperties = {
            display: 'flex', alignItems: 'center', gap: 4,
            padding: '8px 14px', borderRadius: 999, border: 'none', cursor: 'pointer',
            fontSize: 13, fontWeight: on ? 700 : 500, fontFamily: 'inherit',
            whiteSpace: 'nowrap', textDecoration: 'none',
            color: on ? '#fff' : '#3b3f45',
            backgroundColor: on ? '#17191c' : 'transparent',
            boxShadow: on ? '0 3px 10px rgba(23,25,28,0.28)' : 'none',
            transition: 'background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease',
            letterSpacing: '-0.01em',
          };

          /*
           * One pill is not like the others.
           *
           * AI Autopilot is the module that does the work; everything else on
           * this row is somewhere to go and inspect, or overrule, what it did.
           * A pill of the same size and weight as "Reports" says the opposite,
           * so this one is bigger, fully round, lit, and wired to its
           * neighbours — the signal is what the module actually does, reaching
           * out into the other modules on a schedule.
           */
          const hero = group.id === 'autopilot';
          if (hero) {
            return [
              <NavLink
                key={group.id}
                data-nav-group={group.id}
                to={group.path ?? '/autopilot'}
                onPointerEnter={e => { if (e.pointerType === 'mouse') openPanel(null); }}
                className={`pill-link nav-hero${on ? ' nav-hero-on' : ''}${autopilotLive ? ' nav-hero-live' : ''}`}
                data-noinvert
                style={{
                  ...pill,
                  padding: '5px 20px 5px 5px',
                  fontSize: 14.5,
                  fontWeight: 700,
                  color: '#111827',
                  backgroundColor: 'transparent',
                  boxShadow: 'none',
                  gap: 9,
                }}
              >
                {/*
                  The bloom in its glass lens (the owner's reference video).
                  It keeps moving because the module never stops — the cron
                  runs every five minutes whether or not anybody is looking —
                  and the *rate* carries the real state: it opens faster when a
                  project would act on the next tick.
                */}
                <AiBloom size={34} fast={autopilotLive} />
                {group.label}
                {autopilotWaiting > 0 && (
                  <span className="nav-hero-count" aria-label={`${autopilotWaiting} waiting for you`}>
                    {autopilotWaiting}
                  </span>
                )}
              </NavLink>,
              /* AI Prospecting, lit the same way: it is the other module that
                 goes and does the work — finding the people Autopilot writes to. */
              <NavLink
                key="prospecting"
                data-nav-group="prospecting"
                to="/prospecting"
                onPointerEnter={e => { if (e.pointerType === 'mouse') openPanel(null); }}
                className={`pill-link nav-hero nav-hero-prospect${onProspecting ? ' nav-hero-on' : ''}`}
                data-noinvert
                style={{ ...pill, padding: '5px 20px 5px 5px', fontSize: 14.5, fontWeight: 700, color: '#111827', backgroundColor: 'transparent', boxShadow: 'none', gap: 9 }}
              >
                <AiBloom size={34} />
                AI Prospecting
              </NavLink>,
            ];
          }

          if (group.path) {
            return (
              <NavLink
                key={group.id}
                data-nav-group={group.id}
                to={group.path}
                end={group.path === '/'}
                onPointerEnter={e => { if (e.pointerType === 'mouse') openPanel(null); }}
                className={`pill-link${on ? ' pill-active' : ''}${group.id === 'home' ? '' : ' nav-fold'}`}
                style={pill}
              >
                {group.label}
              </NavLink>
            );
          }

          return (
            /* Opening on pointerenter only when the pointer is a mouse.
               A tap fires pointerenter too, so without the check the tap opened
               the panel and the click that followed it closed it again — the
               menu was unusable on a phone. */
            <div key={group.id} className="nav-group nav-fold" style={{ position: 'relative', flexShrink: 0 }}
              onPointerEnter={e => { if (e.pointerType === 'mouse') hoverOpen(group.id); }}>
              <button
                type="button"
                data-nav-group={group.id}
                aria-haspopup="true"
                aria-expanded={open}
                onClick={() => clickToggle(group.id, open)}
                onKeyDown={e => { if (e.key === 'Escape') openPanel(null); }}
                className={`pill-link${on ? ' pill-active' : ''}`}
                style={pill}
              >
                {group.label}
                <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
              </button>

              {open && (
                /*
                 * The wrapper starts flush at the bottom of the pill; the card
                 * inside it is what sits 8px lower.
                 *
                 * It used to be `top: calc(100% + 8px)`, which put 8px of dead
                 * space between the nav and the menu. The pointer crossed that
                 * gap on its way down, left the nav, and `onMouseLeave` shut the
                 * panel — so reaching the menu took two or three attempts. The
                 * gap is still there to look at; there is simply nothing to fall
                 * through any more.
                 */
                <div
                  style={{
                    position: 'absolute', top: '100%', paddingTop: 8, zIndex: 300,
                    /* Anchored by where the group sits in the row: a 288px card
                       centred under the first or last pill hangs off the side of
                       the bar on anything but a very wide screen. */
                    ...(gi <= 1
                      ? { left: 0 }
                      : gi >= NAV_GROUPS.length - 2
                        ? { right: 0 }
                        : { left: '50%', transform: 'translateX(-50%)' }),
                  }}
                >
                <div
                  className="nav-panel pc-menu"
                  role="menu"
                  aria-label={group.label}
                  style={{
                    backgroundColor: '#fff', borderRadius: 20, padding: 8, width: 288,
                    boxShadow: '0 16px 40px -8px rgba(23,25,28,0.18)',
                  }}
                >
                  {items.map(item => {
                    const Icon = item.icon;
                    const here = isItemActive(location.pathname, item);
                    return (
                      <button
                        key={item.path}
                        type="button"
                        role="menuitem"
                        onClick={() => { openPanel(null); navigate(item.path); }}
                        className="more-nav-item"
                        style={{
                          display: 'flex', alignItems: 'center', gap: 12, width: '100%',
                          padding: '10px 12px', borderRadius: 14, border: 'none', cursor: 'pointer',
                          textAlign: 'left', backgroundColor: here ? '#17191c' : 'transparent',
                        }}
                      >
                        <span style={{
                          width: 34, height: 34, borderRadius: 999, flexShrink: 0,
                          backgroundColor: here ? 'rgba(255,255,255,0.14)' : '#f0f1f3',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                          <Icon size={15} color={here ? '#fff' : '#17191c'} strokeWidth={2} />
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: here ? '#fff' : '#17191c', letterSpacing: '-0.01em' }}>{item.label}</span>
                          <span style={{ display: 'block', fontSize: 11, color: here ? 'rgba(255,255,255,0.6)' : '#8a8f98', marginTop: 1, lineHeight: 1.35 }}>{item.desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                </div>
              )}
            </div>
          );
        })}

        {/* "More": every folded group in one panel, shown only when the bar
            folds its menu (data-menu="1", index.css). Its own pill is lit when
            the screen open is one of them, so you can still see where you are. */}
        {(() => {
          const folded = NAV_GROUPS
            .filter(g => g.id !== 'home' && g.id !== 'autopilot')
            .map(g => ({ ...g, items: g.items.filter(i => !(i.agencyOnly && isClient)).filter(i => !(i.ownerOnly && !isInstallOwner)).filter(i => !(i.forAgencies && !agencyWork)).filter(i => !isHidden(i.path)) }))
            .filter(g => g.items.length > 0 || g.path);
          const open = openId === 'more';
          const on = folded.some(g => g.id === currentGroup) && !onProspecting;
          const go = (path: string) => { openPanel(null); navigate(path); };
          return (
            <div className="nav-group nav-more" style={{ position: 'relative', flexShrink: 0 }}
              onPointerEnter={e => { if (e.pointerType === 'mouse') hoverOpen('more'); }}>
              <button type="button" data-nav-group="more" aria-haspopup="true" aria-expanded={open}
                onClick={() => clickToggle('more', open)}
                onKeyDown={e => { if (e.key === 'Escape') openPanel(null); }}
                className={`pill-link${on ? ' pill-active' : ''}`}
                style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 999, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: on ? 700 : 600, fontFamily: 'inherit', whiteSpace: 'nowrap', color: on ? '#fff' : '#3b3f45', backgroundColor: on ? '#17191c' : 'transparent' }}>
                <LayoutGrid size={14} /> More
                <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
              </button>
              {open && (
                <div className="nav-more-drop" style={{ position: 'absolute', top: '100%', right: 0, paddingTop: 8, zIndex: 300 }}>
                  <div className="nav-panel nav-more-panel" role="menu" aria-label="More">
                    <div className="nav-more-cols">
                      {folded.map(g => (
                        <div key={g.id} className="nav-more-col">
                          {g.path
                            ? <button type="button" role="menuitem" className="nav-more-head is-link" onClick={() => go(g.path!)}>{g.label}</button>
                            : <span className="nav-more-head">{g.label}</span>}
                          {g.items.map(item => {
                            const Icon = item.icon;
                            const here = isItemActive(location.pathname, item);
                            return (
                              <button key={item.path} type="button" role="menuitem" className={`nav-more-item${here ? ' is-here' : ''}`} onClick={() => go(item.path)} title={item.desc}>
                                <Icon size={14} strokeWidth={2} /> <span>{item.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                    {/* The corner icons the folded bar hides. */}
                    <div className="nav-more-foot">
                      <button type="button" role="menuitem" onClick={() => { openPanel(null); setPaletteOpen(true); }}><Search size={14} /> Search <kbd>⌘K</kbd></button>
                      <button type="button" role="menuitem" onClick={() => go('/conversations')}><Mail size={14} /> Inbox</button>
                      <button type="button" role="menuitem" onClick={() => { setTheme(toggleTheme()); }}>{theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />} {theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </nav>

      {/*
        Right: the corner, as one dark pill — the owner's reference: a lit
        "+" to make something, a divider, the outline icons, and the person's
        face at the end (their photo, or their illustrated avatar).
      */}
      <div className="nav-corner">
        <QuickCreate />
        <span className="nav-corner-div" aria-hidden="true" />
        {/* `nav-glance`: on a phone (html.pc-mobile) these four sit in Menu →
            At a glance instead — with their counts lit, the corner was 286px
            on a 360px phone and pushed Notifications and the account off the
            screen (2026-12-04). `display: contents` keeps the desktop row as it was. */}
        <span className="nav-glance" style={{ display: 'contents' }}><CloudBadge /></span>
        {/* Office / Software (docs/claude/office.md): the AI office and back. Incubated as `office-mode`. */}
        {featureReady('office-mode') && !featureReady('protron-sun') && (location.pathname === '/office'
          ? <button title="Software mode — back to the app" aria-label="Software mode" onClick={() => (window.history.state?.idx ? navigate(-1) : navigate('/'))} className="icon-btn nav-opt" style={circleBtn}><LayoutGrid size={18} strokeWidth={1.8} /></button>
          : <button title="Office mode — your AI staff" aria-label="Office mode" onClick={() => navigate('/office')} className="icon-btn nav-opt" style={circleBtn}><Briefcase size={18} strokeWidth={1.8} /></button>)}
        <button title={theme === 'dark' ? 'Light mode' : 'Dark mode'} aria-label={theme === 'dark' ? 'Light mode' : 'Dark mode'} data-noinvert onClick={() => setTheme(toggleTheme())} className="icon-btn nav-opt" style={circleBtn}>
          {theme === 'dark' ? <Sun size={18} strokeWidth={1.8} /> : <Moon size={18} strokeWidth={1.8} />}
        </button>
        <button
          title="Go to a module (⌘K)"
          aria-label="Go to a module"
          onClick={() => setPaletteOpen(true)}
          className="icon-btn nav-opt" style={circleBtn}
        >
          <Search size={18} strokeWidth={1.8} />
        </button>
        <button title="Inbox" aria-label="Inbox" onClick={() => navigate('/conversations')} className="icon-btn nav-opt" style={circleBtn}>
          <Mail size={18} strokeWidth={1.8} />
        </button>

        <span className="nav-glance" style={{ display: 'contents' }}>
          <TaskBadge style={circleBtn} />
          <AppointmentsBadge style={circleBtn} />
          <SupportBadge style={circleBtn} />
        </span>
        <CaptureMerger />

        {/* The bell used to carry a hardcoded red dot and open nothing at all —
            a permanent claim of unread news with no way to read it. The dot is
            now the real unread count, and pressing it shows what they were. */}
        <div ref={bellRef} style={{ position: 'relative', flexShrink: 0 }}>
          <button
            title="Notifications"
            aria-label={unreadNotifications ? `Notifications, ${unreadNotifications} unread` : 'Notifications'}
            aria-haspopup="true"
            aria-expanded={bellOpen}
            onClick={() => { setBellOpen(v => { if (!v) markNotificationsRead(); return !v; }); }}
            className="icon-btn" style={{ ...circleBtn, position: 'relative' }}
          >
            <Bell size={18} strokeWidth={1.8} />
            {unreadNotifications > 0 && (
              <span style={{ position: 'absolute', top: 7, right: 8, width: 7, height: 7, borderRadius: 999, backgroundColor: '#ff5a6e', border: '2px solid #1c1c22', boxSizing: 'content-box' }} />
            )}
          </button>

          {bellOpen && (
            <div role="menu" aria-label="Notifications" className="pc-menu" style={{
              position: 'absolute', top: 'calc(100% + 8px)', right: 0, zIndex: 300,
              width: 320, maxWidth: 'calc(100vw - 24px)',
              backgroundColor: '#fff', borderRadius: 18, padding: 8,
              boxShadow: '0 16px 40px -8px rgba(23,25,28,0.22)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px 8px' }}>
                <span style={{ fontSize: 12.5, fontWeight: 800, color: '#17191c' }}>Notifications</span>
                {notificationLog.length > 0 && (
                  <button onClick={clearNotificationLog}
                    style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: 11.5, fontWeight: 600, color: '#8a8f98', padding: 0, fontFamily: 'inherit' }}>
                    Clear
                  </button>
                )}
              </div>

              {notificationLog.length === 0 ? (
                <div style={{ padding: '26px 16px', textAlign: 'center' }}>
                  <BellOff size={20} color="#c7cbd1" strokeWidth={2} />
                  <p style={{ fontSize: 12.5, color: '#8a8f98', margin: '8px 0 0', lineHeight: 1.5 }}>
                    Nothing yet. Sends, alerts and finished jobs show up here.
                  </p>
                </div>
              ) : (
                <div style={{ maxHeight: 340, overflowY: 'auto' }}>
                  {notificationLog.map(n => {
                    const Icon = n.type === 'error' ? XCircle : n.type === 'info' ? Info : CheckCircle;
                    const tint = n.type === 'error' ? '#e5484d' : n.type === 'info' ? '#3b82f6' : '#16a34a';
                    return (
                      <div key={n.id} style={{ display: 'flex', gap: 9, padding: '9px 10px', borderRadius: 12, alignItems: 'flex-start' }}>
                        <Icon size={14} color={tint} strokeWidth={2.2} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span style={{ minWidth: 0, flex: 1 }}>
                          <span style={{ display: 'block', fontSize: 12.5, color: '#17191c', lineHeight: 1.45, wordBreak: 'break-word' }}>{n.message}</span>
                          <span style={{ display: 'block', fontSize: 10.5, color: '#b0b4ba', marginTop: 2 }}>{relativeTime(n.at)}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
        <div ref={userRef} style={{ position: 'relative', flexShrink: 0 }}>
          {/* The Protected Central shield in the corner (owner's brief,
              2026-11-13), opening onto how the workspace is protected and the
              account menu. Only claims docs/SECURITY.md §7 allows — never
              "end-to-end", "unhackable" or "all data encrypted at rest". */}
          <button onClick={() => setUserOpen(v => !v)} className="nav-me nav-shield" aria-label="Your account and security" title="Protected by Protected Central — your account">
            <LogoMark size={34} />
            <span className="nav-shield-lock" aria-hidden><Lock size={10} strokeWidth={3} /></span>
          </button>
          {userOpen && (
            <div className="pc-menu" data-pc-menu="" role="menu" aria-label="Your account" style={{ position: 'absolute', top: 'calc(100% + 8px)', right: 0, background: '#fff', borderRadius: 16, padding: 6, minWidth: 220, width: 300, maxWidth: 'calc(100vw - 24px)', zIndex: 300, boxShadow: '0 16px 40px -8px rgba(23,25,28,0.2)' }}>
              {/* Who is signed in comes first (audit E6-12); how the account
                  is protected is one press further, under its own heading. */}
              {userCard}
              <details style={{ margin: '0 4px 4px' }}>
                <summary style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 8px', borderRadius: 10, cursor: 'pointer', color: '#374151', fontSize: 13, fontWeight: 500, listStyle: 'none' }}>
                  <ShieldCheck size={14} /> How we protect you
                </summary>
              <div style={{ margin: '4px 0 0', padding: '12px 12px 10px', borderRadius: 12, background: 'linear-gradient(135deg, #0f172a, #1e1b4b)', color: '#e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 800, color: '#fff' }}>
                  <ShieldCheck size={16} color="#4ade80" /> Protected by Protected Central
                </div>
                <ul style={{ margin: '8px 0 6px', paddingLeft: 18, fontSize: 11.5, lineHeight: 1.55, display: 'grid', gap: 2 }}>
                  <li>Everything you send and receive here travels over HTTPS.</li>
                  <li>Your contacts and data are walled off from every other workspace, checked on our server.</li>
                  <li>Connected passwords and API keys are encrypted (AES-256-GCM) and never shown back.</li>
                  <li>Your session sits in a cookie page scripts cannot read; optional 2-step sign-in.</li>
                </ul>
                <NavLink to="/security" onClick={() => setUserOpen(false)} style={{ fontSize: 11.5, fontWeight: 700, color: '#a5b4fc', textDecoration: 'none' }}>Security &amp; privacy settings →</NavLink>
              </div>
              </details>
              <NavLink to="/billing" onClick={() => setUserOpen(false)} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 12px', borderRadius: 10, textDecoration: 'none', color: '#374151', fontSize: 13, fontWeight: 500 }}>
                <CreditCard size={14} /> Billing & subscription
              </NavLink>
              {!isClient && (
                <NavLink to="/settings" onClick={() => setUserOpen(false)} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 12px', borderRadius: 10, textDecoration: 'none', color: '#374151', fontSize: 13, fontWeight: 500 }}>
                  <SettingsIcon size={14} /> Settings
                </NavLink>
              )}
              {/* Shown to whoever chose the old layout (Finder/FinderNav.tsx offers it to the install owner). */}
              {classicChosen() && (
                <button type="button" onClick={() => setClassicLayout(false)} style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 12px', border: 'none', background: 'none', borderRadius: 10, cursor: 'pointer', color: '#374151', fontSize: 13, fontWeight: 500, textAlign: 'left' }}>
                  <Crosshair size={14} /> Back to the client finder
                </button>
              )}
              <button onClick={() => { logout().then(() => window.location.reload()); }} style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 12px', border: 'none', background: 'none', borderRadius: 10, cursor: 'pointer', color: '#e5484d', fontSize: 13, fontWeight: 600, textAlign: 'left' }}>
                <LogOut size={14} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
      {paletteOpen && <CommandPalette onClose={closePalette} isClient={isClient} />}
    </header>
  );
}

/**
 * The lit "+" at the start of the corner: the things somebody starts most,
 * one press away. Each goes to the screen that already makes it — nothing
 * here creates a record on its own.
 */
function QuickCreate() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const { profile } = useBusinessWords();
  const items: { label: string; desc: string; to: string; icon: typeof Plus }[] = [
    { label: 'New AI Autopilot business workspace', desc: 'Describe it in a sentence', to: '/autopilot?new=1', icon: Sparkles },
    { label: 'Find prospects', desc: 'AI Prospecting, live', to: '/prospecting', icon: Crosshair },
    { label: 'New email campaign', desc: 'Write, schedule and send', to: '/marketing?new=campaign', icon: Send },
    { label: `Add ${profile?.person ?? 'customer'}`, desc: 'Name and email, that is all', to: '/contacts?add=1', icon: Users },
    { label: 'Calendar', desc: 'Book a meeting', to: '/calendar', icon: CalIcon },
  ];
  return (
    <div ref={ref} className="nav-plus-wrap" style={{ position: 'relative', flexShrink: 0 }}>
      <button type="button" className="nav-plus" aria-label="Create something new" title="Create something new"
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <Plus size={18} strokeWidth={2.2} />
      </button>
      {open && (
        <div role="menu" aria-label="Create" className="nav-plus-menu">
          {items.map(it => (
            <button key={it.to} type="button" role="menuitem" onClick={() => { setOpen(false); navigate(it.to); }}>
              <span className="nav-plus-ic"><it.icon size={15} /></span>
              <span><b>{it.label}</b><small>{it.desc}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Floating left icon rail — grouped quick actions ── */
export function IconRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const [theme, setTheme] = useState(getTheme());

  const railBtn = (active: boolean): React.CSSProperties => ({
    width: 38, height: 38, borderRadius: 999, border: 'none', cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    backgroundColor: active ? '#17191c' : 'transparent',
    color: active ? '#fff' : '#3b3f45',
    transition: 'background-color 0.13s ease, color 0.13s ease',
    flexShrink: 0,
  });

  const groups: { icon: typeof Plus; tip: string; path?: string; onClick: () => void }[][] = [
    /* Navigate & share */
    [
      { icon: ChevronLeft, tip: 'Go back', onClick: () => window.history.back() },
      { icon: Share2, tip: 'Copy link to this view', onClick: () => { navigator.clipboard?.writeText(window.location.href).catch(() => {}); } },
    ],
    /* Create */
    [
      /* Each icon is what it opens (audit E6-11: Contacts was a "+", the
         Inbox a phone, Reports a warning triangle). */
      { icon: Users, tip: 'Contacts', path: '/contacts', onClick: () => navigate('/contacts') },
      { icon: Send, tip: 'Email campaigns', path: '/marketing', onClick: () => navigate('/marketing') },
      { icon: CalIcon, tip: 'Calendar', path: '/calendar', onClick: () => navigate('/calendar') },
    ],
    /* Monitor */
    [
      { icon: Inbox, tip: 'Inbox', path: '/conversations', onClick: () => navigate('/conversations') },
      { icon: BarChart3, tip: 'Reports', path: '/analytics', onClick: () => navigate('/analytics') },
      /* Reviews is in the incubator (2026-11-18): no button where it is not open. */
      ...(featureReady('reviews') ? [{ icon: Star, tip: 'Reviews', path: '/reputation', onClick: () => navigate('/reputation') }] : []),
    ],
  ];

  return (
    /* Centred in the space between the top bar and Protron's button at the
       bottom left, not in the whole window: on a short laptop screen the
       window's middle put the rail's top under the bar and its foot under the
       button (owner, 2026-11-14). The box spans that space and lets clicks
       through; only the two pods take them. index.css shrinks it on short
       screens. */
    <div className="icon-rail" style={{
      position: 'fixed', left: 14, top: 'calc(var(--app-hdr-h, 76px) + 10px)', bottom: 118, zIndex: 90,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10,
      pointerEvents: 'none',
    }}>
      {/* Grouped capsule */}
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
        padding: 6, borderRadius: 999, backgroundColor: '#fff',
        boxShadow: '0 4px 16px rgba(23,25,28,0.08)',
      }}>
        {groups.map((group, gi) => (
          <div key={gi} className="rail-grp" data-g={gi} style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
            {gi > 0 && <div className="rail-sep" style={{ width: 22, height: 1, backgroundColor: '#ecedf0', margin: '3px 0' }} />}
            {group.map(({ icon: Icon, tip, path, onClick }) => {
              const active = !!path && (path === '/' ? location.pathname === '/' : location.pathname.startsWith(path));
              return (
                /* The tooltip is drawn by CSS from data-tip, which no screen
                   reader announces — aria-label carries the same words. */
                <button key={tip} type="button" className="rail-btn" data-tip={tip} aria-label={tip} aria-current={active ? 'page' : undefined} onClick={onClick} style={railBtn(active)}>
                  <Icon size={15} strokeWidth={2} />
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Settings + theme, separate pod */}
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
        padding: 6, borderRadius: 999, backgroundColor: '#fff',
        boxShadow: '0 4px 16px rgba(23,25,28,0.08)',
      }}>
        <button type="button" className="rail-btn" data-tip="Settings" aria-label="Settings" aria-current={location.pathname.startsWith('/settings') ? 'page' : undefined} onClick={() => navigate('/settings')}
          style={railBtn(location.pathname.startsWith('/settings'))}>
          <SettingsIcon size={15} strokeWidth={2} />
        </button>
        <button type="button" className="rail-btn" data-tip={theme === 'dark' ? 'Light mode' : 'Dark mode'} aria-label={theme === 'dark' ? 'Light mode' : 'Dark mode'} data-noinvert
          onClick={() => setTheme(toggleTheme())}
          style={{ ...railBtn(false), backgroundColor: '#17191c', color: '#fff' }}>
          {theme === 'dark' ? <Sun size={15} strokeWidth={2} /> : <Moon size={15} strokeWidth={2} />}
        </button>
      </div>
    </div>
  );
}
