/**
 * The phone's frame around every signed-in screen (owner, 2026-12-03: "the
 * interface on my mobile app was so messed up — it is designed for a web
 * view"). Drawn only at phone width (services/phone.ts); App.tsx loads it,
 * and the screens beside it, as their own download only then, so a desktop
 * never pays for it and a cheap phone never downloads the desktop dashboard.
 *
 * It does three things:
 *  - sets `html.pc-mobile`, under which mobile.css folds the header into one
 *    row and moves the floating help, report and assistant buttons away;
 *  - draws the bottom bar: Home, Support, Contacts, Menu;
 *  - draws Menu: every module (the same list as the top bar, the same rules
 *    for who sees what), help and live chat, report a problem, light / dark /
 *    match phone, and sign out.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bug, ChevronRight, Home, LifeBuoy, LogOut, Menu, MessageCircle, Settings as SettingsIcon, Users, X } from 'lucide-react';
import { NAV_GROUPS } from '../Layout/navModel';
import { getSession, logout } from '../../services/auth';
import { getThemeChoice, setThemeChoice, type ThemeChoice } from '../../services/theme';
import { watchSupport, type SupportPulse } from '../../services/supportPulse';
import './mobile.css';

const TABS = [
  { id: 'home', label: 'Home', to: '/', icon: Home, match: (p: string) => p === '/' },
  { id: 'support', label: 'Support', to: '/support', icon: MessageCircle, match: (p: string) => p === '/support' || p.startsWith('/engagement') || p.startsWith('/conversations') },
  { id: 'contacts', label: 'Contacts', to: '/contacts', icon: Users, match: (p: string) => p.startsWith('/contacts') },
] as const;

export default function MobileShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  /* Open at one address: going anywhere — the back button included — closes it,
     with no effect chasing the location (as TopNav's panels). */
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const menu = menuAt === pathname;
  const setMenu = (open: boolean) => setMenuAt(open ? pathname : null);
  const [pulse, setPulse] = useState<SupportPulse | null>(null);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add('pc-mobile');
    return () => html.classList.remove('pc-mobile');
  }, []);
  useEffect(() => watchSupport(setPulse), []);

  const waiting = pulse?.state === 'ready' ? pulse.conversations.count + pulse.live.count + pulse.tickets.count : 0;
  const inMenu = !TABS.some(t => t.match(pathname));

  return (
    <>
      <nav className="pm-tabs" aria-label="Main" data-noinvert="" data-no-shot="">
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
      {menu && <MenuSheet pathname={pathname} onClose={() => setMenu(false)} go={to => { setMenu(false); navigate(to); }} />}
    </>
  );
}

function MenuSheet({ pathname, onClose, go }: { pathname: string; onClose: () => void; go: (to: string) => void }) {
  const session = getSession();
  const isClient = session?.user.role === 'client';
  const isOwner = session?.user.accountId == null && session?.user.role === 'agency';
  const [theme, setTheme] = useState<ThemeChoice>(() => getThemeChoice());

  /* The top bar's own filters, so the phone never offers a screen the desktop hides. */
  const groups = useMemo(() => NAV_GROUPS.map(g => ({
    ...g,
    items: g.items.filter(i => !(i.agencyOnly && isClient)).filter(i => !(i.ownerOnly && !isOwner)),
  })).filter(g => g.items.length > 0), [isClient, isOwner]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = was; };
  }, [onClose]);

  const pick = (c: ThemeChoice) => { setThemeChoice(c); setTheme(c); };
  const help = () => { onClose(); window.ProtectedCentralChat?.open('home'); };
  const report = () => { onClose(); window.ProtectedCentralReport?.open(); };

  return (
    <div className="pm-sheet-back" role="presentation" data-noinvert="" data-no-shot="" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pm pm-sheet" role="dialog" aria-modal="true" aria-label="Menu" data-testid="menu-sheet">
        <div className="pm-grab" aria-hidden />
        <div className="pm-head" style={{ margin: '0 2px 6px' }}>
          <h2 style={{ margin: 0 }}>Menu</h2>
          <button type="button" className="pm-icon-btn" aria-label="Close" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="pm-list">
          {window.ProtectedCentralChat && (
            <button type="button" className="pm-row" onClick={help}>
              <span className="pm-row-ic"><LifeBuoy size={18} /></span>
              <span>Help and live chat<span className="pm-row-sub">Ask us anything, or share your screen</span></span>
              <ChevronRight size={18} className="pm-row-go" />
            </button>
          )}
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
          <button type="button" className="pm-row" aria-current={pathname.startsWith('/settings') ? 'page' : undefined} onClick={() => go('/settings')}>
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
