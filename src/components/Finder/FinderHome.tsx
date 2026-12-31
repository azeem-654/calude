/**
 * The client finder's home (docs/CLIENT-FINDER-PLAN.md §5, `client-finder`).
 *
 * Before the first business workspace: one headline and one box, "Paste your
 * website". After it: that business's dashboard, on a phone as on a computer.
 *
 * Every figure is read from the records (services/finders.ts `workspaceProgress`,
 * the same reading as a business workspace's Overview). A zero is a real zero,
 * and a reading that failed says so instead of showing one.
 *
 * The box hands over to today's wizard (`?new=1&from=protron`, the way the
 * dashboard's own box does), which reads the website, shows what it understood
 * and builds only on a press. The plan's own set-up screens (§5a) replace it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, CircleAlert, Globe, Loader, MessageSquareText, PenLine, Search, Users } from 'lucide-react';
import { readPulse, watchPulse, type Pulse } from '../../services/autopilotPulse';
import { fetchWorkflows, type ProjectWorkflow, type WatchStats } from '../../services/autopilot';
import { workspaceProgress, type ProspectProgress, type WorkspaceProgress } from '../../services/finders';
import { useCurrentProject } from '../../services/currentProject';
import { creditMoney } from '../../../worker/src/lib/allowances';
import { creditStatus, type CreditStatus } from '../../services/credit';
import { featureReady } from '../../services/features';
import { setupSteps } from '../../services/setup';
import type { Project } from '../../services/projects';
import './finder.css';

export default function FinderHome() {
  const [params] = useSearchParams();
  const [pulse, setPulse] = useState<Pulse | null>(null);
  useEffect(() => watchPulse(setPulse), []);
  const project = useCurrentProject(pulse?.projects ?? []);

  if (!pulse || pulse.state === 'loading') {
    return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Loading your business…</div>;
  }
  if (pulse.state === 'unreadable') {
    return (
      <div className="fd fd-page">
        <div className="fd-card fd-say" role="alert">
          <CircleAlert size={18} aria-hidden />
          <div><b>Your business workspaces could not be read just now.</b><p>Nothing is lost. Check your connection and try again.</p></div>
          <button type="button" className="fd-btn" onClick={() => void readPulse(true)}>Try again</button>
        </div>
      </div>
    );
  }
  if (!project || params.get('new') === '1') return <StartBox another={!!project} />;
  return <FinderDashboard key={project.id} project={project} pulse={pulse} />;
}

/* ── Before the first business: one box ─────────────────────────────────── */

/** "example.com", "www.example.com/shop" or a full address, as a full address; '' when it is not one. */
function websiteOf(typed: string): string {
  const t = typed.trim();
  if (!t || /\s/.test(t)) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return /^[^.]+(\.[^.]+)+$/.test(u.hostname) && !/\.$/.test(u.hostname) ? u.href.replace(/\/$/, '') : '';
  } catch { return ''; }
}

const HOW: { icon: typeof Search; title: string; text: string }[] = [
  { icon: Globe, title: 'We read your website', text: 'What you sell, where, and who buys it. You correct anything we got wrong.' },
  { icon: Users, title: 'We find the people', text: 'Real businesses that fit, with the email addresses they publish.' },
  { icon: MessageSquareText, title: 'You say yes, we write', text: 'A personal email to each one. Nothing is sent without your yes.' },
];

function StartBox({ another }: { another: boolean }) {
  const navigate = useNavigate();
  const box = useRef<HTMLInputElement>(null);
  const [site, setSite] = useState('');
  const [words, setWords] = useState<string | null>(null);
  const [error, setError] = useState('');

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    let about: string;
    if (words === null) {
      const url = websiteOf(site);
      if (!url) { setError(site.trim() ? 'That does not look like a website address. Try something like yourbusiness.com.' : 'Paste your website address first.'); box.current?.focus(); return; }
      about = `My website: ${url}\nRead it to learn what I sell and who buys it.`;
    } else {
      if (words.trim().length < 15) { setError('Say a little more: what you sell, and in which town or country.'); return; }
      about = `I do not have a website. About my business: ${words.trim()}`;
    }
    const ask = `Find new customers for my business by email.\n\n${about}\n\nFind businesses that would buy from me, write each one a personal first email and a follow-up, and wait for my approval before anything is sent.`;
    try { sessionStorage.setItem('pc_protron_handoff', ask.slice(0, 3000)); } catch { /* the wizard opens with an empty box instead */ }
    navigate('/autopilot?new=1&from=protron');
  };

  return (
    <div className="fd fd-start">
      <div className="fd-start-in">
        {another && <Link to="/" className="fd-back">Back to the dashboard</Link>}
        <h1>{another ? 'Add another business' : 'Find your next customers'}</h1>
        <p className="fd-lead">
          {words === null
            ? 'Paste your website. We work out who buys from you, find them, and write to them for you.'
            : 'Tell us what you sell and where. We find the businesses that need it and write to them for you.'}
        </p>
        <form onSubmit={start} noValidate>
          {words === null ? (
            <div className="fd-box" data-bad={error ? '1' : undefined}>
              <Globe size={20} aria-hidden />
              <input ref={box} data-field="website" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="url" autoFocus
                aria-label="Your website address" aria-invalid={!!error} aria-describedby={error ? 'fd-start-error' : undefined}
                placeholder="yourbusiness.com" value={site} onChange={e => { setSite(e.target.value); setError(''); }} />
              <button type="submit" className="fd-btn fd-btn-main">Find customers <ArrowRight size={16} aria-hidden /></button>
            </div>
          ) : (
            <div className="fd-box fd-box-tall" data-bad={error ? '1' : undefined}>
              <textarea data-field="about" rows={4} maxLength={2000} autoFocus aria-label="About your business" aria-invalid={!!error} aria-describedby={error ? 'fd-start-error' : undefined}
                placeholder="We repair commercial roofs in Dallas, Texas. Our best customers are property managers." value={words} onChange={e => { setWords(e.target.value); setError(''); }} />
              <button type="submit" className="fd-btn fd-btn-main">Find customers <ArrowRight size={16} aria-hidden /></button>
            </div>
          )}
          {error && <p id="fd-start-error" role="alert" className="fd-error">{error}</p>}
        </form>
        <button type="button" className="fd-text" onClick={() => { setError(''); setWords(w => (w === null ? '' : null)); }}>
          {words === null ? 'No website? Describe your business instead' : 'I have a website'}
        </button>
        <ol className="fd-how">
          {HOW.map(h => <li key={h.title}><h.icon size={18} strokeWidth={1.8} aria-hidden /><b>{h.title}</b><span>{h.text}</span></li>)}
        </ol>
      </div>
    </div>
  );
}

/* ── After it: the dashboard ────────────────────────────────────────────── */

const STATE: Record<Project['status'], [string, string]> = {
  running: ['Running', 'good'], learning: ['Getting to know your business', 'good'], paused: ['Paused', 'warn'], off: ['Not started', 'idle'],
};
const FLOW: Record<ProjectWorkflow['status'], [string, string]> = { active: ['Running', 'good'], paused: ['Paused', 'warn'], draft: ['Draft', 'idle'] };
const EVERY_MS = 180_000;

const n = (v: number) => v.toLocaleString();
const ago = (iso: string | null) => {
  const m = iso ? Math.floor((Date.now() - Date.parse(iso)) / 60_000) : NaN;
  if (!Number.isFinite(m)) return '';
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 2880 ? 'yesterday' : `${Math.floor(m / 1440)} days ago`;
};

interface Data { progress: WorkspaceProgress | null; flows: ProjectWorkflow[]; watch: WatchStats; error: string }

function FinderDashboard({ project, pulse }: { project: Project; pulse: Pulse }) {
  const [data, setData] = useState<Data | null>(null);
  const [credit, setCredit] = useState<CreditStatus | null>(null);

  const load = useCallback(async () => {
    const [p, w] = await Promise.all([workspaceProgress(project.id), fetchWorkflows(project.id)]);
    /* What was read before stays on the screen when a later reading fails. */
    setData(was => ({
      progress: p.success ? p : was?.progress ?? null,
      flows: w.error ? was?.flows ?? [] : w.workflows, watch: w.error ? was?.watch ?? {} : w.watch,
      error: p.success ? w.error : p.error || 'The results could not be read just now.',
    }));
  }, [project.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first reading; set after it answers
    void load();
    const id = window.setInterval(() => { if (!document.hidden) void load(); }, EVERY_MS);
    return () => window.clearInterval(id);
  }, [load]);
  useEffect(() => {
    if (!featureReady('payg')) return;
    let live = true;
    void creditStatus().then(r => { if (live && r.success) setCredit(r.credit); });
    return () => { live = false; };
  }, []);

  const board = `/autopilot?project=${encodeURIComponent(project.id)}`;
  const [word, tone] = STATE[project.status] ?? STATE.off;
  const p = data?.progress ?? null;
  const cards = (pulse.board[project.id] ?? []).filter(c => c.status === 'awaiting');
  const drafts = (p?.prospects ?? []).filter(x => x.needsYou);
  const replied = (p?.prospects ?? []).filter(x => x.replies > 0).sort((a, b) => b.lastAt.localeCompare(a.lastAt)).slice(0, 5);
  const todo = setupSteps({ portfolios: pulse.portfolios, projects: pulse.projects }).filter(s => s.blocking && s.state !== 'done');
  const failed = Object.values(data?.watch ?? {}).reduce((a, w) => a + w.failed, 0);
  const figure = (v: number | undefined) => (p ? n(v ?? 0) : data ? 'Not read' : '…');

  return (
    <div className="fd fd-page" data-testid="fd-dashboard">
      <header className="fd-head">
        <div>
          <h1>{project.name}</h1>
          <p><span className="fd-pill" data-tone={tone}>{word}</span>{project.lastActedAt && <span>Last worked {ago(project.lastActedAt)}</span>}</p>
        </div>
        <Link to={board} className="fd-btn fd-btn-main">Open campaigns <ArrowRight size={16} aria-hidden /></Link>
      </header>

      {data?.error && <div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden /><div><b>{data.error}</b></div><button type="button" className="fd-btn" onClick={() => void load()}>Try again</button></div>}
      {project.lastError && <div className="fd-card fd-say" role="status"><CircleAlert size={18} aria-hidden /><div><b>The last run had a problem</b><p>{project.lastError}</p></div></div>}

      <dl className="fd-tiles">
        <div><dt>People found</dt><dd>{figure(p?.totals.reached.found)}</dd><dd className="fd-sub">who fit this business</dd></div>
        <div><dt>Emails sent</dt><dd>{figure(p?.totals.emails)}</dd><dd className="fd-sub">{p ? `to ${n(p.totals.reached.written ?? 0)} ${p.totals.reached.written === 1 ? 'person' : 'people'}` : ''}{failed > 0 ? `, ${n(failed)} failed in 14 days` : ''}</dd></div>
        <div><dt>Replies</dt><dd>{figure(p?.totals.replies)}</dd><dd className="fd-sub">{drafts.length ? `${n(drafts.length)} waiting for your answer` : 'from people you wrote to'}</dd></div>
        <div><dt>Meetings booked</dt><dd>{figure(p?.totals.reached.booked)}</dd><dd className="fd-sub">{p ? `${n(p.totals.appointments)} still ahead` : ''}</dd></div>
        {credit?.onPayg && (
          <div><dt>Credit left</dt><dd>{creditMoney(credit.wallet.balance)}</dd><dd className="fd-sub">{creditMoney(credit.wallet.spentToday)} of {creditMoney(credit.wallet.budget)} spent today</dd></div>
        )}
      </dl>

      <div className="fd-cols">
        <div className="fd-col">
          <section className="fd-card" aria-labelledby="fd-camps">
            <h2 id="fd-camps">Campaigns</h2>
            {!data ? <p className="fd-none"><Loader size={14} className="spin" /> Reading your campaigns…</p>
              : data.flows.length === 0 ? (
                <p className="fd-none">{data.error ? 'The campaigns could not be read.' : <>No campaigns yet. <Link to={board}>Set up the first one</Link>.</>}</p>
              ) : (
                <>
                  <table className="fd-table">
                    <thead><tr><th scope="col">Campaign</th><th scope="col">People</th><th scope="col">Emailed</th><th scope="col">Replied</th><th scope="col">Booked</th></tr></thead>
                    <tbody>{data.flows.map(f => <CampaignRow key={f.id} flow={f} p={p} to={board} />)}</tbody>
                  </table>
                  {!!p?.more && <p className="fd-note-line">Counted from the newest {n(p.prospects.length)} people. {n(p.more)} more are on the Prospects tab.</p>}
                </>
              )}
          </section>
          <section className="fd-card" aria-labelledby="fd-replies">
            <h2 id="fd-replies">Latest replies</h2>
            {replied.length === 0
              ? <p className="fd-none">{p ? 'No replies yet. They appear here as they arrive.' : data ? 'The replies could not be read.' : 'Reading…'}</p>
              : <ul className="fd-list">{replied.map(r => <li key={r.id}><Link to="/conversations"><span className="fd-dot" aria-hidden>{r.name.trim()[0]?.toUpperCase() ?? '?'}</span><span><b>{r.name}</b><small>{[r.business, ago(r.lastAt)].filter(Boolean).join(', ')}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}</ul>}
          </section>
        </div>

        <div className="fd-col">
          {todo.length > 0 && (
            <section className="fd-card" aria-labelledby="fd-todo">
              <h2 id="fd-todo">Before emails can go out</h2>
              <ul className="fd-list">
                {todo.map(s => <li key={s.id}><Link to={s.route}><PenLine size={15} aria-hidden /><span><b>{s.title}</b><small>{s.detail}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}
              </ul>
            </section>
          )}
          <section className="fd-card" aria-labelledby="fd-wait">
            <h2 id="fd-wait">Waiting for your yes</h2>
            {cards.length === 0 && drafts.length === 0
              ? !p ? <p className="fd-none">{data ? 'Replies waiting for you could not be read.' : 'Reading…'}</p>
              : <p className="fd-none"><Check size={15} aria-hidden /> Nothing is waiting for you.</p>
              : (
                <ul className="fd-list">
                  {drafts.slice(0, 5).map(d => <li key={d.id}><Link to={board}><MessageSquareText size={15} aria-hidden /><span><b>Answer {d.name}</b><small>A reply is drafted for you to check</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}
                  {cards.slice(0, 5).map(c => <li key={c.id}><Link to={board}><PenLine size={15} aria-hidden /><span><b>{c.summary}</b>{c.because && <small>{c.because}</small>}</span><ArrowRight size={14} aria-hidden /></Link></li>)}
                  {(cards.length > 5 || drafts.length > 5) && <li className="fd-note-line">The rest are on Campaigns.</li>}
                </ul>
              )}
          </section>
        </div>
      </div>
    </div>
  );
}

function CampaignRow({ flow, p, to }: { flow: ProjectWorkflow; p: WorkspaceProgress | null; to: string }) {
  const [word, tone] = FLOW[flow.status] ?? FLOW.draft;
  const mine = (p?.prospects ?? []).filter(x => x.workflowId === flow.id);
  const count = (f: (x: ProspectProgress) => boolean) => (p ? n(mine.filter(f).length) : '…');
  return (
    <tr>
      <th scope="row"><Link to={to}>{flow.name}</Link><span className="fd-pill" data-tone={tone}>{word}</span></th>
      <td data-label="People">{count(() => true)}</td>
      <td data-label="Emailed">{count(x => x.emails > 0)}</td>
      <td data-label="Replied">{count(x => x.replies > 0)}</td>
      <td data-label="Booked">{count(x => !!x.steps.booked)}</td>
    </tr>
  );
}
