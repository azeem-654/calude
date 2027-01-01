/**
 * The campaigns of one business workspace (docs/CLIENT-FINDER-PLAN.md §7 step 3).
 *
 * What AI Autopilot already runs for this business is listed under them, where
 * it is still worked: those do send, and hiding them would hide mail going out.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CircleAlert, Loader, Plus } from 'lucide-react';
import { fetchWorkflows, type ProjectWorkflow } from '../../services/autopilot';
import { refreshCampaigns, useCampaigns, type CampaignView } from '../../services/clientCampaign';
import { NoBusiness, StatePill } from './parts';
import { useBusiness } from './useBusiness';
import { about, NOT_SENT } from './words';
import './finder.css';

const FLOW: Record<ProjectWorkflow['status'], [string, string]> = { active: ['Running', 'good'], paused: ['Paused', 'warn'], draft: ['Draft', 'idle'] };

export default function FinderCampaigns() {
  const { project, state } = useBusiness();
  const list = useCampaigns(project?.id);
  const [flows, setFlows] = useState<{ of: string; rows: ProjectWorkflow[] } | null>(null);
  const pid = project?.id;
  useEffect(() => {
    if (!pid) return;
    let live = true;
    void fetchWorkflows(pid).then(w => { if (live && !w.error) setFlows({ of: pid, rows: w.workflows }); });
    return () => { live = false; };
  }, [pid]);

  if (state === 'loading') return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Loading your campaigns…</div>;
  if (!project && state === 'ready') return <NoBusiness />;
  const old = flows && flows.of === pid ? flows.rows : [];
  return (
    <div className="fd fd-page" data-testid="fd-campaigns">
      <header className="fd-head">
        <div><h1>Campaigns</h1><p>{project?.name}. Each one looks for one kind of customer.</p></div>
        {!!list.rows.length && <Link to="/campaigns/new" className="fd-btn fd-btn-main"><Plus size={16} aria-hidden /> New campaign</Link>}
      </header>
      {(state === 'unreadable' || list.state === 'unreadable') && (
        <div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden /><div><b>The campaigns could not be read just now.</b><p>Nothing is lost.</p></div>
          {pid && <button type="button" className="fd-btn" onClick={() => void refreshCampaigns(pid)}>Try again</button>}</div>
      )}
      {list.state === 'loading' && state === 'ready' && <p className="fd-none" role="status"><Loader size={14} className="spin" aria-hidden /> Reading your campaigns…</p>}
      {list.state === 'ready' && !list.rows.length && (
        <section className="fd-card fd-empty"><h2>No campaigns yet</h2>
          <p>Say who you want as a customer, like “Hotels in Dallas”. We find them, check each one, and ask you before anybody is written to.</p>
          <Link to="/campaigns/new" className="fd-btn fd-btn-main"><Plus size={16} aria-hidden /> Start the first one</Link></section>
      )}
      {!!list.rows.length && (
        <section className="fd-card" aria-label="Your campaigns">
          <table className="fd-table fd-camps">
            <thead><tr><th scope="col">Campaign</th><th scope="col">To check</th><th scope="col">Approved</th><th scope="col">To choose from</th></tr></thead>
            <tbody>{list.rows.map(c => <Row key={c.id} c={c} />)}</tbody>
          </table>
          <p className="fd-note-line">{NOT_SENT}</p>
        </section>
      )}
      {!!old.length && (
        <section className="fd-card" aria-labelledby="fd-old">
          <h2 id="fd-old">In AI Autopilot</h2>
          <p className="fd-help">Made there, and worked there. These can send by themselves while they run.</p>
          <ul className="fd-list fd-old">{old.map(f => <li key={f.id}><Link to={`/autopilot?project=${encodeURIComponent(project!.id)}`}><span><b>{f.name}</b></span><span className="fd-pill" data-tone={FLOW[f.status]?.[1]}>{FLOW[f.status]?.[0]}</span><ArrowRight size={14} aria-hidden /></Link></li>)}</ul>
        </section>
      )}
    </div>
  );
}
function Row({ c }: { c: CampaignView }) {
  return (
    <tr>
      <th scope="row"><Link to={`/campaigns/${encodeURIComponent(c.id)}`}>{c.name}</Link><StatePill c={c} /></th>
      <td data-label="To check">{c.counts.waiting.toLocaleString()}</td>
      <td data-label="Approved">{c.counts.approved.toLocaleString()}</td>
      <td data-label="To choose from">{c.kind === 'import' ? 'Your list' : c.found ? about(c.found.emails, c.found.more) : 'Not counted'}</td>
    </tr>
  );
}
