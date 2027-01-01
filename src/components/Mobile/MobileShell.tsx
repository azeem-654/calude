/**
 * The phone's frame around every signed-in screen (owner, 2026-12-03: "the
 * interface on my mobile app was so messed up — it is designed for a web
 * view"). Drawn only at phone width (services/phone.ts); App.tsx loads it,
 * and the screens beside it, as their own download only then, so a desktop
 * never pays for it and a cheap phone never downloads the desktop dashboard.
 *
 * The owner and everyone else get different bars (owner, 2026-12-03: "it's
 * the owner account only which is prioritizing the support section"). The
 * install owner answers the platform's customers from the phone, so Support
 * is a tab with its waiting count, and Menu opens on the support desk and
 * Problem fixes. A customer runs their business: Deals instead of Support,
 * and their own support desk stays one tap away in Menu.
 *
 * It does three things:
 *  - sets `html.pc-mobile`, under which mobile.css folds the header into one
 *    row and moves the floating help, report and assistant buttons away;
 *  - draws the bottom bar: Home, Support, Contacts, Menu;
 *  - draws Menu: at a glance (the cloud, deal tasks, bookings and, for a
 *    customer, support — the top bar's badges, which do not fit a phone's
 *    header), every module (the same list as the top bar, the same rules
 *    for who sees what), help and live chat, report a problem, light / dark /
 *    match phone, and sign out.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bug, CalendarCheck, ChevronRight, Cloud, CloudOff, Crosshair, Home, ListChecks, Inbox, LayoutDashboard, LifeBuoy, LogOut, Menu, MessageCircle, Send, Settings as SettingsIcon, TrendingUp, Users, Wrench, X } from 'lucide-react';
import { NAV_GROUPS, runsClients } from '../Layout/navModel';
import { isHidden, BUSINESS_SETUP_EVENT } from '../../services/businessSetup';
import { getSession, logout } from '../../services/auth';
import { getThemeChoice, setThemeChoice, type ThemeChoice } from '../../services/theme';
import { supportSummary, watchSupport, type SupportPulse } from '../../services/supportPulse';
import { useApp } from '../../context/AppContext';
import { pendingTasks, taskSummary } from '../../services/dealTasks';
import { cloudTone, runningText, sinceText, useCloud } from '../../services/cloudPulse';
import { listRemoteBookings } from '../../services/booking';
import { isOwnerSession } from './who';
import { clientFinder } from '../../services/clientFinder';
import './mobile.css';

interface Tab { id: string; label: string; to: string; icon: typeof Home; match: (p: string) => boolean }
const HOME: Tab = { id: 'home', label: 'Home', to: '/', icon: Home, match: p => p === '/' };
const SUPPORT: Tab = { id: 'support', label: 'Support', to: '/support', icon: MessageCircle, match: p => p === '/support' || p.startsWith('/engagement') || p.startsWith('/conversations') };
const CONTACTS: Tab = { id: 'contacts', label: 'Contacts', to: '/contacts', icon: Users, match: p => p.startsWith('/contacts') };
const DEALS: Tab = { id: 'deals', label: 'Deals', to: '/pipelines', icon: TrendingUp, match: p => p.startsWith('/pipelines') };
/* The client finder (services/clientFinder.ts): campaigns and the replies to them. */
const CAMPAIGNS: Tab = { id: 'campaigns', label: 'Campaigns', to: '/campaigns', icon: Send, match: p => ['/campaigns', '/approvals', '/sent', '/autopilot', '/prospecting'].some(x => p.startsWith(x)) };
const INBOX: Tab = { id: 'inbox', label: 'Inbox', to: '/replies', icon: Inbox, match: p => ['/replies', '/conversations'].some(x => p.startsWith(x)) };
const OWNER_TABS = clientFinder() ? [HOME, CAMPAIGNS, SUPPORT] : [HOME, SUPPORT, CONTACTS];
const CUSTOMER_TABS = clientFinder() ? [HOME, CAMPAIGNS, INBOX] : [HOME, CONTACTS, DEALS];

export default function MobileShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  /* Open at one address: going anywhere — the back button included — closes it,
     with no effect chasing the location (as TopNav's panels). */
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const menu = menuAt === pathname;
  const setMenu = (open: boolean) => setMenuAt(open ? pathname : null);
  const [pulse, setPulse] = useState<SupportPulse | null>(null);
  const owner = isOwnerSession();
  const TABS = owner ? OWNER_TABS : CUSTOMER_TABS;

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add('pc-mobile');
    return () => html.classList.remove('pc-mobile');
  }, []);
  /* The bar steps aside while a dialog or panel is open (mobile audit
     2026-12-03, #2/#5/#16–18): it sat above every dialog and covered Add
     Contact's button on an iPhone SE and a contact's Email / Task / Note.
     Lowering its z-index was rejected — screens put their own headers and
     sticky bars above 100, and the bar would vanish under those instead. The
     dialogs are written fifty different ways, so it looks rather than asks. */
  useEffect(() => {
    const html = document.documentElement;
    let raf = 0;
    const check = () => { raf = 0; html.classList.toggle('pm-covered', coveredByOverlay()); };
    const queue = () => { if (!raf) raf = requestAnimationFrame(check); };
    const mo = new MutationObserver(queue);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', queue);
    queue();
    return () => { mo.disconnect(); window.removeEventListener('resize', queue); cancelAnimationFrame(raf); html.classList.remove('pm-covered'); };
  }, []);
  useEffect(() => watchSupport(setPulse), []);

  const waiting = pulse?.state === 'ready' ? pulse.conversations.count + pulse.live.count + pulse.tickets.count : 0;
  const inMenu = !TABS.some(t => t.match(pathname));

  return (
    <>
      <nav className="pm-tabs" aria-label="Main" data-noinvert="" data-no-shot="" data-who={owner ? 'owner' : 'customer'}>
        {TABS.map(t => {
          const on = t.match(pathname);
          return (
            <button key={t.id} type="button" className="pm-tab" aria-current={on ? 'page' : undefined}
              onClick={() => navigate(t.to)} data-testid={`tab-${t.id}`}>
              <t.icon size={22} strokeWidth={1.7} aria-hidden />
              <span className="pm-sr">{t.label}{t.id === 'support' && waiting ? `, ${waiting} waiting` : ''}</span>
              {t.id === 'support' && waiting > 0 && <span className="pm-tab-dot" aria-hidden>{waiting > 99 ? '99+' : waiting}</span>}
            </button>
          );
        })}
        <button type="button" className="pm-tab" aria-current={menu || inMenu ? 'page' : undefined} aria-expanded={menu}
          onClick={() => setMenu(true)} data-testid="tab-menu">
          <Menu size={22} strokeWidth={1.7} aria-hidden />
          <span className="pm-sr">Menu — every part of the app</span>
        </button>
      </nav>
      {menu && <MenuSheet pathname={pathname} pulse={pulse} onClose={() => setMenu(false)} go={to => { setMenu(false); navigate(to); }} />}
    </>
  );
}

/** Is a dialog, sheet or panel drawn over the screen? One the size of the
    window (or reaching its bottom edge) that is fixed in place, found under
    the middle of the screen — the screen's own fixed header and bars are not. */
function coveredByOverlay(): boolean {
  const w = window.innerWidth, h = window.innerHeight;
  for (let el = document.elementFromPoint(w / 2, h / 2); el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.classList.contains('pm-tabs') || el.classList.contains('pm-sheet-back')) return false;
    if (getComputedStyle(el).position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.width >= w * 0.9 && (r.height >= h * 0.6 || r.bottom >= h - 4)) return true;
  }
  return false;
}

/* Never twice in Menu: the owner's support block already has these, and
   "You" has Settings (mobile audit #26). */
const OWNER_BLOCK = new Set(['/support', '/conversations']);

function MenuSheet({ pathname, pulse, onClose, go }: { pathname: string; pulse: SupportPulse | null; onClose: () => void; go: (to: string) => void }) {
  const session = getSession();
  const isClient = session?.user.role === 'client';
  const isOwner = session?.user.accountId == null && session?.user.role === 'agency';
  const [theme, setTheme] = useState<ThemeChoice>(() => getThemeChoice());

  /* The top bar's own filters, so the phone never offers a screen the desktop
     hides. AI Prospecting is a lit button of its own on the desktop bar, not a
     row in any group, so the phone puts it under AI Autopilot (audit #24).
     Dashboard is Home on a phone; the row opens the full dashboard (#27). */
  const [featuresTick, setFeaturesTick] = useState(0);
  useEffect(() => {
    const on = () => setFeaturesTick(n => n + 1);
    window.addEventListener(BUSINESS_SETUP_EVENT, on);
    return () => window.removeEventListener(BUSINESS_SETUP_EVENT, on);
  }, []);
  const groups = useMemo(() => NAV_GROUPS.map(g => ({
    ...g,
    items: [
      ...g.items
        .filter(i => !(i.agencyOnly && isClient)).filter(i => !(i.ownerOnly && !isOwner))
        .filter(i => !(i.forAgencies && !runsClients(isOwner, getSession()?.user.accountId)))
        .filter(i => !isHidden(i.path))
        .filter(i => i.path !== '/settings' && !(isOwner && OWNER_BLOCK.has(i.path)))
        /* The finder's home is the same on a phone: there is no fuller one to open. */
        .filter(i => !(clientFinder() && i.path === '/'))
        .map(i => (i.path === '/' ? { ...i, path: '/?full=1', label: 'Full dashboard', icon: LayoutDashboard } : i)),
      ...(g.id === 'autopilot' ? [{ path: '/prospecting', label: clientFinder() ? 'Find people' : 'AI Prospecting', icon: Crosshair }] : []),
    ],
  // eslint-disable-next-line react-hooks/exhaustive-deps -- featuresTick: Settings → Features changed what is shown
  })).filter(g => g.items.length > 0), [isClient, isOwner, featuresTick]);

  /* The help widget loads on its own after the page; the row waits for it
     rather than missing for the whole visit (audit #25). */
  const [chatReady, setChatReady] = useState(() => !!window.ProtectedCentralChat);
  useEffect(() => {
    if (chatReady) return;
    const on = () => setChatReady(!!window.ProtectedCentralChat);
    window.addEventListener('pc-widget-ready', on);
    const t = window.setTimeout(on, 1500);
    return () => { window.removeEventListener('pc-widget-ready', on); window.clearTimeout(t); };
  }, [chatReady]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = was; };
  }, [onClose]);

  const pick = (c: ThemeChoice) => { setThemeChoice(c); setTheme(c); };
  /* With no help widget live there is no chat to open. Said so rather than
     the row going missing: the owner is sent to make one, anyone else is
     offered Report a problem, which reaches the same desk. */
  const help = () => {
    if (window.ProtectedCentralChat) { onClose(); window.ProtectedCentralChat.open('home'); return; }
    if (isOwner) { go('/engagement?tab=widgets'); return; }
    if (window.ProtectedCentralReport) { onClose(); window.ProtectedCentralReport.open(); }
  };
  const helpSub = chatReady
    ? 'Ask us anything, or share your screen'
    : isOwner
      ? 'Not set up yet: make a help widget live in Customer Support → Widgets'
      : 'Live chat is not available right now: report a problem and we will reply';
  const report = () => { onClose(); window.ProtectedCentralReport?.open(); };

  return (
    <div className="pm-sheet-back" role="presentation" data-noinvert="" data-no-shot="" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pm pm-sheet" role="dialog" aria-modal="true" aria-label="Menu" data-testid="menu-sheet">
        <div className="pm-grab" aria-hidden />
        <div className="pm-head" style={{ margin: '0 2px 6px' }}>
          <h2 style={{ margin: 0 }}>Menu</h2>
          <button type="button" className="pm-icon-btn" aria-label="Close" onClick={onClose}><X size={20} /></button>
        </div>

        <Glance owner={isOwner} pulse={pulse} go={go} />

        {isOwner && (
          <>
            <div className="pm-sec">Supporting your customers</div>
            <div className="pm-list" data-testid="menu-owner-support">
              <button type="button" className="pm-row" aria-current={pathname === '/support' ? 'page' : undefined} onClick={() => go('/support')}>
                <span className="pm-row-ic"><MessageCircle size={18} /></span>
                <span>Support<span className="pm-row-sub">Chats, live help and tickets, newest first</span></span>
                <ChevronRight size={18} className="pm-row-go" />
              </button>
              <button type="button" className="pm-row" onClick={() => go('/engagement?tab=fixes')}>
                <span className="pm-row-ic"><Wrench size={18} /></span>
                <span>Problem fixes<span className="pm-row-sub">Reported bugs and requests, and what Claude Code did</span></span>
                <ChevronRight size={18} className="pm-row-go" />
              </button>
              <button type="button" className="pm-row" aria-current={pathname === '/conversations' ? 'page' : undefined} onClick={() => go('/conversations')}>
                <span className="pm-row-ic"><Inbox size={18} /></span>
                <span>Unified Inbox<span className="pm-row-sub">Every mailbox, SMS and chat</span></span>
                <ChevronRight size={18} className="pm-row-go" />
              </button>
            </div>
            <div className="pm-sec">Help</div>
          </>
        )}
        <div className="pm-list">
          <button type="button" className="pm-row" onClick={help} data-testid="menu-help">
            <span className="pm-row-ic"><LifeBuoy size={18} /></span>
            <span>Help and live chat<span className="pm-row-sub">{helpSub}</span></span>
            <ChevronRight size={18} className="pm-row-go" />
          </button>
          {window.ProtectedCentralReport && (
            <button type="button" className="pm-row" onClick={report}>
              <span className="pm-row-ic"><Bug size={18} /></span>
              <span>Report a problem<span className="pm-row-sub">With a screenshot or a voice note</span></span>
              <ChevronRight size={18} className="pm-row-go" />
            </button>
          )}
        </div>

        {groups.map(g => (
          <div key={g.id}>
            <div className="pm-sec">{g.label}</div>
            <div className="pm-list">
              {g.items.map(i => (
                <button key={i.path} type="button" className="pm-row" aria-current={pathname === i.path ? 'page' : undefined} onClick={() => go(i.path)}>
                  <span className="pm-row-ic"><i.icon size={18} /></span>
                  <span style={{ minWidth: 0 }}>{i.label}</span>
                  <ChevronRight size={18} className="pm-row-go" />
                </button>
              ))}
            </div>
          </div>
        ))}

        <div className="pm-sec">Appearance</div>
        <div className="pm-seg" role="group" aria-label="Appearance">
          {(['light', 'dark', 'system'] as const).map(c => (
            <button key={c} type="button" aria-pressed={theme === c} onClick={() => pick(c)}>
              {c === 'light' ? 'Light' : c === 'dark' ? 'Dark' : 'Match phone'}
            </button>
          ))}
        </div>

        <div className="pm-sec">You</div>
        <div className="pm-list">
          <button type="button" className="pm-row" aria-current={pathname.startsWith('/settings') ? 'page' : undefined} onClick={() => go('/settings?tab=profile')}>
            <span className="pm-row-ic"><SettingsIcon size={18} /></span>
            <span style={{ minWidth: 0 }}>Settings<span className="pm-row-sub">{session?.user.email}</span></span>
            <ChevronRight size={18} className="pm-row-go" />
          </button>
          <button type="button" className="pm-row pm-row-danger" onClick={() => { logout().then(() => window.location.reload()); }}>
            <span className="pm-row-ic"><LogOut size={18} /></span>
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/* The badges the desktop top bar carries (CloudBadge, TaskBadge,
   AppointmentsBadge, SupportBadge), as rows: on a phone they left the header
   (mobile.css, `nav-glance`) because with their counts lit it ran 70px past a
   360px screen. Same sources and rules as the badges; a row shows only when
   its badge would. The owner's support count is on the Support tab and in the
   block below, so it is not repeated here. */
const SEEN_BOOKINGS = 'crm_appointments_seen_at';
function Glance({ owner, pulse, go }: { owner: boolean; pulse: SupportPulse | null; go: (to: string) => void }) {
  const { pipelines } = useApp();
  const tasks = useMemo(() => taskSummary(pendingTasks(pipelines)), [pipelines]);
  const cloud = useCloud();
  const tone = cloudTone(cloud);
  const support = owner ? null : supportSummary(pulse);
  const [bookings, setBookings] = useState<{ total: number; fresh: number } | null>(null);
  useEffect(() => {
    let alive = true;
    const token = getSession()?.token;
    if (!token) return;
    void listRemoteBookings(token).then(all => {
      if (!alive || !all) return;
      let seen = '';
      try { seen = localStorage.getItem(SEEN_BOOKINGS) ?? ''; } catch { /* storage off */ }
      const live = all.filter(b => b.status !== 'cancelled');
      setBookings({ total: live.length, fresh: live.filter(b => (b.createdAt || '') > seen).length });
    });
    return () => { alive = false; };
  }, []);

  const cloudHead = tone === 'live' ? 'Live in the cloud' : tone === 'late' ? 'The cloud is running late'
    : cloud?.state === 'unreadable' ? 'Could not reach the cloud' : 'Checking the cloud…';
  const cloudSub = cloud?.state === 'ready'
    ? `Last run ${sinceText(cloud.lastRunAt)} · every ${cloud.everyMinutes} minutes. Running for this workspace: ${runningText(cloud)}.`
    : cloud?.state === 'unreadable' ? 'This phone could not ask the server just now, so it cannot say.' : '';
  const taskParts = [tasks.overdue ? `${tasks.overdue} overdue` : '', tasks.today ? `${tasks.today} due today` : ''].filter(Boolean).join(' · ');

  return (
    <>
      <div className="pm-sec" style={{ marginTop: 4 }}>At a glance</div>
      <div className="pm-list" data-testid="menu-glance">
        {support && (
          <button type="button" className="pm-row" onClick={() => go(support.to)} data-testid="glance-support">
            <span className="pm-row-ic"><MessageCircle size={18} /></span>
            <span style={{ minWidth: 0 }}>Waiting in Customer Support<span className="pm-row-sub">{support.label}</span></span>
            <span className="pm-count" data-tone={support.waiting ? 'red' : undefined}>{support.n > 99 ? '99+' : support.n}</span>
            <ChevronRight size={18} className="pm-row-go" />
          </button>
        )}
        {/* Not in the client finder: they are on Deals, which it hides. */}
        {tasks.total > 0 && !clientFinder() && (
          <button type="button" className="pm-row" onClick={() => go('/pipelines')} data-testid="glance-tasks">
            <span className="pm-row-ic"><ListChecks size={18} /></span>
            <span style={{ minWidth: 0 }}>Deal tasks to do<span className="pm-row-sub">{taskParts || 'None due today'}</span></span>
            <span className="pm-count" data-tone={tasks.overdue ? 'red' : tasks.today ? 'amber' : undefined}>{tasks.total > 99 ? '99+' : tasks.total}</span>
            <ChevronRight size={18} className="pm-row-go" />
          </button>
        )}
        {!!bookings?.total && (
          <button type="button" className="pm-row" onClick={() => go('/calendar')} data-testid="glance-bookings">
            <span className="pm-row-ic"><CalendarCheck size={18} /></span>
            <span style={{ minWidth: 0 }}>Appointments booked<span className="pm-row-sub">{bookings.fresh ? `${bookings.fresh} new since you last looked` : 'On your booking pages'}</span></span>
            {bookings.fresh > 0 && <span className="pm-count">{bookings.fresh > 99 ? '99+' : bookings.fresh}</span>}
            <ChevronRight size={18} className="pm-row-go" />
          </button>
        )}
        <div className="pm-row pm-row-static" role="status" data-testid="glance-cloud">
          <span className="pm-row-ic">{tone === 'unknown' && cloud?.state === 'unreadable' ? <CloudOff size={18} /> : <Cloud size={18} />}</span>
          <span style={{ minWidth: 0 }}>{cloudHead}{cloudSub && <span className="pm-row-sub">{cloudSub}</span>}</span>
        </div>
      </div>
    </>
  );
}
