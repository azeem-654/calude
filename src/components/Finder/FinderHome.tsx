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
 * The box starts a set-up (StartBox.tsx), and its cards are at `/?setup=<id>`
 * (FinderSetup.tsx). An account with no business yet and one half set up opens
 * that one, on whichever device: nothing answered is asked twice.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, CircleAlert, Loader, MessageSquareText, Pause, PenLine, TrendingUp } from 'lucide-react';
import { readPulse, watchPulse, type Pulse } from '../../services/autopilotPulse';
import { fetchWorkflows, type ProjectWorkflow, type WatchStats } from '../../services/autopilot';
import { workspaceProgress, type ProspectProgress, type WorkspaceProgress } from '../../services/finders';
import { useCurrentProject } from '../../services/currentProject';
import { creditMoney } from '../../../worker/src/lib/allowances';
import { creditStatus, type CreditStatus } from '../../services/credit';
import { featureReady } from '../../services/features';
import { setupSteps } from '../../services/setup';
import { openSetups, startSetup, type OpenSetup } from '../../services/clientSetup';
import { brought, forgetStart, siteName } from '../../services/startSite';
import { useCampaigns, type CampaignView } from '../../services/clientCampaign';
import { useManage } from '../../services/clientManage';
import { useTalks } from '../../services/clientReplies';
import { SORT_WORD } from '../../../worker/src/lib/clientRepliesPlan';
import type { Project } from '../../services/projects';
import FinderSetup from './FinderSetup';
import StartBox from './StartBox';
import { StatePill } from './parts';
import { ago, businesses, many } from './words';
import './finder.css';

export default function FinderHome() {
  const [params] = useSearchParams();
  const [pulse, setPulse] = useState<Pulse | null>(null);
  useEffect(() => watchPulse(setPulse), []);
  const project = useCurrentProject(pulse?.projects ?? []);
  const setup = params.get('setup') ?? '';
  const another = params.get('new') === '1';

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
  if (setup) return <FinderSetup key={setup} id={setup} />;
  if (!project || another) return <Start business={!!project} another={another} />;
  return <FinderDashboard key={project.id} project={project} pulse={pulse} />;
}

/**
 * The box, or the set-up that was left half way when there is no business yet.
 * Somebody who pasted their website on the public site has pressed the button
 * already: their set-up starts by itself, once.
 */
function Start({ business, another }: { business: boolean; another: boolean }) {
  const [open, setOpen] = useState<OpenSetup[] | null>(null);
  const navigate = useNavigate();
  const [said] = useState(brought);
  const site = !business && !another && said && 'website' in said ? said.website : '';
  const [starting, setStarting] = useState(!!site);
  const read = useCallback(async () => { const r = await openSetups(); setOpen(r.success ? r.setups : []); }, []);
  useEffect(() => { void openSetups().then(r => setOpen(r.success ? r.setups : [])); }, []);
  const none = open !== null && !open.length;
  useEffect(() => {
    if (!site || !none) return;
    void startSetup({ website: site }).then(r => {
      if (!r.success) { setStarting(false); return; }
      forgetStart(); navigate(`/?setup=${encodeURIComponent(r.setup.id)}`, { replace: true });
    });
  }, [site, none, navigate]);
  if (!open || (starting && none)) return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> {starting ? `Opening ${siteName(site)}…` : 'Loading…'}</div>;
  if (!business && !another && open.length && !said) return <Navigate to={`/?setup=${encodeURIComponent(open[0].id)}`} replace />;
  return <StartBox another={business} open={open} onChange={() => void read()} />;
}

/* ── After it: the dashboard ────────────────────────────────────────────── */

const STATE: Record<Project['status'], [string, string]> = {
  running: ['Running', 'good'], learning: ['Getting to know your business', 'good'], paused: ['Paused', 'warn'], off: ['Not started', 'idle'],
};
const FLOW: Record<ProjectWorkflow['status'], [string, string]> = { active: ['Running', 'good'], paused: ['Paused', 'warn'], draft: ['Draft', 'idle'] };
const EVERY_MS = 180_000;

const n = (v: number) => v.toLocaleString();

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
  const mine = useCampaigns(project.id), inbox = useTalks(project.id);
  const asks = mine.rows.filter(c => c.counts.waiting > 0);
  const toRead = mine.rows.filter(c => c.mails.read > 0), paused = mine.rows.filter(c => c.pausedWhy), { manage } = useManage(project.id), ideas = manage?.suggestions.length ?? 0;
  /* Set up here, a business has nothing to learn first: what is true is whether anything of its own is running. */
  const plain = project.status === 'learning' && Array.isArray(project.brief?.plannerChannels) && !project.brief.plannerChannels.length;
  const [word, tone] = plain ? (data?.flows.some(f => f.status === 'active') || mine.rows.some(c => c.state === 'working') ? STATE.running : ['Set up', 'good']) : STATE[project.status] ?? STATE.off;
  const p = data?.progress ?? null;
  const cards = (pulse.board[project.id] ?? []).filter(c => c.status === 'awaiting');
  const drafts = (p?.prospects ?? []).filter(x => x.needsYou);
  const replied = (p?.prospects ?? []).filter(x => x.replies > 0).filter(x => !inbox.rows.some(t => t.id === x.id)).sort((a, b) => b.lastAt.localeCompare(a.lastAt)).slice(0, 5);
  const talks = inbox.rows.filter(t => t.sort !== 'auto'), answers = inbox.rows.filter(t => t.open), asked = inbox.counts.open + drafts.length;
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
        <Link to="/campaigns" className="fd-btn fd-btn-main">Open campaigns <ArrowRight size={16} aria-hidden /></Link>
      </header>

      {data?.error && <div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden /><div><b>{data.error}</b></div><button type="button" className="fd-btn" onClick={() => void load()}>Try again</button></div>}
      {project.lastError && <div className="fd-card fd-say" role="status"><CircleAlert size={18} aria-hidden /><div><b>The last run had a problem</b><p>{project.lastError}</p></div></div>}

      <dl className="fd-tiles">
        <div><dt>People found</dt><dd>{figure(p?.totals.reached.found)}</dd><dd className="fd-sub">who fit this business</dd></div>
        <div><dt>Emails sent</dt><dd>{figure(p?.totals.emails)}</dd><dd className="fd-sub">{p ? `to ${n(p.totals.reached.written ?? 0)} ${p.totals.reached.written === 1 ? 'person' : 'people'}` : ''}{failed > 0 ? `, ${n(failed)} failed in 14 days` : ''}</dd></div>
        <div><dt>Replies</dt><dd>{figure(p?.totals.replies)}</dd><dd className="fd-sub">{asked ? `${n(asked)} waiting for your answer` : 'from people you wrote to'}</dd></div>
        <div><dt>Meetings booked</dt><dd>{figure(p?.totals.reached.booked)}</dd><dd className="fd-sub">{p ? `${n(p.totals.appointments)} still ahead` : ''}</dd></div>
        {credit?.onPayg && (
          <div><dt>Credit left</dt><dd>{creditMoney(credit.wallet.balance)}</dd><dd className="fd-sub">{creditMoney(credit.wallet.spentToday)} of {creditMoney(credit.wallet.budget)} spent today</dd></div>
        )}
      </dl>

      <div className="fd-cols">
        <div className="fd-col">
          <section className="fd-card" aria-labelledby="fd-camps">
            <h2 id="fd-camps">Campaigns</h2>
            {!data || mine.state === 'loading' ? <p className="fd-none"><Loader size={14} className="spin" /> Reading your campaigns…</p>
              : data.flows.length + mine.rows.length === 0 ? (
                <p className="fd-none">{data.error || mine.state === 'unreadable' ? 'The campaigns could not be read.' : <>No campaigns yet. <Link to="/campaigns/new">Set up the first one</Link>.</>}</p>
              ) : (
                <>
                  <table className="fd-table">
                    <thead><tr><th scope="col">Campaign</th><th scope="col">People</th><th scope="col">Emailed</th><th scope="col">Replied</th><th scope="col">Interested</th></tr></thead>
                    <tbody>{mine.rows.slice(0, 8).map(c => <FoundRow key={c.id} c={c} />)}{data.flows.map(f => <CampaignRow key={f.id} flow={f} p={p} to={board} />)}</tbody>
                  </table>
                  {!!p?.more && <p className="fd-note-line">Counted from the newest {n(p.prospects.length)} people. {n(p.more)} more are on the Prospects tab.</p>}
                </>
              )}
          </section>
          <section className="fd-card" aria-labelledby="fd-replies">
            <h2 id="fd-replies">Latest replies</h2>
            {replied.length + talks.length === 0
              ? <p className="fd-none">{p ? 'No replies yet. They appear here as they arrive.' : data ? 'The replies could not be read.' : 'Reading…'}</p>
              : <ul className="fd-list">{talks.slice(0, 5).map(t => <li key={t.id}><Link to={`/replies?show=all&who=${encodeURIComponent(t.id)}`}><span className="fd-dot" aria-hidden>{t.name.trim()[0]?.toUpperCase() ?? '?'}</span><span><b>{t.name}</b><small>{[t.sort && SORT_WORD[t.sort], ago(t.at)].filter(Boolean).join(', ')}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}{replied.slice(0, Math.max(0, 5 - talks.length)).map(r => <li key={r.id}><Link to="/conversations"><span className="fd-dot" aria-hidden>{r.name.trim()[0]?.toUpperCase() ?? '?'}</span><span><b>{r.name}</b><small>{[r.business, ago(r.lastAt)].filter(Boolean).join(', ')}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}</ul>}
          </section>
        </div>

        <div className="fd-col">
          {/* A mailbox of their own carries AI Autopilot's campaigns. The client finder's go through ours. */}
          {todo.length > 0 && !!data?.flows.length && (
            <section className="fd-card" aria-labelledby="fd-todo">
              <h2 id="fd-todo">Before emails can go out</h2>
              <ul className="fd-list">
                {todo.map(s => <li key={s.id}><Link to={s.route}><PenLine size={15} aria-hidden /><span><b>{s.title}</b><small>{s.detail}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}
              </ul>
            </section>
          )}
          <section className="fd-card" aria-labelledby="fd-wait">
            <h2 id="fd-wait">Waiting for your yes</h2>
            {cards.length === 0 && drafts.length === 0 && asks.length === 0 && toRead.length === 0 && answers.length === 0 && paused.length === 0 && !ideas
              ? !p ? <p className="fd-none">{data ? 'Replies waiting for you could not be read.' : 'Reading…'}</p>
              : <p className="fd-none"><Check size={15} aria-hidden /> Nothing is waiting for you.</p>
              : (
                <ul className="fd-list">
                  {answers.slice(0, 5).map(t => <li key={`t-${t.id}`}><Link to={`/replies?who=${encodeURIComponent(t.id)}`}><MessageSquareText size={15} aria-hidden /><span><b>Answer {t.name}</b><small>{t.sort === 'hot' ? 'Interested' : t.said}{t.drafted ? ', an answer is drafted' : ''}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}
                  {paused.slice(0, 5).map(c => <li key={`p-${c.id}`}><Link to={`/campaigns/${encodeURIComponent(c.id)}?tab=sending`}><Pause size={15} aria-hidden /><span><b>We paused {c.name}</b><small>{c.pausedWhy}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}
                  {ideas > 0 && <li><Link to="/campaigns"><TrendingUp size={15} aria-hidden /><span><b>{many(ideas, 'suggestion', 'suggestions')} for your campaigns</b><small>{manage!.suggestions[0].campaign}: {manage!.suggestions[0].button.replace(/^./, x => x.toLowerCase())}</small></span><ArrowRight size={14} aria-hidden /></Link></li>}
                  {toRead.slice(0, 5).map(c => <li key={`m-${c.id}`}><Link to={`/campaigns/${encodeURIComponent(c.id)}?tab=sending`}><PenLine size={15} aria-hidden /><span><b>{c.name}</b><small>{n(c.mails.read)} {c.mails.read === 1 ? 'email' : 'emails'} to read</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}
                  {asks.slice(0, 5).map(c => <li key={c.id}><Link to={`/campaigns/${encodeURIComponent(c.id)}?tab=people`}><Check size={15} aria-hidden /><span><b>{c.name}</b><small>{c.kind === 'import' ? `${n(c.counts.waiting)} people to check` : `${businesses(c.counts.waiting)} to check`}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}
                  {drafts.slice(0, 5).map(d => <li key={d.id}><Link to={board}><MessageSquareText size={15} aria-hidden /><span><b>Answer {d.name}</b><small>A reply is drafted for you to check</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}
                  {cards.slice(0, 5).map(c => <li key={c.id}><Link to={board}><PenLine size={15} aria-hidden /><span><b>{c.summary}</b>{c.because && <small>{c.because}</small>}</span><ArrowRight size={14} aria-hidden /></Link></li>)}
                  {(cards.length > 5 || drafts.length > 5 || asks.length > 5) && <li className="fd-note-line"><Link to="/approvals">See all of them</Link></li>}
                </ul>
              )}
          </section>
        </div>
      </div>
    </div>
  );
}

/** One of the client finder's own. */
function FoundRow({ c }: { c: CampaignView }) {
  return (
    <tr>
      <th scope="row"><Link to={`/campaigns/${encodeURIComponent(c.id)}`}>{c.name}</Link><StatePill c={c} /></th>
      <td data-label="People">{n(c.counts.waiting + c.counts.approved + c.counts.checking + c.counts.finding)}</td><td data-label="Emailed">{n(c.mails.wrote)}</td><td data-label="Replied">{n(c.mails.replied)}</td><td data-label="Interested">{n(c.mails.hot)}</td>
    </tr>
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
      <td data-label="Interested" title="AI Autopilot does not sort its answers">–</td>
    </tr>
  );
}
