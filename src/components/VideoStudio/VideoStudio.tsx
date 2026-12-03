/**
 * AI Video Studio — a long recording in, a cleaned long video, distinct
 * Shorts, captions, PNG thumbnails and per-video metadata out, saved into the
 * workspace and its AI Autopilot project (docs/VIDEO-STUDIO.md).
 *
 * /video-studio                 the studio: a welcome ("What would you like to
 *                               do?") over the projects, then Quick Shorts,
 *                               Repurpose, Media Library, Brand Kit, Exports,
 *                               Ready to Publish, Templates
 * /video-studio?new=1&project=  a new project: goal → a big upload screen (the
 *                               goal's choices folded under Options) → the
 *                               progress screen → the editor (optionally for
 *                               an Autopilot project)
 * /video-studio?tab=quick-shorts  the older AI Shorts maker (a Short from a
 *                               topic, link or script — no recording needed)
 * /video-studio?tab=repurpose   the older Repurposing module (one video idea
 *                               out to a campaign across channels)
 * /video-studio?tab=media&record=1  the Media Library with the Screen Recorder
 *                               open (ScreenRecorder.tsx)
 * /video-studio/:id             the editor
 *
 * The two older modules were separate pages (/ai-shorts, /social-automation,
 * which now lead here). They are kept whole and drawn outside the studio's
 * frame, because they were built for the app's own page.
 *
 * Everything shown is read from the server; nothing here advances on a timer
 * or claims a step happened that did not.
 */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Clapperboard, Film, Plus, Loader, ShieldCheck, Upload, Palette, Download, CalendarDays, LayoutTemplate, X, Link2, Rocket } from 'lucide-react';
import {
  listVideoProjects, videoCapabilities, clock, STATUS_LABEL, TEMPLATES,
  type Capability, type ProjectSummary, type Usage, type Template,
} from '../../services/videoStudio';
import { GoalGrid, GoalOptions, defaultResult, type GoalKey, type WizardResult } from './WelcomeWizard';
import StudioHome from './StudioHome';
import { featureReady } from '../../services/features';
import './videoStudio.css';

/* The incubator (docs/INCUBATOR.md, `video-studio`): editing and Shorts are
   on the testing site only — the owner found problems to fix before
   customers meet them (2026-11-14). On live this page is the Media Library
   alone, because Graphics Designer saves pictures there and other screens
   link to it; every other address under /video-studio (the editor, a new
   project, Quick Shorts, Repurpose) says it is coming soon. */
const EDITING = featureReady('video-studio');

/* Only what the first screen draws is in this file's chunk. The editor (player,
   timeline, recorder), the upload form and the other tabs load when opened:
   all of it up front was ~620KB before anything showed, 6.1s on a phone over
   mobile data (mobile audit 2026-12-03, #43). */
const VideoEditor = lazy(() => import('./VideoEditor'));
const NewVideoProject = lazy(() => import('./NewVideoProject'));
const BrandKit = lazy(() => import('./BrandKit'));
const MediaLibrary = lazy(() => import('./VideoLibrary').then(m => ({ default: m.MediaLibrary })));
const ExportsList = lazy(() => import('./VideoLibrary').then(m => ({ default: m.ExportsList })));
const ReadyToPublish = lazy(() => import('./VideoLibrary').then(m => ({ default: m.ReadyToPublish })));
const PicturesOnly = lazy(() => import('./VideoLibrary').then(m => ({ default: m.PicturesOnly })));
const QuickShorts = lazy(() => import('../VideoShorts/VideoShorts'));
const Repurposing = lazy(() => import('../SocialAutomation/SocialAutomation'));

type Tab = 'projects' | 'quick-shorts' | 'repurpose' | 'media' | 'brand' | 'exports' | 'publish' | 'templates';
const ALL_TABS: { key: Tab; label: string; icon: typeof Film }[] = [
  { key: 'projects', label: 'Projects', icon: Film },
  { key: 'quick-shorts', label: 'Quick Shorts', icon: Link2 },
  { key: 'repurpose', label: 'Repurpose', icon: Rocket },
  { key: 'media', label: 'Media Library', icon: Upload },
  { key: 'brand', label: 'Brand Kit', icon: Palette },
  { key: 'exports', label: 'Exports', icon: Download },
  { key: 'publish', label: 'Ready to Publish', icon: CalendarDays },
  { key: 'templates', label: 'Templates', icon: LayoutTemplate },
];
const TABS = EDITING ? ALL_TABS : ALL_TABS.filter(t => t.key === 'media');

/** What any other address under /video-studio shows on live. */
function ComingSoon() {
  const navigate = useNavigate();
  return (
    <div className="vs-note" data-testid="vs-coming-soon" style={{ marginBottom: 14 }}>
      <Clapperboard size={16} />
      <span><b>Video editing and AI Shorts are coming soon.</b> They are being tested and are not open yet. Your Media Library is here in the meantime.{' '}
        <button type="button" className="vs-btn ghost sm" onClick={() => navigate('/video-studio?tab=media', { replace: true })}>Open the Media Library</button></span>
    </div>
  );
}

export function CapabilityPanel({ caps, usage, onClose }: { caps: Capability[]; usage: Usage | null; onClose: () => void }) {
  const word: Record<string, string> = { working: 'Working', needs_configuration: 'Needs configuration', unavailable: 'Unavailable', planned: 'Planned' };
  return (
    <div className="vs-modal-back" role="dialog" aria-modal="true" aria-label="What Video Studio can do" onClick={onClose}>
      <div className="vs-modal" style={{ maxWidth: 720 }} onClick={e => e.stopPropagation()}>
        <div className="vs-row" style={{ marginBottom: 6 }}>
          <h2 style={{ margin: 0, fontSize: 17 }}>What works today</h2>
          <span className="vs-spacer" />
          <button type="button" className="vs-btn ghost sm" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <p className="vs-sub">Every feature is listed with its real state. Nothing marked anything but <b>Working</b> is offered as if it were.</p>
        <div className="vs-caps" data-testid="vs-capabilities">
          {caps.map(c => (
            <div key={c.key} className="vs-cap-row" data-cap={c.key} data-status={c.status}>
              <div><b>{c.label}</b>{c.note && <small>{c.note}</small>}</div>
              <span className={`vs-badge ${c.status}`}>{word[c.status]}</span>
            </div>
          ))}
        </div>
        {usage && (
          <p className="vs-sub" style={{ marginTop: 12 }}>
            This month: {usage.used.sourceMin} of {usage.limits.sourceMin} source minutes, {usage.used.renderMin} of {usage.limits.renderMin} render minutes, {usage.used.storageGb} of {usage.limits.storageGb} GB stored
            {usage.tier === 'trial' ? ' (trial allowance)' : usage.tier === 'ended' ? ' — your trial has ended, so nothing new is processed' : ''}.
          </p>
        )}
      </div>
    </div>
  );
}

function Templates({ onUse }: { onUse: (t: Template) => void }) {
  return (
    <div className="vs-grid" data-testid="vs-templates">
      {TEMPLATES.map(t => (
        <div key={t.key} className="vs-card" style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
          <h2><LayoutTemplate size={16} /> {t.name}</h2>
          <p className="vs-sub" style={{ margin: 0 }}>{t.blurb}</p>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)', fontStyle: 'italic' }}>“{t.prompt}”</p>
          <div><button type="button" className="vs-btn primary sm" onClick={() => onUse(t)}>Use this template</button></div>
        </div>
      ))}
    </div>
  );
}

export default function VideoStudio() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const asked = params.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(EDITING ? asked || 'projects' : 'media');
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState('');
  const [caps, setCaps] = useState<Capability[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [showCaps, setShowCaps] = useState(false);
  const [template, setTemplate] = useState<Template | null>(null);
  const [plan, setPlan] = useState<WizardResult | null>(null);
  const [goal, setGoal] = useState<GoalKey | null>(null);
  const creating = EDITING && params.get('new') === '1';
  /* Somebody followed a link to a part that is not open on live. */
  const held = !EDITING && (!!id || params.get('new') === '1' || (!!asked && asked !== 'media'));
  useEffect(() => { const t = params.get('tab') as Tab | null; if (t && TABS.some(x => x.key === t)) setTab(t); }, [params]);

  useEffect(() => {
    if (id || !EDITING) return;
    let alive = true;
    void listVideoProjects().then(r => { if (!alive) return; if (r.success) setProjects(r.projects ?? []); else setError(r.error ?? 'Could not load projects.'); });
    void videoCapabilities().then(r => { if (alive && r.success) { setCaps(r.capabilities); setUsage(r.usage); } });
    const t = setInterval(() => void listVideoProjects().then(r => { if (alive && r.success) setProjects(r.projects ?? []); }), 15_000);
    return () => { alive = false; clearInterval(t); };
  }, [id, creating]);

  const missing = useMemo(() => caps.filter(c => ['storage', 'engine', 'transcription'].includes(c.key) && c.status !== 'working'), [caps]);

  const opening = <p style={{ padding: 30, display: 'flex', gap: 8, alignItems: 'center', color: '#6b7280' }}><Loader size={16} className="spin" /> Opening…</p>;
  if (id && EDITING) return <div className="vs vs-editing"><Suspense fallback={opening}><VideoEditor id={id} /></Suspense></div>;

  const go = (t: Tab) => { setTab(t); setPlan(null); setGoal(null); setTemplate(null); setParams(t === 'projects' ? {} : { tab: t }, { replace: true }); };
  const startNew = (t: Template | null = null) => { setTemplate(t); setPlan(null); setGoal(null); setParams({ new: '1', ...(params.get('project') ? { project: params.get('project')! } : {}) }); };
  const cancelNew = () => { setTemplate(null); setPlan(null); setGoal(null); setParams({}); };
  /* A goal goes straight to the upload screen with its defaults. */
  const pickGoal = (g: GoalKey) => { setGoal(g); setPlan(defaultResult(g)); setTemplate(null); setParams({ new: '1', ...(params.get('project') ? { project: params.get('project')! } : {}) }); };
  const transcription = caps.find(c => c.key === 'transcription') ?? null;
  const embedded = EDITING && !creating && (tab === 'quick-shorts' || tab === 'repurpose');

  const fallback = opening;
  return (
    <>
    <div className="vs" data-testid="video-studio">
      <div className="vs-head">
        <span className="vs-mark"><Clapperboard size={22} /></span>
        <div className="vs-grow">
          <h1>{EDITING ? 'AI Video Studio' : 'Media Library'}</h1>
          <p>{EDITING
            ? 'Upload a recording: get it cleaned, its noise reduced, music under it, distinct Shorts, captions, thumbnails, posts and a quiz — saved to your content and your AI Autopilot business workspaces.'
            : 'Your pictures, kept for your posts, pages and emails.'}</p>
        </div>
        {EDITING && <button type="button" className="vs-btn" onClick={() => setShowCaps(true)}><ShieldCheck size={15} /> What works</button>}
        {EDITING && !creating && <button type="button" className="vs-btn ai" onClick={() => startNew()} data-testid="vs-new"><Plus size={16} /> New video project</button>}
      </div>

      {held && <ComingSoon />}
      {missing.length > 0 && (
        <div className="vs-note warn" style={{ marginBottom: 14 }} data-testid="vs-missing">
          <ShieldCheck size={16} />
          <span>{missing.map(m => m.label).join(', ')} {missing.length === 1 ? 'needs' : 'need'} setting up before videos can be processed. Projects can be created now; processing waits and says so. <button type="button" className="vs-btn ghost sm" onClick={() => setShowCaps(true)}>Details</button></span>
        </div>
      )}

      {creating ? (
        template || plan ? (
          <Suspense fallback={fallback}><NewVideoProject
            key={goal ?? template?.key ?? 'new'}
            template={plan?.template ?? template}
            want={plan?.want}
            autopilotProjectId={params.get('project') ?? ''}
            transcription={transcription}
            options={goal ? <GoalOptions goal={goal} onChange={setPlan} /> : undefined}
            onCancel={() => { setPlan(null); setGoal(null); setTemplate(null); }}
            onCreated={pid => navigate(`/video-studio/${pid}`)}
          /></Suspense>
        ) : (
          <div className="vs-col" style={{ gap: 12 }}>
            <GoalGrid onTab={t => go(t)} onPick={pickGoal} />
            <div><button type="button" className="vs-btn ghost sm" onClick={cancelNew}><X size={14} /> Cancel</button></div>
          </div>
        )
      ) : (
        <>
          <div className="vs-tabs" role="tablist">
            {TABS.map(t => (
              <button key={t.key} type="button" role="tab" className="vs-tab" aria-selected={tab === t.key} onClick={() => go(t.key)} data-tab={t.key}>
                <t.icon size={15} /> {t.label}
                {t.key === 'projects' && projects?.length ? <span className="vs-count">{projects.length}</span> : null}
              </button>
            ))}
          </div>
          {tab === 'projects' && (
            error ? <div className="vs-note bad">{error}</div>
              : !projects ? <p className="vs-sub"><Loader size={14} className="spin" /> Loading…</p>
                : <StudioHome projects={projects} usage={usage}
                    onRecord={() => { setTab('media'); setParams({ tab: 'media', record: '1' }, { replace: true }); }}
                    onUpload={() => startNew()} onGoal={pickGoal} onTab={t => go(t)} onOpen={pid => navigate(`/video-studio/${pid}`)} />
          )}
          {tab === 'quick-shorts' && <div className="vs-note" data-testid="vs-quick-note"><Link2 size={15} /> <span><b>Quick Shorts</b> makes a Short from a topic, a link or a script — no recording needed. To cut Shorts from a recording you made, start a <button type="button" className="vs-btn ghost sm" onClick={() => startNew()}>new video project</button>.</span></div>}
          {tab === 'repurpose' && <div className="vs-note" data-testid="vs-repurpose-note"><Rocket size={15} /> <span><b>Repurpose</b> turns one video idea into a campaign across channels. To write posts, an article and emails from a recording, open its project and use <b>Reuse</b>, or choose “Repurpose into posts, emails and a blog” when you start one.</span></div>}
          <Suspense fallback={fallback}>
          {tab === 'media' && !EDITING && <PicturesOnly />}
          {tab === 'media' && EDITING && <MediaLibrary record={params.get('record') === '1'} onRecord={o => setParams(o ? { tab: 'media', record: '1' } : { tab: 'media' }, { replace: true })} />}
          {tab === 'brand' && <BrandKit />}
          {tab === 'exports' && <ExportsList />}
          {tab === 'publish' && <ReadyToPublish />}
          </Suspense>
          {tab === 'templates' && <Templates onUse={t => startNew(t)} />}
        </>
      )}
      {showCaps && <CapabilityPanel caps={caps} usage={usage} onClose={() => setShowCaps(false)} />}
    </div>
    {embedded && (
      <div className="vs-embed" data-testid={`vs-embed-${tab}`}>
        <Suspense fallback={fallback}>{tab === 'quick-shorts' ? <QuickShorts /> : <Repurposing />}</Suspense>
      </div>
    )}
    </>
  );
}

export { STATUS_LABEL };
