/**
 * Home on a phone: the day at a glance, in the owner's chosen look (cards in
 * cream, blush and ink — owner, 2026-12-03). Every number is counted from this
 * workspace's own records (deal tasks, the support desk, contacts, deals) and
 * says so when there is nothing yet; nothing is sample data.
 *
 * The desktop dashboard is one tap away ("Full dashboard"): it carries the
 * Autopilot film, charts and animations a cheap phone should not have to load
 * just to see whether anybody is waiting.
 */
import { greetingName } from '../../services/greetingName';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Rocket, Search, Sparkles } from 'lucide-react';
import { isOwnerSession } from './who';
import { useApp } from '../../context/AppContext';
import { getSession } from '../../services/auth';
import { pendingTasks, taskSummary } from '../../services/dealTasks';
import { watchSupport, type SupportPulse } from '../../services/supportPulse';
import './mobile.css';

const DAY = 86_400_000;
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function greeting(now: Date): string {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

const usd = (n: number) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', notation: n >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: n >= 10_000 ? 1 : 0 }).format(n); }
  catch { return `$${Math.round(n)}`; }
};

export default function MobileHome() {
  const { pipelines, contacts } = useApp();
  const [pulse, setPulse] = useState<SupportPulse | null>(null);
  useEffect(() => watchSupport(setPulse), []);
  const name = greetingName();
  const now = new Date();

  const tasks = useMemo(() => taskSummary(pendingTasks(pipelines)), [pipelines]);

  /* Contacts added on each of the last seven days, today last. */
  const week = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => new Date(now.getTime() - (6 - i) * DAY));
    const counts = new Map(days.map(d => [dayKey(d), 0]));
    for (const c of contacts ?? []) {
      const t = c.createdAt ? new Date(c.createdAt) : null;
      if (!t || Number.isNaN(t.getTime())) continue;
      const k = dayKey(t);
      if (counts.has(k)) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return days.map(d => ({ label: d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3), n: counts.get(dayKey(d)) ?? 0 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts]);
  const weekTotal = week.reduce((a, d) => a + d.n, 0);
  const top = Math.max(4, ...week.map(d => d.n));
  const axisTop = Math.ceil(top / 2) * 2;

  const deals = useMemo(() => {
    let open = 0, value = 0, won = 0, closed = 0;
    for (const p of pipelines ?? []) for (const st of p.stages ?? []) for (const d of st.deals ?? []) {
      if (d.status === 'won') { won++; closed++; } else if (d.status === 'lost') closed++;
      else { open++; value += Number(d.value) || 0; }
    }
    return { open, value, won, closed };
  }, [pipelines]);

  const ready = pulse?.state === 'ready';
  const waiting = ready ? pulse.conversations.count + pulse.live.count : 0;
  const tickets = ready ? pulse.tickets.count : 0;
  const winRate = deals.closed ? Math.round((deals.won / deals.closed) * 100) : null;
  /* The owner's day starts with who is waiting; a customer's only once they
     run a support desk of their own (a widget, a chat or a ticket). */
  const showSupport = isOwnerSession() || (ready && pulse.hasData);

  return (
    <div className="pm pm-screen" data-noinvert="" data-testid="mobile-home">
      <div className="pm-head">
        <div style={{ minWidth: 0 }}>
          <h1 className="pm-title">{greeting(now)}{name ? `, ${name}` : ''}</h1>
          <p className="pm-hint" style={{ marginTop: 6 }}>{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
      </div>

      <div className="pm-sub" style={{ marginTop: 6 }}>Tasks</div>
      <div className="pm-grid2">
        <Link to="/pipelines" className="pm-card" data-testid="home-today">
          <span className="pm-pill">{tasks.total ? `${tasks.total} to do` : 'Nothing to do'}</span>
          <div className="pm-big">{tasks.today}</div>
          <div className="pm-card-foot">Due today <ChevronRight size={16} /></div>
        </Link>
        <Link to="/pipelines" className="pm-card pm-card-blush" data-testid="home-overdue">
          {/* "On track" beside 102 overdue read as a contradiction (mobile audit #22). */}
          <span className="pm-pill">{tasks.overdue ? 'Needs catching up' : tasks.soon ? `${tasks.soon} due soon` : 'On track'}</span>
          <div className="pm-big">{tasks.overdue}</div>
          <div className="pm-card-foot">Overdue <ChevronRight size={16} /></div>
        </Link>
      </div>

      {showSupport ? (
        <Link to={isOwnerSession() ? '/support' : '/engagement?tab=inbox'} className="pm-card pm-card-dark pm-wide" data-testid="home-support">
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <span className="pm-pill">{!ready ? 'Checking…' : tickets ? `${tickets} open ticket${tickets === 1 ? '' : 's'}` : 'No open tickets'}</span>
          </div>
          {/* While it is still counting, it says so rather than "—people" (#23). */}
          <div className="pm-big">{ready ? <>{waiting}<small>{waiting === 1 ? 'person' : 'people'}</small></> : <small style={{ margin: 0 }}>Counting…</small>}</div>
          <div className="pm-card-foot">Waiting for a reply in Support <ChevronRight size={16} /></div>
        </Link>
      ) : (
        <Link to="/autopilot" className="pm-card pm-card-dark pm-wide" data-testid="home-autopilot">
          <span className="pm-pill">AI Autopilot</span>
          <div style={{ fontSize: 22, lineHeight: 1.25, fontWeight: 500, margin: '18px 0 8px' }}>Tell it the result you want — it finds customers, follows up and books the work.</div>
          <div className="pm-card-foot">Open AI Autopilot <ChevronRight size={16} /></div>
        </Link>
      )}

      <Link to="/contacts" className="pm-card pm-wide" data-testid="home-week">
        <div className="pm-card-foot" style={{ fontWeight: 500 }}>
          <span>New customers this week</span>
          <span className="pm-pill">{weekTotal}</span>
        </div>
        <div className="pm-bars" aria-label={`New contacts per day: ${week.map(d => `${d.label} ${d.n}`).join(', ')}`}>
          <div className="pm-bars-axis" aria-hidden><span>{axisTop}</span><span>{axisTop / 2}</span><span>0</span></div>
          {week.map((d, i) => (
            <div key={i} className="pm-bar" data-today={i === 6 ? '1' : '0'}>
              <i style={{ height: `${Math.max(3, (d.n / axisTop) * 72)}px`, opacity: d.n ? 1 : 0.25 }} />
              <span>{d.label}</span>
            </div>
          ))}
        </div>
      </Link>

      <Link to="/pipelines" className="pm-card pm-card-plain pm-wide" data-testid="home-deals">
        <div className="pm-card-foot">
          <span className="pm-pill">{deals.open} open deal{deals.open === 1 ? '' : 's'}</span>
          <ChevronRight size={18} />
        </div>
        <div className="pm-big">{winRate === null ? usd(deals.value) : <>{winRate}<small>%</small></>}</div>
        {winRate !== null && <div className="pm-ticks" data-of="" aria-hidden><b style={{ width: `${winRate}%` }} /></div>}
        <div className="pm-card-foot" style={{ fontWeight: 400 }}>
          {winRate === null ? 'In open deals' : `Deals won, of ${deals.closed} closed · ${usd(deals.value)} still open`}
        </div>
      </Link>

      <div className="pm-sub">Get more done</div>
      <div className="pm-actions">
        <Link to="/autopilot" className="pm-btn"><Rocket size={17} /> Autopilot</Link>
        <Link to="/prospecting" className="pm-btn pm-btn-ghost"><Search size={17} /> Find customers</Link>
      </div>
      <Link to="/?full=1" className="pm-help-card" data-testid="home-full">
        <span className="pm-help-ic"><Sparkles size={20} /></span>
        <span style={{ flex: 1 }}><b style={{ fontWeight: 600 }}>Full dashboard</b><span className="pm-row-sub">Charts, AI Autopilot and everything on the computer's dashboard</span></span>
        <ChevronRight size={18} />
      </Link>
    </div>
  );
}
