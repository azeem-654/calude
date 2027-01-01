/**
 * The client finder's left menu (docs/CLIENT-FINDER-PLAN.md §5, `client-finder`):
 * which business workspace, then the few screens that find customers and answer
 * them. It takes the place of the top bar and the icon rail, so it also does
 * what every screen relied on the top bar for: the app's theme, ⌘K, putting a
 * module opened by address back on the menu (`revealPath`), merging what the
 * forms and booking page captured, and publishing `--app-nav-h`/`--app-hdr-h`,
 * which full-height panels are measured with.
 *
 * On a phone (services/phone.ts) it is one slim header; the bottom bar and its
 * Menu are Mobile/MobileShell's, from the same list (Layout/navModel.ts).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, BellOff, Check, CheckCircle, ChevronsUpDown, CreditCard, Crosshair, History, Info, LogOut, Moon, Plus, Search, Settings as SettingsIcon, ShieldCheck, Sun, XCircle,
} from 'lucide-react';
import CommandPalette from '../Layout/CommandPalette';
import CaptureMerger from '../Layout/CaptureMerger';
import { NAV_GROUPS, isItemActive, runsClients } from '../Layout/navModel';
import { LogoMark } from '../shared/Logo';
import UserFace from '../shared/UserFace';
import { useApp } from '../../context/AppContext';
import { getSession, logout } from '../../services/auth';
import { watchPulse, type Pulse } from '../../services/autopilotPulse';
import { isHidden, revealPath, BUSINESS_SETUP_EVENT } from '../../services/businessSetup';
import { setClassicLayout } from '../../services/clientFinder';
import { useCampaigns, waitingOf } from '../../services/clientCampaign';
import { useTalks } from '../../services/clientReplies';
import { setCurrentProject, useCurrentProject } from '../../services/currentProject';
import { creditMoney } from '../../../worker/src/lib/allowances';
import { creditStatus, type CreditStatus } from '../../services/credit';
import { featureReady } from '../../services/features';
import { accountName } from '../../services/greetingName';
import { usePhone } from '../../services/phone';
import { supportSummary, watchSupport, type SupportPulse } from '../../services/supportPulse';
import { activeAccount, activeBranding, loadSubAccounts, switchAccount } from '../../services/tenancy';
import { enterApp, getTheme, leaveApp, toggleTheme } from '../../services/theme';
import './finder.css';

type Open = '' | 'where' | 'bell' | 'me';

export default function FinderNav() {
  const phone = usePhone();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const session = getSession();
  const isClient = session?.user.role === 'client';
  const isOwner = session?.user.accountId == null && session?.user.role === 'agency';
  const agencyWork = runsClients(isOwner, session?.user.accountId);
  const brand = activeBranding();

  const [open, setOpen] = useState<Open>('');
  const [palette, setPalette] = useState(false);
  const [theme, setTheme] = useState(getTheme());
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const [support, setSupport] = useState<SupportPulse | null>(null);
  const [credit, setCredit] = useState<CreditStatus | null>(null);
  const [, setFeaturesTick] = useState(0);
  const root = useRef<HTMLElement>(null);
  const { notificationLog, unreadNotifications, markNotificationsRead, clearNotificationLog } = useApp();

  const projects = pulse?.projects ?? [];
  const project = useCurrentProject(projects);
  const found = waitingOf(useCampaigns(project?.id).rows), answers = useTalks(project?.id).counts.open;

  useEffect(() => { enterApp(); return leaveApp; }, []);
  useEffect(() => watchPulse(setPulse), []);
  useEffect(() => (isOwner ? watchSupport(setSupport) : undefined), [isOwner]);
  useEffect(() => { revealPath(pathname); }, [pathname]);
  useEffect(() => {
    const on = () => setFeaturesTick(n => n + 1);
    window.addEventListener(BUSINESS_SETUP_EVENT, on);
    return () => window.removeEventListener(BUSINESS_SETUP_EVENT, on);
  }, []);
  /* The credit line is only for an account on pay as you go; asked for again
     on leaving a screen where it can have changed. */
  const spends = pathname.startsWith('/billing');
  useEffect(() => {
    if (!featureReady('payg')) return;
    let live = true;
    void creditStatus().then(r => { if (live && r.success) setCredit(r.credit); });
    return () => { live = false; };
  }, [spends]);

  useEffect(() => {
    const el = root.current;
    const publish = () => {
      const h = phone && el ? `${el.offsetHeight}px` : '0px';
      document.documentElement.style.setProperty('--app-nav-h', h);
      document.documentElement.style.setProperty('--app-hdr-h', h);
    };
    publish();
    if (!phone || !el) return;
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, [phone]);

  useEffect(() => {
    const away = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(''); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen('');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(v => !v); }
    };
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', key); };
  }, []);

  /* A link that names a business workspace (a notification, a bookmark) moves the switcher with it. */
  const named = pathname === '/autopilot' ? new URLSearchParams(search).get('project') : null;
  const known = !!named && projects.some(x => x.id === named);
  useEffect(() => { if (named && known) setCurrentProject(named); }, [named, known]);

  const closePalette = useCallback(() => setPalette(false), []);
  const go = (to: string) => { setOpen(''); navigate(to); };
  const pickProject = (id: string) => {
    setCurrentProject(id); setOpen('');
    /* On the campaigns board the address says which one is open. */
    if (pathname === '/autopilot') navigate(`/autopilot?project=${encodeURIComponent(id)}`);
    else if (pathname === '/' && search) navigate('/');
    /* A campaign belongs to one business: the other one's list, not a page that is no longer theirs. */
    else if (pathname.startsWith('/campaigns/') && id !== project?.id) navigate('/campaigns');
  };

  const groups = NAV_GROUPS.map(g => ({
    ...g,
    items: g.items.filter(i => !(i.agencyOnly && isClient)).filter(i => !(i.ownerOnly && !isOwner))
      .filter(i => !(i.forAgencies && !agencyWork)).filter(i => !isHidden(i.path)),
  })).filter(g => g.items.length > 0);

  const accounts = loadSubAccounts();
  const account = activeAccount();
  const waiting = (project?.awaiting ?? 0) + found;
  const supportNow = isOwner ? supportSummary(support) : null;

  const where = (
    <div className="fd-where">
      <button type="button" className="fd-where-btn" aria-haspopup="menu" aria-expanded={open === 'where'} onClick={() => setOpen(o => (o === 'where' ? '' : 'where'))} data-testid="fd-switcher">
        <span className="fd-dot" aria-hidden>{project ? project.name.trim()[0]?.toUpperCase() : pulse?.state === 'ready' ? '+' : ''}</span>
        <span className="fd-where-name">
          <b>{project?.name ?? (pulse?.state === 'ready' ? 'No business yet' : pulse?.state === 'unreadable' ? 'Could not be read' : 'Loading…')}</b>
          {!isClient && accounts.length > 1 && account && <small>{account.name}</small>}
        </span>
        <ChevronsUpDown size={14} aria-hidden />
      </button>
      {open === 'where' && (
        <div className="fd-pop fd-pop-where" role="menu" aria-label="Business workspaces">
          {projects.length > 0 && <span className="fd-pop-h">Business workspaces</span>}
          <div className="fd-pop-scroll">
            {projects.map(p => (
              <button key={p.id} type="button" role="menuitemradio" aria-checked={p.id === project?.id} className="fd-pop-row" onClick={() => pickProject(p.id)}>
                <span className="fd-pop-txt">{p.name}</span>
                {p.awaiting > 0 && <span className="fd-count" aria-label={`${p.awaiting} waiting for you`}>{p.awaiting}</span>}
                {p.id === project?.id && <Check size={14} aria-hidden />}
              </button>
            ))}
          </div>
          <button type="button" role="menuitem" className="fd-pop-row fd-pop-new" onClick={() => go('/?new=1')}><Plus size={14} aria-hidden /> Add a business</button>
          {!isClient && accounts.length > 1 && (
            <>
              <span className="fd-pop-h">Accounts</span>
              <div className="fd-pop-scroll">
                {accounts.map(a => (
                  <button key={a.id} type="button" role="menuitemradio" aria-checked={a.id === account?.id} className="fd-pop-row" onClick={() => (a.id === account?.id ? setOpen('') : switchAccount(a.id))}>
                    <span className="fd-pop-txt">{a.name}</span>
                    {a.id === account?.id && <Check size={14} aria-hidden />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  const bell = (
    <div className="fd-bell">
      <button type="button" className="fd-icon" title="Notifications" aria-label={unreadNotifications ? `Notifications, ${unreadNotifications} unread` : 'Notifications'} aria-haspopup="menu" aria-expanded={open === 'bell'}
        onClick={() => { if (open !== 'bell') markNotificationsRead(); setOpen(o => (o === 'bell' ? '' : 'bell')); }}>
        <Bell size={17} strokeWidth={1.8} />
        {unreadNotifications > 0 && <span className="fd-unread" aria-hidden />}
      </button>
      {open === 'bell' && (
        <div className="fd-pop fd-pop-bell" role="menu" aria-label="Notifications">
          <span className="fd-pop-h">Notifications {notificationLog.length > 0 && <button type="button" onClick={clearNotificationLog}>Clear</button>}</span>
          {notificationLog.length === 0
            ? <p className="fd-pop-none"><BellOff size={18} aria-hidden /> Nothing yet. Sends, alerts and finished jobs show up here.</p>
            : (
              <div className="fd-pop-scroll fd-notes">
                {notificationLog.map(n => {
                  const Icon = n.type === 'error' ? XCircle : n.type === 'info' ? Info : CheckCircle;
                  return (
                    <div key={n.id} className="fd-note" data-type={n.type}>
                      <Icon size={14} aria-hidden />
                      <span>{n.message}<small>{new Date(n.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small></span>
                    </div>
                  );
                })}
              </div>
            )}
        </div>
      )}
    </div>
  );

  const logo = (
    <NavLink to="/" className="fd-logo" title={brand.appName} aria-label={`${brand.appName}, home`}>
      {brand.logoUrl
        ? <img src={brand.logoUrl} alt="" onError={e => { e.currentTarget.style.display = 'none'; }} />
        : brand.appName === 'Protected Central' ? <LogoMark size={30} /> : <span className="fd-dot fd-dot-ink">{brand.appName.trim()[0]?.toUpperCase() ?? '•'}</span>}
      {!phone && <span className="fd-logo-name">{brand.appName}</span>}
    </NavLink>
  );

  const extras = (
    <>
      <CaptureMerger />
      {palette && <CommandPalette onClose={closePalette} isClient={isClient} />}
    </>
  );

  if (phone) {
    return (
      <header ref={root} className="fd-top" data-testid="fd-top">
        {logo}
        {where}
        {bell}
        {extras}
      </header>
    );
  }

  const shownName = accountName();
  return (
    <aside ref={root} className="fd-side" data-testid="fd-side">
      <div className="fd-side-top">{logo}{bell}</div>
      {where}
      <button type="button" className="fd-search" onClick={() => setPalette(true)} title="Search (Ctrl K)">
        <Search size={15} aria-hidden /> <span>Search</span> <kbd>Ctrl K</kbd>
      </button>

      <nav className="fd-nav" aria-label="Main">
        {groups.map(g => (
          <div key={g.id} className="fd-group">
            {!g.path && <span className="fd-group-h">{g.label}</span>}
            {g.items.map(i => {
              const on = isItemActive(pathname, i);
              const n = i.path === '/approvals' ? waiting : i.path === '/replies' ? answers : i.path === '/engagement' && supportNow ? supportNow.n : 0;
              return (
                <NavLink key={i.path} to={i.path} className="fd-link" aria-current={on ? 'page' : undefined} data-on={on ? '1' : undefined} title={i.desc}>
                  <i.icon size={17} strokeWidth={1.8} aria-hidden />
                  <span>{i.label}</span>
                  {n > 0 && <span className="fd-count" aria-label={`${n} waiting for you`}>{n > 99 ? '99+' : n}</span>}
                </NavLink>
              );
            })}
            {/* Beside Campaigns: finding people without starting a campaign.
                Not a row in navModel, where the phone's Menu adds it itself. */}
            {g.id === 'autopilot' && (
              <NavLink to="/prospecting" className="fd-link" data-on={pathname.startsWith('/prospecting') ? '1' : undefined} title="Say who to sell to and see the businesses found">
                <Crosshair size={17} strokeWidth={1.8} aria-hidden /><span>Find people</span>
              </NavLink>
            )}
          </div>
        ))}
      </nav>

      <div className="fd-foot">
        {credit?.onPayg && (
          <button type="button" className="fd-credit" onClick={() => go('/billing')} title="Your credit and daily limit">
            <span>Credit left</span><b>{creditMoney(credit.wallet.balance)}</b>
          </button>
        )}
        <div className="fd-me">
          <button type="button" className="fd-me-btn" aria-haspopup="menu" aria-expanded={open === 'me'} aria-label="Your account" onClick={() => setOpen(o => (o === 'me' ? '' : 'me'))} data-testid="fd-account">
            <UserFace size={28} />
            <span className="fd-me-name">{shownName || session?.user.email || 'Your account'}</span>
            <ChevronsUpDown size={14} aria-hidden />
          </button>
          {open === 'me' && (
            <div className="fd-pop fd-pop-me" role="menu" aria-label="Your account">
              <span className="fd-pop-who" data-testid="account-card">{shownName && <b>{shownName}</b>}<small>{session?.user.email}</small></span>
              <button type="button" role="menuitem" className="fd-pop-row" onClick={() => setTheme(toggleTheme())}>
                {theme === 'dark' ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />} {theme === 'dark' ? 'Light mode' : 'Dark mode'}
              </button>
              {!isClient && <button type="button" role="menuitem" className="fd-pop-row" onClick={() => go('/settings')}><SettingsIcon size={15} aria-hidden /> Settings</button>}
              <button type="button" role="menuitem" className="fd-pop-row" onClick={() => go('/billing')}><CreditCard size={15} aria-hidden /> Plan and billing</button>
              <button type="button" role="menuitem" className="fd-pop-row" onClick={() => go('/security')}><ShieldCheck size={15} aria-hidden /> How we protect you</button>
              {/* The install owner's way to everything that is hidden (docs/INCUBATOR.md `client-finder`). */}
              {isOwner && <button type="button" role="menuitem" className="fd-pop-row" onClick={() => setClassicLayout(true)}><History size={15} aria-hidden /> Open the old layout</button>}
              <button type="button" role="menuitem" className="fd-pop-row fd-pop-out" onClick={() => { void logout().then(() => window.location.reload()); }}><LogOut size={15} aria-hidden /> Sign out</button>
            </div>
          )}
        </div>
      </div>
      {extras}
    </aside>
  );
}

