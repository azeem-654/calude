/**
 * The Video Studio editor, laid out after Descript (the owner's reference):
 *
 *   top        home · undo/redo · Video Studio / <project> / <composition ▾>
 *              · history · keys · what works · render · Export
 *   left       the script: the composition's transcript — the main way to
 *              edit — with its speaker and a frame at each scene's start
 *   centre     the preview, with Layout and Background under it
 *   right      the open panel beside an icon rail: Project · AI Tools ·
 *              Properties · Elements · Captions · Media
 *   transport  back/on · timecode · Record · play · speed · Split · zoom ·
 *              selection tool
 *   bottom     the timeline: scenes, captions, phrases and gaps over the
 *              waveform, Shorts, music
 *   below      your videos (the outputs board), then publishing
 *
 * A composition is the long video or one Short made from it; the dropdown
 * switches between them on the same screen (the script, the preview and the
 * timeline all follow), and "New short composition" adds one.
 *
 * Every change is an operation on the document, saved as a new version
 * against the version it was made on; undo and redo walk the versions. The
 * screen polls while anything is processing and reports only what the
 * server's jobs say. At phone width the panels stack and the rail becomes a
 * bar along the bottom of the screen.
 */
import { OverallProgress } from './ProcessingProgress';
import ActivityPanel, { type ChangeItem, type OpItem } from './ActivityPanel';
import ExportDialog from './ExportDialog';
import ShortsWizard from './ShortsWizard';
import LogoPanel from './LogoPanel';
import { askConfirm } from '../shared/ConfirmDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Home, Undo2, Redo2, Loader, ShieldCheck, Trash2, RefreshCw, Upload, AlertCircle, Check, X, Search, Plus, History, Music2, ChevronDown, FolderOpen, Sparkles, SlidersHorizontal, Shapes, Captions as CaptionsIcon, Images, Clapperboard, Download, Keyboard, LayoutGrid, PaintBucket, Film, Activity, ArrowRight, Wand2, AudioLines, Palette, ZoomIn, Type, Stamp, Subtitles, Pin, PinOff } from 'lucide-react';
import { ProtronMark } from '../Protron/ProtronAvatar';
import {
  getVideoProject, videoStatus, editVideo, applyOps, gotoVersion, renameVideoProject, retryVideo, cancelVideo, deleteVideoProject, renderOutputs,
  loadTranscript, loadWave, loadTrack, loadScreen, lookOf, type ScreenMeta, uploadVideo, sentencesOf, clock, bytesLabel, keepRanges, clipKeeps, keptLength, STATUS_LABEL,
  type ProjectView, type Transcript, type VideoDoc, type Op, type Clip, type UploadProgress, type Capability, type TrackFile,
} from '../../services/videoStudio';
import { TranscriptPanel, CleanupPanel, ShortsPanel, CaptionsPanel } from './EditorPanels';
import { VideoPanel, AudioPanel, MusicPanel } from './InspectorPanels';
import OutputsBoard from './OutputsBoard';
import { AdjustPanel, AnimationPanel, TrackingPanel, TextPanel, VisualEffectsPanel } from './EffectsPanels';
import ReusePanel from './ReusePanel';
import AssistantPanel, { type ChatMsg } from './AssistantPanel';
import AiTools from './AiTools';
import PublishPanel from './PublishPanel';
import VersionsPanel from './VersionsPanel';
import Player from './Player';
import Timeline from './Timeline';
import PointerPanel from './PointerPanel';
import { CapabilityPanel } from './VideoStudio';

/** Every key the editor answers, in one sheet (press ? anywhere outside a text box). */
const SHORTCUTS: [string, [string, string][]][] = [
  ['Anywhere', [['Space / K', 'play or pause'], ['← → / J L', 'back or on five seconds'], ['Ctrl/⌘ + Z', 'undo'], ['Ctrl/⌘ + Y', 'redo (or Ctrl/⌘ + Shift + Z)'], ['?', 'this sheet']]],
  ['Script', [['← →', 'a word'], ['Ctrl/⌘ + ← →', 'to the start of a sentence'], ['↑ ↓', 'the same place in the sentence before or after'], ['Shift + arrows', 'select words'], ['Delete / Backspace', 'cut the selected words'], ['R', 'restore struck words'], ['Esc', 'clear the selection']]],
  ['Timeline', [['Click a block', 'select that phrase or gap (Shift extends)'], ['I / O', 'mark the start or end of a stretch'], ['X', 'cut the marked stretch'], ['P', 'protect it'], ['M', 'make a Short of it'], ['Ctrl/⌘ + scroll', 'zoom']]],
];

/** The rail's groups (Descript's): each opens its panel beside the rail. */
export type Group = 'activity' | 'project' | 'ai' | 'properties' | 'elements' | 'captions' | 'media';
type Sub = 'activity' | 'shorts' | 'reuse' | 'tools' | 'cleanup' | 'video' | 'adjust' | 'effects' | 'animation' | 'tracking' | 'pointer' | 'audio' | 'text' | 'logo' | 'music' | 'captions' | 'media';
export type PanelTab = Sub | 'transcript' | 'assistant' | 'versions' | 'exports';
const RAIL: { key: Group; label: string; icon: typeof Film; hint: string; split?: boolean }[] = [
  { key: 'activity', label: 'Progress', icon: Activity, hint: 'What is being worked on, step by step', split: true },
  { key: 'project', label: 'Project', icon: FolderOpen, hint: 'Compositions and reuse' },
  { key: 'ai', label: 'AI Tools', icon: Sparkles, hint: 'Clean up, sound, look and zoom — and the assistant' },
  { key: 'properties', label: 'Properties', icon: SlidersHorizontal, hint: 'Video, look, effects, pointer, audio' },
  { key: 'elements', label: 'Elements', icon: Shapes, hint: 'Text, logo, music' },
  { key: 'captions', label: 'Captions', icon: CaptionsIcon, hint: 'Words on screen as you speak' },
  { key: 'media', label: 'Media', icon: Images, hint: 'The long video, every Short, music' },
];
const SUBS: Record<Group, { key: Sub; label: string }[]> = {
  activity: [{ key: 'activity', label: 'Progress' }],
  project: [{ key: 'shorts', label: 'Compositions' }, { key: 'reuse', label: 'Reuse' }],
  ai: [{ key: 'tools', label: 'AI Tools' }, { key: 'cleanup', label: 'Cleanup' }],
  properties: [{ key: 'video', label: 'Video' }, { key: 'adjust', label: 'Adjust' }, { key: 'effects', label: 'Effects' }, { key: 'animation', label: 'Animation' }, { key: 'tracking', label: 'Tracking' }, { key: 'pointer', label: 'Pointer' }, { key: 'audio', label: 'Audio' }],
  elements: [{ key: 'text', label: 'Text' }, { key: 'logo', label: 'Logo' }, { key: 'music', label: 'Music' }],
  captions: [{ key: 'captions', label: 'Captions' }],
  media: [{ key: 'media', label: 'Media' }],
};
const groupOf = (t: string): Group | null => (Object.keys(SUBS) as Group[]).find(g => SUBS[g].some(x => x.key === t)) ?? null;

export interface EditorCtx {
  view: ProjectView;
  doc: VideoDoc;
  version: number;
  transcript: Transcript | null;
  duration: number;
  apply: (ops: Op[], note: string) => Promise<boolean>;
  seek: (t: number) => void;
  time: number;
  selection: { i0: number; i1: number } | null;
  setSelection: (s: { i0: number; i1: number } | null) => void;
  activeClip: string | null;
  setActiveClip: (id: string | null) => void;
  refresh: () => Promise<void>;
  setTab: (t: PanelTab) => void;
  say: (m: ChatMsg) => void;
  /** Faces and the speaker through the recording (the engine's track), once loaded. */
  track: TrackFile | null;
  /** A Screen Recorder recording's notes — where the screen and camera were, where the pointer went and clicked — once loaded. */
  screen: ScreenMeta | null;
  /** A version the server just saved (an assistant command), taken at once —
   *  waiting for the next refresh left a window where Undo went back two. */
  adopt: (doc: VideoDoc, version: number) => void;
  /** What this install can do (capabilities) — the AI Tools grey out what is not set up. */
  caps: Capability[] | null;
  /** An operation pressed here (an AI tool, a cleanup) shown under Progress while it runs: call the result when it ends. */
  task: (label: string) => (state: 'done' | 'failed', detail?: string) => void;
}

/* ── Stages ───────────────────────────────────────────────────────────────── */

export function StagesCard({ view, onRetry, onCancel }: { view: ProjectView; onRetry: () => void; onCancel: () => void }) {
  const st = view.project.status;
  return (
    <div className="vs-card" data-testid="vs-stages">
      <div className="vs-row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{st === 'ready' ? 'Done' : st === 'failed' ? 'Stopped' : 'Working on it'}</h2>
        <span className="vs-spacer" />
        {st === 'failed' && <button type="button" className="vs-btn sm" onClick={onRetry}><RefreshCw size={13} /> Try again</button>}
        {st === 'processing' && <button type="button" className="vs-btn ghost sm" onClick={onCancel}>Cancel</button>}
      </div>
      {st === 'processing' && <OverallProgress view={view} />}
      <div className="vs-stages">
        {view.stages.map(s => (
          <div key={s.key} className={`vs-st ${s.state}`} data-stage={s.key} data-state={s.state}>
            <span className="dot">{s.state === 'done' ? <Check size={12} /> : s.state === 'failed' ? <X size={12} /> : null}</span>
            <span>{s.label}</span>
            <span style={{ fontSize: 12, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{s.state === 'active' ? (s.pct !== null ? `${s.pct}%` : '…') : s.state === 'skipped' ? 'not needed' : ''}</span>
            {s.state === 'active' && <div className={`vs-bar ${s.pct === null ? 'indet' : ''}`} style={{ gridColumn: '2 / 4' }}><i style={{ width: `${s.pct ?? 35}%` }} /></div>}
            {s.note && (s.state === 'active' || s.state === 'failed' || s.state === 'waiting') && <small>{s.note}</small>}
          </div>
        ))}
      </div>
      {view.project.stageNote && <div className="vs-note" style={{ marginTop: 10 }}><AlertCircle size={15} /> {view.project.stageNote}</div>}
      {st === 'failed' && view.project.error && <div className="vs-note bad" style={{ marginTop: 10 }} role="alert"><AlertCircle size={15} /> {view.project.error}</div>}
    </div>
  );
}

/* ── Finishing an upload that stopped ─────────────────────────────────────── */

function ResumeUpload({ view, onDone, instead }: { view: ProjectView; onDone: () => void; instead?: boolean }) {
  const [p, setP] = useState<UploadProgress | null>(null);
  const [err, setErr] = useState('');
  const go = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    const r = await uploadVideo(view.project.id, f, setP);
    if (r.ok) onDone(); else setErr(r.error);
  };
  const pct = p ? Math.round((p.sent / Math.max(1, p.total)) * 100) : 0;
  return (
    <div className="vs-card vs-col" data-testid="vs-resume">
      <h2><Upload size={16} /> {view.upload ? 'Finish the upload' : instead ? 'Upload the file instead' : 'Add the video'}</h2>
      <p className="vs-sub">{view.upload ? `“${view.upload.name}” stopped at ${view.upload.done.length} of ${Math.ceil(view.upload.bytes / view.upload.partSize)} parts. Choose the same file and it carries on from there.` : instead ? 'The MP4 YouTube Studio gives you, or the original recording.' : 'This project has no video yet.'}</p>
      <label className="vs-btn primary" style={{ justifySelf: 'start' }}>
        <Upload size={14} /> Choose the file
        <input type="file" hidden accept="video/*,.mkv" onChange={e => void go(e.target.files?.[0])} data-testid="vs-resume-file" />
      </label>
      {p && <><div className="vs-bar"><i style={{ width: `${pct}%` }} /></div><span className="vs-sub" style={{ margin: 0 }}>{bytesLabel(p.sent)} of {bytesLabel(p.total)}{p.resumed ? ' — resumed' : ''}</span></>}
      {err && <div className="vs-note bad">{err}</div>}
    </div>
  );
}

/* ── A YouTube start that YouTube refused ─────────────────────────────────── */

/**
 * The fetch stopped (YouTube refused the server, the video is private, too
 * long for the month…). The sentence is the server's; the way forward is the
 * one that always works — the file from YouTube Studio, uploaded into this
 * same project, which keeps the request and the choices already made.
 */
function YoutubeStopped({ view, onRetry, onDone }: { view: ProjectView; onRetry: () => void; onDone: () => void }) {
  const yt = view.source.youtube!;
  return (
    <div className="vs-col" style={{ gap: 12 }} data-testid="vs-youtube-stopped">
      <div className="vs-card vs-col" style={{ gap: 10 }}>
        <div className="vs-yt-card" style={{ border: 0, padding: 0, background: 'none' }}>
          <img src={yt.thumb} alt="" width={160} height={90} loading="lazy" referrerPolicy="no-referrer" />
          <div className="vs-col" style={{ gap: 3, minWidth: 0 }}>
            <b>{yt.title || `YouTube video ${yt.id}`}</b>
            <a className="vs-kbd" href={yt.url} target="_blank" rel="noreferrer noopener">{yt.url}</a>
          </div>
        </div>
        <div className="vs-note bad" role="alert" data-testid="vs-youtube-error"><AlertCircle size={15} /> <span>{view.project.error || 'The video could not be fetched from YouTube.'}</span></div>
        <p className="vs-sub" style={{ margin: 0 }}><b>The way that always works:</b> {view.project.wayForward || 'download it from YouTube Studio and upload the file instead.'} Your choices for this project are kept.</p>
        <div className="vs-row"><button type="button" className="vs-btn ghost sm" onClick={onRetry}><RefreshCw size={13} /> Try YouTube again</button></div>
      </div>
      <ResumeUpload view={view} onDone={onDone} instead />
    </div>
  );
}

/* ── Media: the long video and every Short ────────────────────────────────── */

function MediaPanel({ ctx }: { ctx: EditorCtx }) {
  const { view, doc, duration } = ctx;
  const [q, setQ] = useState('');
  const strip = view.source.filmstrip;
  const frameAt = (t: number): React.CSSProperties => {
    if (!strip) return view.source.posterUrl ? { backgroundImage: `url("${view.source.posterUrl}")` } : {};
    const k = Math.min(strip.tiles - 1, Math.max(0, Math.floor(t / strip.every)));
    return { backgroundImage: `url("${strip.url}")`, backgroundSize: `${strip.tiles * 100}% 100%`, backgroundPosition: `${strip.tiles > 1 ? (k / (strip.tiles - 1)) * 100 : 0}% 0` };
  };
  const longOut = view.outputs.find(o => o.kind === 'long');
  const match = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());
  const badge = (id?: string) => {
    const o = view.outputs.find(x => x.id === id);
    if (!o) return null;
    const job = view.jobs.find(j => j.target === o.id && j.kind === 'render' && (j.state === 'queued' || j.state === 'running'));
    return <span className={`vs-badge ${o.status}`}>{job ? (job.progress !== null ? `${Math.round(job.progress)}%` : 'Rendering') : o.stale ? 'Edited' : STATUS_LABEL[o.status]}</span>;
  };
  return (
    <div className="vs-col" style={{ gap: 8 }} data-testid="vs-media">
      <div style={{ position: 'relative' }}>
        <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: '#8a8d99' }} />
        <input className="vs-input" style={{ paddingLeft: 30 }} placeholder="Search media" value={q} onChange={e => setQ(e.target.value)} aria-label="Search media" />
      </div>
      <div className="vs-media">
        {match(`long video ${view.source.name}`) && (
          <button type="button" className="vs-media-item" aria-pressed={!ctx.activeClip} onClick={() => ctx.setActiveClip(null)} data-media="long">
            <div className="th" style={{ ...frameAt(Math.min(duration * 0.1, 30)), backgroundSize: strip ? `${strip.tiles * 100}% 100%` : 'cover' }}><span>{clock(keptLength(keepRanges(duration, doc)))}</span></div>
            <div style={{ minWidth: 0 }}><b>Long video</b><small>{view.source.name || 'The recording'}</small><div style={{ marginTop: 3 }}>{badge(longOut?.id)}</div></div>
          </button>
        )}
        {doc.clips.map((c, n) => {
          const o = view.outputs.find(x => x.kind === 'short' && x.clipId === c.id);
          const th = o?.thumbs[o.chosenThumb] ?? o?.thumbs[0];
          if (!match(`short ${n + 1} ${c.title} ${c.topic}`)) return null;
          return (
            <button key={c.id} type="button" className="vs-media-item" aria-pressed={ctx.activeClip === c.id} onClick={() => { ctx.setActiveClip(c.id); ctx.seek(c.s); }} data-media={c.id}>
              <div className="th" style={th ? { backgroundImage: `url("${th.url}")` } : frameAt(c.s + 1)}><span>{clock(keptLength(clipKeeps(duration, doc, c)))}</span></div>
              <div style={{ minWidth: 0 }}><b title={c.title}>Short {n + 1} · {c.title}</b><small>{c.aspect} · from {clock(c.s)}</small><div style={{ marginTop: 3 }}>{badge(o?.id)}</div></div>
            </button>
          );
        })}
        {doc.music && match(`music ${doc.music.title}`) && (
          <button type="button" className="vs-media-item" onClick={() => ctx.setTab('music')} data-media="music">
            <div className="th" style={{ display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, rgba(45,212,191,.35), rgba(34,211,238,.2))' }}><Music2 size={20} /></div>
            <div style={{ minWidth: 0 }}><b>{doc.music.title}</b><small>{doc.music.license}</small></div>
          </button>
        )}
      </div>
      {!doc.clips.length && <p className="vs-kbd" style={{ margin: 0 }}>{ctx.transcript ? 'No Shorts yet — mark a stretch on the timeline, or ask the assistant.' : 'Shorts appear here once they are chosen.'}</p>}
      <Link to="/video-studio?new=1" className="vs-btn sm" style={{ justifySelf: 'start' }}><Plus size={13} /> New video project</Link>
    </div>
  );
}

/* ── The composition dropdown ─────────────────────────────────────────────── */

/**
 * "Video Studio / <project> / <composition> ▾": the long video and each Short
 * made from it are compositions of the same recording, switched here on the
 * same screen. A new short composition is the stretch selected in the script
 * or on the timeline, or — with nothing selected — the sentences from the
 * playhead for about half a minute (a clip like any other: trim it on the
 * timeline).
 */
function CompositionMenu({ ctx }: { ctx: EditorCtx }) {
  const { doc, duration } = ctx;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', off); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', esc); };
  }, [open]);
  const clip = ctx.activeClip ? doc.clips.find(c => c.id === ctx.activeClip) : null;
  const n = clip ? doc.clips.indexOf(clip) + 1 : 0;
  const label = clip ? `Short ${n} · ${clip.title}` : 'Long video';
  const words = ctx.transcript?.words ?? [];
  const newShort = async () => {
    setOpen(false);
    let s: number, e: number;
    if (ctx.selection && words.length) {
      s = words[Math.min(ctx.selection.i0, ctx.selection.i1)].s; e = words[Math.max(ctx.selection.i0, ctx.selection.i1)].e;
    } else {
      const sents = sentencesOf(words);
      const from = sents.find(x => x.e > ctx.time) ?? sents[0];
      if (from) {
        s = from.s; e = from.e;
        for (const x of sents) if (x.s >= from.s && x.e - s <= 45) e = x.e;
      } else { s = Math.max(0, ctx.time); e = Math.min(duration, s + 30); }
    }
    if (e - s < 5) e = Math.min(duration, s + 15);
    const before = new Set(doc.clips.map(c => c.id));
    const ok = await ctx.apply([{ op: 'clip.add', s, e, title: `Short from ${clock(s)}`, reason: 'A new short composition' }], 'New short composition');
    if (ok) window.dispatchEvent(new CustomEvent('vs-new-clip', { detail: [...before] }));
  };
  return (
    <div className="vse-comp" ref={box}>
      <button type="button" className="vse-comp-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} data-testid="vs-composition" title={label}>
        <span>{label}</span><ChevronDown size={14} />
      </button>
      {open && (
        <div className="vse-comp-menu" role="menu" data-testid="vs-composition-menu">
          <button type="button" role="menuitemradio" aria-checked={!clip} data-comp="long" onClick={() => { ctx.setActiveClip(null); setOpen(false); }}>
            <Clapperboard size={14} /><span><b>Long video</b><small>{clock(keptLength(keepRanges(duration, doc)))} after cuts</small></span>{!clip && <Check size={14} />}
          </button>
          {doc.clips.map((c, i) => (
            <button key={c.id} type="button" role="menuitemradio" aria-checked={clip?.id === c.id} data-comp={c.id} onClick={() => { ctx.setActiveClip(c.id); ctx.seek(c.s); setOpen(false); }}>
              <Film size={14} /><span><b>Short {i + 1} · {c.title}</b><small>{c.aspect} · {clock(keptLength(clipKeeps(duration, doc, c)))}</small></span>{clip?.id === c.id && <Check size={14} />}
            </button>
          ))}
          <hr />
          <button type="button" role="menuitem" onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent('vs-shorts-wizard')); }} data-act="new-short" disabled={!duration}>
            <Wand2 size={14} /><span><b>New short composition</b><small>Let AI find the Shorts, or pick a topic or a time range</small></span>
          </button>
          <button type="button" role="menuitem" onClick={() => void newShort()} data-act="quick-short" disabled={!duration}>
            <Plus size={14} /><span><b>Quick Short</b><small>{ctx.selection ? 'From your selection, framed automatically' : 'From the playhead, about half a minute, framed automatically'}</small></span>
          </button>
        </div>
      )}
    </div>
  );
}

/* ── The guided path ──────────────────────────────────────────────────────── */

/**
 * Editing as a path of steps, each opening its own panel with one line on
 * what it does — for someone who does not know where to start. A tick means
 * that step has something set (read from the document), not that it was
 * "finished": every step can be skipped and come back to.
 */
const GUIDE: { key: Sub | 'exports'; label: string; icon: typeof Film; what: string; set: (d: VideoDoc, v: ProjectView) => boolean; screenOnly?: boolean }[] = [
  { key: 'cleanup', label: 'Clean up', icon: Wand2, what: 'Remove filler words, long pauses and retakes — or strike words in the script on the left.', set: d => d.cuts.some(c => c.state === 'approved') },
  { key: 'audio', label: 'Sound', icon: AudioLines, what: 'Studio Sound, background noise, hum, clicks and even loudness — heard in the player as you change them; Apply puts them into the video.', set: d => !!d.audio.studio || d.audio.denoise !== 'off' || (!!d.audio.hum && d.audio.hum !== 'off') || !!d.audio.declick || !!d.audio.gate },
  { key: 'adjust', label: 'Look', icon: Palette, what: 'Colour, brightness and a filter for the picture.', set: d => !!d.look && JSON.stringify(d.look.long) !== JSON.stringify(lookOf({}, 'long')) },
  { key: 'pointer', label: 'Zoom', icon: ZoomIn, what: 'Zoom in where you click and talk about the screen (Screen Recorder recordings).', set: d => !!d.pointer?.focus.length, screenOnly: true },
  { key: 'text', label: 'Text', icon: Type, what: 'A title and description, a lower third, a scrolling ticker or a name under your camera — placed and sized as you like.', set: d => !!d.overlays?.length },
  { key: 'logo', label: 'Logo', icon: Stamp, what: 'Your logo in a corner or anywhere, any size, rounded, with its background taken out.', set: d => !!d.logo?.on },
  { key: 'captions', label: 'Captions', icon: Subtitles, what: 'Words on screen as you speak, in your style.', set: d => d.captions.on },
  { key: 'exports', label: 'Export', icon: Download, what: 'Make the video and download it.', set: (_d, v) => v.outputs.some(o => o.rendered && !o.stale) },
];

/**
 * The steps as a menu fixed to the top of the panel: every step one press
 * away while the settings under it scroll (it used to be a row of small
 * pills that scrolled away with them). It folds to one line and stays the
 * way the customer left it.
 */
function GuidePath({ ctx, sub, go }: { ctx: EditorCtx; sub: Sub; go: (t: PanelTab) => void }) {
  const steps = GUIDE.filter(g => !g.screenOnly || ctx.screen);
  const at = steps.findIndex(g => g.key === sub);
  const here = at >= 0 ? steps[at] : null;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('crm_vs_guide') !== 'closed'; } catch { return true; } });
  const flip = () => setOpen(o => { try { localStorage.setItem('crm_vs_guide', o ? 'closed' : 'open'); } catch { /* private window */ } return !o; });
  const done = steps.filter(g => g.set(ctx.doc, ctx.view)).length;
  return (
    <div className={`vs-guide ${open ? 'open' : ''}`} data-testid="vs-guide">
      <div className="vs-guide-bar">
        <span className="vs-guide-title">{here ? <><b>Step {at + 1} of {steps.length}</b> · {here.label}</> : <><b>Edit step by step</b> · {done} of {steps.length} set</>}</span>
        <span className="vs-spacer" />
        <button type="button" className="vs-guide-pin" onClick={flip} aria-expanded={open} aria-label={open ? 'Fold the steps menu' : 'Show the steps menu'} title={open ? 'Fold the menu' : 'Show the menu'} data-act="guide-pin">
          {open ? <PinOff size={13} /> : <Pin size={13} />}<ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
        </button>
      </div>
      {open && (
        <ol className="vs-guide-menu" role="menu">
          {steps.map((g, i) => {
            const set = g.set(ctx.doc, ctx.view);
            return (
              <li key={g.key}>
                <button type="button" role="menuitem" aria-current={g.key === sub ? 'step' : undefined} className={set ? 'set' : ''} onClick={() => go(g.key as PanelTab)} data-guide={g.key} title={g.what}>
                  <i><g.icon size={15} /></i>
                  <span>{g.label}</span>
                  <em>{set ? <Check size={10} /> : i + 1}</em>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/**
 * What the step in hand does, and "Next", at the END of its settings. Above
 * them (inside the menu) this box pushed the settings out of a laptop-height
 * panel — the owner saw only "Next: Look" and a sliver of the Sound controls.
 */
function GuideNext({ ctx, sub, go }: { ctx: EditorCtx; sub: Sub; go: (t: PanelTab) => void }) {
  const steps = GUIDE.filter(g => !g.screenOnly || ctx.screen);
  const at = steps.findIndex(g => g.key === sub);
  if (at < 0) return null;
  const here = steps[at], next = steps[at + 1];
  return (
    <div className="vs-guide-here vs-guide-foot" data-testid="vs-guide-next">
      <span><b>Step {at + 1} of {steps.length} · {here.label}.</b> {here.what}</span>
      {next && <button type="button" className="vs-btn ghost sm" onClick={() => go(next.key as PanelTab)} data-act="guide-next">Next: {next.label} <ArrowRight size={13} /></button>}
    </div>
  );
}

/** One line at the top of every panel while something is being worked on — the operation pressed, or the stage the server is on — opening Progress. */
function NowStrip({ ops, view, onOpen }: { ops: OpItem[]; view: ProjectView; onOpen: () => void }) {
  const op = [...ops].reverse().find(o => o.state === 'running');
  const stage = view.stages.find(x => x.state === 'active');
  const render = view.jobs.find(j => j.kind === 'render' && j.state === 'running');
  if (!op && !stage && !render) return null;
  const label = op ? op.label : render ? `Rendering${typeof render.progress === 'number' ? ` · ${Math.round(render.progress)}%` : ''}` : `${stage!.label}${stage!.pct !== null ? ` · ${stage!.pct}%` : ''}`;
  return (
    <button type="button" className="vs-now" onClick={onOpen} data-testid="vs-now" title="See every step under Progress">
      <Loader size={13} className="spin" /><span>{label}…</span><b>Progress</b><ArrowRight size={12} />
      <i className="vs-now-bar" />
    </button>
  );
}

/* ── The panel beside the rail ────────────────────────────────────────────── */

function SidePanel({ ctx, group, sub, setSub, onClose, messages, commandRef, activity, ops }: {
  ctx: EditorCtx; group: Group; sub: Sub; setSub: (s: Sub) => void; onClose: () => void; messages: ChatMsg[]; commandRef: React.RefObject<HTMLInputElement | null>; activity: React.ReactNode; ops: OpItem[];
}) {
  const subs = SUBS[group];
  const guided = group !== 'activity' && group !== 'media' && group !== 'project';
  const sentences = useMemo(() => ctx.transcript ? sentencesOf(ctx.transcript.words) : [], [ctx.transcript]);
  return (
    <section className="vse-panel" aria-label={RAIL.find(r => r.key === group)?.label} data-group={group}>
      <div className="vse-panel-head">
        <b>{RAIL.find(r => r.key === group)?.label}</b>
        <span className="vs-spacer" />
        <button type="button" className="vs-btn ghost sm" onClick={onClose} aria-label="Close the panel"><X size={15} /></button>
      </div>
      {subs.length > 1 && (
        <div className="vs-ptabs" role="tablist">
          {subs.map(x => <button key={x.key} type="button" role="tab" className="vs-ptab" aria-selected={sub === x.key} onClick={() => setSub(x.key)} data-panel={x.key}>{x.label}</button>)}
        </div>
      )}
      {group !== 'activity' && <NowStrip ops={ops} view={ctx.view} onOpen={() => setSub('activity')} />}
      <div className="vse-scroll">
        {/* The steps menu scrolls with the settings (fixed above them, on a laptop it left the settings a sliver). */}
        {guided && <GuidePath ctx={ctx} sub={sub} go={t => setSub(t as Sub)} />}
        {sub === 'activity' && activity}
        {sub === 'shorts' && <ShortsPanel ctx={ctx} sentences={sentences} />}
        {sub === 'reuse' && <ReusePanel ctx={ctx} />}
        {/* Kept mounted while another panel is open: an AI tool still working
            (highlights, a translation) finishes and keeps its result while the
            customer watches it under Progress. */}
        <div className="vs-col" hidden={sub !== 'tools'}>
          <AiTools ctx={ctx} onCleanup={() => setSub('cleanup')} onStart={() => setSub('activity')} />
          <AssistantPanel ctx={ctx} messages={messages} inputRef={commandRef} />
        </div>
        {sub === 'cleanup' && <CleanupPanel ctx={ctx} />}
        {sub === 'video' && <VideoPanel ctx={ctx} />}
        {sub === 'adjust' && <AdjustPanel ctx={ctx} />}
        {sub === 'effects' && <VisualEffectsPanel ctx={ctx} />}
        {sub === 'animation' && <AnimationPanel ctx={ctx} />}
        {sub === 'tracking' && <TrackingPanel ctx={ctx} />}
        {sub === 'pointer' && <PointerPanel ctx={ctx} />}
        {sub === 'audio' && <AudioPanel ctx={ctx} />}
        {sub === 'text' && <TextPanel ctx={ctx} />}
        {sub === 'logo' && <LogoPanel ctx={ctx} />}
        {sub === 'music' && <MusicPanel ctx={ctx} />}
        {sub === 'captions' && <CaptionsPanel ctx={ctx} />}
        {sub === 'media' && <MediaPanel ctx={ctx} />}
        {guided && <GuideNext ctx={ctx} sub={sub} go={t => setSub(t as Sub)} />}
      </div>
    </section>
  );
}

/* ── The editor ───────────────────────────────────────────────────────────── */

export default function VideoEditor({ id }: { id: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<ProjectView | null>(null);
  const [doc, setDoc] = useState<VideoDoc | null>(null);
  const [version, setVersion] = useState(0);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [wave, setWave] = useState<Uint8Array | null>(null);
  const [track, setTrack] = useState<TrackFile | null>(null);
  /* The analysis file is fetched once per analysis: a new one ("Analyse again") has a new `at`, and is fetched again. */
  const trackUrlSeen = useRef('');
  const [screen, setScreen] = useState<ScreenMeta | null>(null);
  const screenUrlSeen = useRef(false);
  const [error, setError] = useState('');
  const asked = params.get('tab') ?? '';
  /* `?view=play`: the player and its controls alone, for a live view on the sun
     dashboard that shows the video beside its editor. Everything else is hidden
     by CSS, not unmounted, so the player keeps the same state it has here. */
  const playOnly = params.get('view') === 'play';
  const narrow = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;
  const [group, setGroup] = useState<Group | null>(() => groupOf(asked) ?? (narrow() ? null : 'ai'));
  const [sub, setSub] = useState<Sub>(() => (groupOf(asked) ? asked as Sub : 'tools'));
  const [time, setTime] = useState(0);
  /* Where the player is, always current; `time` (state) changes only while it is paused or seeked.
     Told four times a second while playing, the whole editor — script, timeline, panels, the board
     and its videos — re-rendered under the playing video: a cause of the stutter the owner saw. The
     word being said follows the player's own frame event (TranscriptEditor). */
  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const [big, setBig] = useState(false);
  const [doneNote, setDoneNote] = useState('');
  const sigRef = useRef('');
  useEffect(() => {
    const onPlay = (e: Event) => { playingRef.current = !!(e as CustomEvent<boolean>).detail; if (!playingRef.current) setTime(timeRef.current); };
    const onBig = (e: Event) => setBig(!!(e as CustomEvent<boolean>).detail);
    window.addEventListener('vs-play-state', onPlay);
    window.addEventListener('vs-big', onBig);
    return () => { window.removeEventListener('vs-play-state', onPlay); window.removeEventListener('vs-big', onBig); };
  }, []);
  const [selection, setSelection] = useState<{ i0: number; i1: number } | null>(null);
  const [activeClip, setActiveClip] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [busy, setBusy] = useState(false);
  const [caps, setCaps] = useState<Capability[] | null>(null);
  const [showCaps, setShowCaps] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [showHistory, setShowHistory] = useState(asked === 'versions');
  const [showExport, setShowExport] = useState(false);
  /* "New short composition" opens the Shorts wizard (ShortsWizard.tsx); anything may ask for it with `vs-shorts-wizard`. */
  const [showWizard, setShowWizard] = useState(false);
  useEffect(() => {
    const on = () => setShowWizard(true);
    window.addEventListener('vs-shorts-wizard', on);
    return () => window.removeEventListener('vs-shorts-wizard', on);
  }, []);
  const [name, setName] = useState('');
  const [transportEl, setTransportEl] = useState<HTMLDivElement | null>(null);
  const transcriptUrlSeen = useRef('');
  const prev = useRef<ProjectView | null>(null);
  const versionRef = useRef(0);
  const commandRef = useRef<HTMLInputElement>(null);
  versionRef.current = version;

  const say = useCallback((m: ChatMsg) => setMessages(ms => [...ms, m].slice(-80)), []);
  const openGroup = useCallback((g: Group, s?: Sub) => { setGroup(g); setSub(s ?? SUBS[g][0].key); }, []);
  const setTab = useCallback((t: PanelTab) => {
    const g = groupOf(t);
    if (g) { openGroup(g, t as Sub); setParams(t === 'tools' ? {} : { tab: t }, { replace: true }); return; }
    if (t === 'versions') setShowHistory(true);
    else if (t === 'exports') setShowExport(true);
    else if (t === 'assistant') { openGroup('ai', 'tools'); setTimeout(() => commandRef.current?.focus(), 50); }
    else if (t === 'transcript') document.querySelector<HTMLElement>('[data-testid="vs-tr-text"]')?.focus();
  }, [setParams, openGroup]);

  /* What the jobs did since the last look, said in the assistant — only real events. */
  const narrate = useCallback((before: ProjectView | null, now: ProjectView, d: VideoDoc | null) => {
    if (!before) return;
    const was = (k: string) => before.stages.find(s => s.key === k)?.state;
    const is = (k: string) => now.stages.find(s => s.key === k)?.state;
    if (was('prepare') !== 'done' && is('prepare') === 'done') say({ who: 'sys', text: 'Your video is prepared — transcribing it now.' });
    if (was('transcribe') !== 'done' && is('transcribe') === 'done') say({ who: 'sys', text: 'Your transcript is ready.' });
    if (was('analyze') !== 'done' && is('analyze') === 'done' && d) {
      say({ who: 'sys', text: `I found ${d.clips.length} possible clip${d.clips.length === 1 ? '' : 's'} and ${d.cuts.filter(c => c.state === 'proposed').length} cleanup suggestions to review.` });
      if (d.clips.length) say({ who: 'sys', text: `I'm creating ${d.clips.length} Short${d.clips.length === 1 ? '' : 's'}.` });
    }
    now.outputs.forEach(o => {
      const b = before.outputs.find(x => x.id === o.id);
      if (b && b.status === 'processing' && o.status === 'needs_review') {
        const n = now.outputs.filter(x => x.kind === 'short').findIndex(x => x.id === o.id) + 1;
        say({ who: 'sys', text: o.kind === 'long' ? 'The cleaned long video is ready to review.' : `Short ${n} is ready.` });
      }
      if (b && b.thumbs.length === 0 && o.thumbs.length > 0) say({ who: 'sys', text: `Thumbnails for “${o.title.slice(0, 40)}” are ready — ${o.thumbs.filter(t => t.verified).length} checked PNGs.` });
    });
    if (!before.extras?.repurposed && now.extras?.repurposed) say({ who: 'sys', text: `Drafts written from this recording: ${now.extras.repurposed.links.map(l => l.label).join(', ')}.` });
    if (!before.extras?.quiz && now.extras?.quiz) say({ who: 'sys', text: `A ${now.extras.quiz.questions.length}-question quiz is ready (Project → Reuse).` });
    if (before.project.status !== 'failed' && now.project.status === 'failed') say({ who: 'sys', text: `Processing stopped: ${now.project.error}` });
  }, [say]);

  /* Every edit made here (an operation, undo/redo, an assistant command)
     moves this on. A poll asked before it answers with the document as it was
     then; taking that doc would put back what was just changed — Undo then
     went back two versions. So a poll's doc is taken only if nothing changed
     here while it was on its way. */
  const epoch = useRef(0);
  const absorb = useCallback(async (v: ProjectView, asked = epoch.current) => {
    /* A poll that brings back exactly what is on screen changes nothing — and re-renders nothing. */
    const sig = JSON.stringify(v);
    if (sig === sigRef.current) return;
    sigRef.current = sig;
    let d = doc;
    if (v.doc && asked === epoch.current) { d = v.doc; setDoc(v.doc); setVersion(v.docVersion); }
    narrate(prev.current, v, d);
    prev.current = v;
    setView(v);
    if (v.capabilities) setCaps(v.capabilities);
    if (v.transcriptUrl && v.transcriptUrl !== transcriptUrlSeen.current && (!transcriptUrlSeen.current || !transcript)) {
      transcriptUrlSeen.current = v.transcriptUrl;
      const t = await loadTranscript(v.transcriptUrl);
      if (t) setTranscript(t);
    }
    if (v.source.waveUrl && !wave) void loadWave(v.source.waveUrl).then(w => { if (w) setWave(w); });
    if (v.source.screenUrl && !screenUrlSeen.current) { screenUrlSeen.current = true; void loadScreen(v.source.screenUrl).then(m => { if (m) setScreen(m); else screenUrlSeen.current = false; }); }
    const trackStamp = v.source.trackUrl ? (v.source.track?.at ?? 'x') : '';
    if (trackStamp && trackUrlSeen.current !== trackStamp) { trackUrlSeen.current = trackStamp; void loadTrack(v.source.trackUrl!).then(t => { if (t) setTrack(t); else trackUrlSeen.current = ''; }); }
  }, [doc, narrate, transcript, wave]);

  const load = useCallback(async () => {
    /* A dropped connection or a server restarting is not "could not open": asked again a few times first. A refusal with a code (not found, no access) is final. */
    let r = await getVideoProject(id);
    for (let i = 0; i < 4 && !r.success && !r.code; i++) { await new Promise(res => setTimeout(res, 1500 * (i + 1))); r = await getVideoProject(id); }
    if (!r.success) { setError(r.error ?? 'Could not open the project.'); return; }
    setName(r.project.name);
    await absorb(r);
  }, [id, absorb]);

  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Poll while anything is moving; slow down when nothing is. */
  const moving = !!view && (view.project.status === 'processing' || view.project.status === 'uploading' || view.jobs.some(j => j.state === 'queued' || j.state === 'running'));
  /* A loop of its own: it used to be re-armed by `view` changing, and a poll that changes nothing
     no longer sets `view` (absorb drops it), which would have ended the polling. */
  const movingRef = useRef(false);
  movingRef.current = moving;
  const absorbRef = useRef(absorb);
  absorbRef.current = absorb;
  const opened = !!view;
  useEffect(() => {
    if (!opened) return;
    let stop = false, t = 0;
    const loop = async () => {
      const asked = epoch.current;
      const r = await videoStatus(id, versionRef.current).catch(() => null);
      if (r?.success && !stop) await absorbRef.current(r, asked);
      if (!stop) t = window.setTimeout(() => void loop(), movingRef.current ? 2500 : 15_000);
    };
    t = window.setTimeout(() => void loop(), movingRef.current ? 2500 : 15_000);
    return () => { stop = true; clearTimeout(t); };
    /* Restarted when something starts or stops moving, so a render just pressed is asked about in 2.5 s, not 15. */
  }, [opened, id, moving]);

  /* When something starts moving (a render pressed, the first processing), the progress opens on the
     right — wide screens only, where it does not cover the video. */
  const wasMoving = useRef<boolean | null>(null);
  useEffect(() => {
    /* Not over a panel the customer is using (they were typing to the assistant
       when a render started and lost it): every panel shows what is being
       worked on in its top strip (NowStrip); Progress opens here only when
       no panel is open. */
    if (wasMoving.current === false && moving && !narrow() && !group) { setGroup('activity'); setSub('activity'); }
    if (wasMoving.current === null && moving && !narrow() && !groupOf(asked)) { setGroup('activity'); setSub('activity'); }
    if (view) wasMoving.current = moving;
  }, [moving, view]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(async () => { const asked = epoch.current; const r = await videoStatus(id, -1); if (r.success) await absorb(r, asked); }, [id, absorb]);

  /*
   * ── An edit shows at once; the save follows ──
   *
   * Approving a suggestion used to wait for the server (and the re-processing
   * it starts) before the transcript, the timeline or the preview changed —
   * five to seven seconds. Now the same operations are applied here first
   * with the same pure function the server uses (`applyOps`), so the screen
   * and the playback change on the press; the saves go one after another in
   * the background, each on the version the one before it made. When a save
   * fails, the screen goes back to what the server has (plus any edits still
   * on their way) and says why.
   */
  const docRef = useRef<VideoDoc | null>(null);
  docRef.current = doc;
  const confirmed = useRef<VideoDoc | null>(null);
  const queue = useRef<{ ops: Op[]; note: string }[]>([]);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const durationRef = useRef(0);
  /* How many saves and version moves are still on their way — the spinner, and the "Your changes" list in the activity panel. */
  const inflight = useRef(0);
  const [changes, setChanges] = useState<ChangeItem[]>([]);
  /* Operations pressed here (AI Tools, a cleanup run): each is listed under
     Progress from the press to its end, so the customer sees the very thing
     they asked for being worked on — not only the server's stages. */
  const [ops, setOps] = useState<OpItem[]>([]);
  const task = useCallback((label: string) => {
    const it: OpItem = { id: Math.random().toString(36).slice(2), label, state: 'running', at: Date.now() };
    setOps(os => [...os, it].slice(-8));
    return (state: 'done' | 'failed', detail?: string) => setOps(os => os.map(o => (o.id === it.id ? { ...o, state, detail, ended: Date.now() } : o)));
  }, []);
  const track1 = useCallback((note: string) => {
    const it: ChangeItem = { id: Math.random().toString(36).slice(2), note, state: 'queued', at: Date.now() };
    setChanges(cs => [...cs, it].slice(-8));
    return (patch: Partial<ChangeItem>) => setChanges(cs => cs.map(c => (c.id === it.id ? { ...c, ...patch } : c)));
  }, []);
  const settle = useCallback(() => { inflight.current = Math.max(0, inflight.current - 1); if (!inflight.current) { setBusy(false); void refresh(); } }, [refresh]);
  /* The newest version there is: an edit after an undo drops the redo branch, so it is the edit's own version. */
  const maxRef = useRef(0);
  if (view && view.maxVersion > maxRef.current && !inflight.current) maxRef.current = view.maxVersion;
  const apply = useCallback(async (ops: Op[], note: string) => {
    if (!ops.length || !docRef.current) return false;
    if (!queue.current.length) confirmed.current = docRef.current;
    const item = { ops, note };
    queue.current.push(item);
    const local = applyOps(docRef.current, ops, durationRef.current).doc;
    epoch.current++;
    docRef.current = local;
    setDoc(local);
    setBusy(true);
    inflight.current++;
    const mark = track1(note);
    const run = chain.current.then(async () => {
      mark({ state: 'saving' });
      const r = await editVideo(id, versionRef.current, ops, note);
      epoch.current++;
      queue.current = queue.current.filter(x => x !== item);
      if (r.success) {
        confirmed.current = r.doc;
        versionRef.current = r.docVersion;
        maxRef.current = r.docVersion;
        setVersion(r.docVersion);
        /* The server's document is the truth (its ids, its clamping) — with any edits still on their way laid over it. */
        const shown = queue.current.reduce((d, q) => applyOps(d, q.ops, durationRef.current).doc, r.doc);
        docRef.current = shown; setDoc(shown);
        mark({ state: r.refused?.length ? 'failed' : 'done', version: r.docVersion, why: r.refused?.join('; ') });
        if (r.refused?.length) say({ who: 'ai', text: `Not done: ${r.refused.join('; ')}.` });
        if (r.note) say({ who: 'ai', text: r.note });
        settle();
        return true;
      }
      const base = r.conflict && r.doc ? r.doc as VideoDoc : confirmed.current;
      if (r.conflict && r.doc) { confirmed.current = base; const v = Number((r as { docVersion?: number }).docVersion); if (v) { versionRef.current = v; setVersion(v); } }
      if (base) { const shown = queue.current.reduce((d, q) => applyOps(d, q.ops, durationRef.current).doc, base); docRef.current = shown; setDoc(shown); }
      mark({ state: 'failed', why: r.error ?? 'not saved' });
      settle();
      say({ who: 'ai', text: `${r.error ?? 'That change could not be saved.'} It has been undone on screen.` });
      return false;
    });
    chain.current = run.catch(() => { settle(); return false; });
    return run;
  }, [id, say, settle, track1]);

  /*
   * ── Undo and redo, one version per press ──
   *
   * A press made while a cut was still saving used to be thrown away (an undo
   * then would have gone back from the version before the save), so deleting
   * five words and pressing Ctrl+Z five times brought back one or two. Now
   * every press joins the same line as the saves: it runs after whatever was
   * pressed before it, and moves exactly one version from wherever the last
   * step left it.
   */
  const step = useCallback((d: 1 | -1) => {
    setBusy(true);
    inflight.current++;
    const mark = track1(d < 0 ? 'Undo' : 'Redo');
    const run = chain.current.then(async () => {
      const to = versionRef.current + d;
      if (to < 1 || to > maxRef.current) { mark({ state: 'failed', why: d < 0 ? 'nothing older to undo' : 'nothing newer to redo' }); settle(); return; }
      mark({ state: 'saving' });
      epoch.current++;
      const r = await gotoVersion(id, to);
      epoch.current++;
      if (r.success) {
        versionRef.current = r.docVersion;
        confirmed.current = r.doc;
        const shown = queue.current.reduce((dd, q) => applyOps(dd, q.ops, durationRef.current).doc, r.doc);
        docRef.current = shown; setDoc(shown); setVersion(r.docVersion);
        mark({ state: 'done', version: r.docVersion });
      } else mark({ state: 'failed', why: r.error ?? 'could not move' });
      settle();
    });
    chain.current = run.catch(() => settle());
  }, [id, settle, track1]);

  const go = useCallback(async (v: number) => {
    if (!view || v < 1 || v > maxRef.current) return;
    inflight.current++;
    setBusy(true);
    const run = chain.current.then(async () => {
      epoch.current++;
      const r = await gotoVersion(id, v);
      epoch.current++;
      if (r.success) { versionRef.current = r.docVersion; docRef.current = r.doc; setDoc(r.doc); setVersion(r.docVersion); }
      settle();
    });
    chain.current = run.catch(() => settle());
    await run;
  }, [id, view, settle]);

  const adopt = useCallback((d: VideoDoc, v: number) => { epoch.current++; versionRef.current = v; maxRef.current = v; docRef.current = d; setDoc(d); setVersion(v); }, []);

  const seek = useCallback((t: number) => {
    /* Negative numbers are the player telling us where it is (−1 − time);
       positive ones are a request to move it. */
    if (t < 0) { timeRef.current = -1 - t; if (!playingRef.current) setTime(-1 - t); return; }
    timeRef.current = t;
    setTime(t);
    window.dispatchEvent(new CustomEvent('vs-seek', { detail: t }));
  }, []);

  /* A new short composition is opened once the save brings it back with the
     server's own id (the one shown at once has a local id until then). */
  const [pendingNew, setPendingNew] = useState<Set<string> | null>(null);
  useEffect(() => {
    const on = (e: Event) => setPendingNew(new Set((e as CustomEvent<string[]>).detail));
    window.addEventListener('vs-new-clip', on);
    return () => window.removeEventListener('vs-new-clip', on);
  }, []);
  useEffect(() => {
    if (!pendingNew || !doc || busy) return;
    const c = doc.clips.find(x => !pendingNew.has(x.id));
    setPendingNew(null);
    if (c) { setActiveClip(c.id); seek(c.s); }
  }, [doc, pendingNew, busy, seek]);
  /* A composition that was deleted is left for the long video (not while a save is on its way: its ids are about to change). */
  useEffect(() => { if (!busy && activeClip && doc && !doc.clips.some(c => c.id === activeClip)) setActiveClip(null); }, [doc, activeClip, busy]);

  /* Undo / redo from the keyboard, outside text boxes. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '?' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setShowKeys(k => !k); return; }
      /* Each press is one step, queued behind any save still on its way (step). */
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); step(e.shiftKey ? 1 : -1); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); step(1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  const duration = view?.source.probe?.duration ?? transcript?.duration ?? 0;
  durationRef.current = duration;
  const ctx = useMemo<EditorCtx | null>(() => {
    if (!view || !doc) return null;
    const c = { view, doc, version, transcript, duration, apply, seek, time, selection, setSelection, activeClip, setActiveClip, refresh, setTab, say, adopt, track, screen, caps, task } as EditorCtx;
    /* `time` read in a press (Split, "Start at playhead") is where the player is now, even mid-play. */
    Object.defineProperty(c, 'time', { get: () => timeRef.current, enumerable: true });
    return c;
  }, [view, doc, version, transcript, duration, apply, seek, time, selection, activeClip, refresh, setTab, say, adopt, track, screen, caps, task]);

  /* When a video finishes being made, the editor says so and offers to play it here. */
  const runningRenders = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!view) return;
    const now = new Set(view.jobs.filter(j => j.kind === 'render' && (j.state === 'running' || j.state === 'queued')).map(j => j.target ?? j.id));
    const finished = [...runningRenders.current].filter(t => !now.has(t));
    runningRenders.current = now;
    if (!finished.length) return;
    const made = view.outputs.filter(o => finished.includes(o.id) && o.rendered && o.status !== 'failed');
    if (made.length) setDoneNote(made.length === 1 ? 'Your changes are applied to the video.' : `Your changes are applied to ${made.length} videos.`);
  }, [view]);
  const sentences = useMemo(() => transcript ? sentencesOf(transcript.words) : [], [transcript]);

  if (error) return <div className="vs-note bad" role="alert"><AlertCircle size={16} /> {error} <Link to="/video-studio">Back to Video Studio</Link></div>;
  if (!view || !doc || !ctx) return <p className="vs-sub"><Loader size={14} className="spin" /> Opening the project…</p>;

  const st = view.project.status;
  const hasSource = !!view.source.probe || st === 'processing';
  /* Started from YouTube, stopped before any video arrived. */
  const ytStopped = !!view.source.youtube && !view.source.probe && st === 'failed' && !view.upload;
  const stale = view.outputs.filter(o => o.stale);
  /* The stages card stays while anything moves or stopped — not once every stage is done. */
  const working = (st !== 'ready' || view.jobs.some(j => j.state === 'queued' || j.state === 'running' || j.state === 'failed')) && view.stages.some(x => x.state !== 'done' && x.state !== 'skipped');
  const proposed = doc.cuts.filter(c => c.state === 'proposed').length;
  const clip = activeClip ? doc.clips.find(c => c.id === activeClip) ?? null : null;
  const railClick = (g: Group) => { if (group === g) setGroup(null); else openGroup(g); };

  return (
    <>
    <div className={`vse ${group ? 'with-panel' : ''} ${big ? 'big' : ''} ${playOnly ? 'play-only' : ''}`} data-testid="vs-editor" data-status={st}>
      <header className="vse-top">
        <Link to="/video-studio" className="vs-btn ghost sm" aria-label="Back to Video Studio" title="Video Studio"><Home size={16} /></Link>
        <button type="button" className="vs-btn ghost sm" disabled={version <= 1 && !busy} onClick={() => step(-1)} aria-label="Undo" title="Undo (Ctrl+Z)" data-act="undo"><Undo2 size={15} /></button>
        <button type="button" className="vs-btn ghost sm" disabled={version >= view.maxVersion && !busy} onClick={() => step(1)} aria-label="Redo" title="Redo (Ctrl+Y or Ctrl+Shift+Z)" data-act="redo"><Redo2 size={15} /></button>
        {busy && <Loader size={14} className="spin" />}
        <nav className="vse-crumbs" aria-label="Where you are">
          <Link to="/video-studio" className="crumb">Video Studio</Link><span className="sep">/</span>
          <input className="vse-name" aria-label="Project name" value={name} onChange={e => setName(e.target.value)} size={Math.max(8, Math.min(36, name.length + 1))}
            onBlur={() => { if (name.trim() && name !== view.project.name) void renameVideoProject(id, name.trim()); }} />
          <span className="sep">/</span>
          <CompositionMenu ctx={ctx} />
        </nav>
        <span className="vs-kbd vse-src">
          {view.source.probe ? `${clock(view.source.probe.duration)} · ${view.source.probe.width}×${view.source.probe.height}` : view.source.name || 'No video yet'}{view.project.language ? ` · ${view.project.language.toUpperCase()}` : ''}
        </span>
        {view.project.autopilotProjectId && <Link className="vs-aplink vs-kbd" to={`/autopilot?project=${view.project.autopilotProjectId}&tab=assets`}><ProtronMark size={12} /> {view.project.autopilotProjectName || 'AI Autopilot business workspace'}</Link>}
        <span className="vs-spacer" />
        <button type="button" className="vs-btn ghost sm" onClick={() => setShowHistory(true)} aria-label="Version history"><History size={15} /></button>
        <button type="button" className="vs-btn ghost sm" onClick={() => setShowKeys(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" data-act="shortcuts"><Keyboard size={15} /></button>
        <button type="button" className="vs-btn ghost sm" onClick={() => setShowCaps(true)}><ShieldCheck size={14} /> <span className="vse-hide-sm">What works</span></button>
        {stale.length > 0 && (
          <button type="button" className="vs-btn sm" data-testid="vs-render-changes" onClick={() => void renderOutputs(id, stale.map(o => o.id)).then(r => { if (!r.success) say({ who: 'ai', text: r.error ?? 'Could not render.' }); void refresh(); })}>
            <Clapperboard size={14} /> Render {stale.length} change{stale.length === 1 ? '' : 's'}
          </button>
        )}
        <button type="button" className="vs-btn ghost sm danger" aria-label="Delete project" onClick={async () => {
          if (await askConfirm({ title: 'Delete this project?', message: 'Its source video and everything made from it are deleted. This cannot be undone.', confirmLabel: 'Delete project', danger: true })) void deleteVideoProject(id).then(() => navigate('/video-studio'));
        }}><Trash2 size={14} /></button>
        <button type="button" className="vs-btn primary sm" onClick={() => setTab('exports')} data-act="export"><Download size={14} /> Export</button>
      </header>

      <section className="vse-script" aria-label="Script">
        <div className="vse-script-head">
          <h2 title={clip ? clip.title : view.project.name}>{clip ? clip.title : view.project.name}</h2>
          {proposed > 0 && <button type="button" className="vs-badge needs_review" onClick={() => setTab('cleanup')} data-act="open-cleanup">{proposed} suggestion{proposed === 1 ? '' : 's'}</button>}
        </div>
        <div className="vse-scroll"><TranscriptPanel ctx={ctx} sentences={sentences} /></div>
      </section>

      <main className="vse-stage">
        {doneNote && (
          <div className="vse-done" role="status" data-testid="vs-done-note">
            <Check size={16} />
            <span><b>{doneNote}</b> Press play to check the edits and the processing in the player — the finished file is under “Your videos”.</span>
            <button type="button" className="vs-btn primary sm" onClick={() => { setDoneNote(''); window.dispatchEvent(new CustomEvent('vs-seek', { detail: 0 })); window.dispatchEvent(new Event('vs-play')); }} data-act="play-done">Play from the start</button>
            <button type="button" className="vs-btn ghost sm" onClick={() => setDoneNote('')} aria-label="Close"><X size={14} /></button>
          </div>
        )}
        {ytStopped ? <YoutubeStopped view={view} onRetry={() => void retryVideo(id).then(refresh)} onDone={() => void refresh()} />
          : !hasSource && (st === 'draft' || st === 'uploading') ? <ResumeUpload view={view} onDone={() => void refresh()} />
          : view.source.proxyUrl ? (
            <Player ctx={ctx} transport={transportEl} below={(
              <div className="vse-under" data-testid="vs-under">
                <button type="button" className="vs-btn sm" onClick={() => setTab('video')} data-act="layout"><LayoutGrid size={14} /> Layout</button>
                <button type="button" className="vs-btn sm" onClick={() => setTab('effects')} data-act="background"><PaintBucket size={14} /> Background</button>
              </div>
            )} />
          ) : (
            <div className="vse-player"><div className="vse-screen" style={{ minHeight: 240 }}><span className="vs-kbd"><Loader size={14} className="spin" /> The preview appears when the video is prepared.</span></div></div>
          )}
        {working && hasSource && !group && (
          <button type="button" className="vse-work-pill" onClick={() => openGroup('activity')} data-act="open-activity">
            <Loader size={14} className="spin" /> {view.stages.find(x => x.state === 'active')?.label ?? 'Working'}… <b>See progress</b>
          </button>
        )}
      </main>

      <aside className="vse-side">
        {group && <SidePanel ctx={ctx} group={group} sub={SUBS[group].some(x => x.key === sub) ? sub : SUBS[group][0].key} setSub={s => setTab(s)} onClose={() => setGroup(null)} messages={messages} commandRef={commandRef} ops={ops}
          activity={<ActivityPanel view={view} doc={doc} changes={changes} ops={ops} onBack={() => openGroup('ai', 'tools')} onRetry={() => void retryVideo(id).then(refresh)} onCancel={() => void cancelVideo(id).then(refresh)} />} />}
        <nav className="vse-rail" aria-label="Panels">
          {RAIL.map(r => (
            <button key={r.key} type="button" className={`vse-rail-btn ${r.split ? 'split' : ''}`} aria-pressed={group === r.key} onClick={() => railClick(r.key)} data-rail={r.key} title={`${r.label} — ${r.hint}`}>
              <span className="ic"><r.icon size={18} /></span><span className="lb">{r.label}</span>
              {r.key === 'ai' && proposed ? <i className="dot n" aria-label={`${proposed} suggestions`}>{proposed > 99 ? '99+' : proposed}</i> : null}
              {r.key === 'activity' && (working || busy || ops.some(o => o.state === 'running')) ? <i className="dot live" /> : null}
            </button>
          ))}
        </nav>
      </aside>

      <div className="vse-transport" ref={setTransportEl} data-testid="vs-transport" />

      {hasSource && duration > 0 && <section className="vse-time"><Timeline ctx={ctx} wave={wave} /></section>}

      {showCaps && caps && <CapabilityPanel caps={caps} usage={null} onClose={() => setShowCaps(false)} />}
      {showWizard && ctx && <ShortsWizard ctx={ctx} onClose={() => setShowWizard(false)} />}
      {showExport && <ExportDialog ctx={ctx} onClose={() => setShowExport(false)} onBoard={() => { setShowExport(false); document.getElementById('vs-outputs-board')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />}
      {showKeys && (
        <div className="vs-modal-back" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={() => setShowKeys(false)}>
          <div className="vs-modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()} data-testid="vs-shortcuts">
            <div className="vs-row" style={{ marginBottom: 8 }}><h2 style={{ margin: 0, fontSize: 17 }}><Keyboard size={16} /> Keyboard shortcuts</h2><span className="vs-spacer" /><button type="button" className="vs-btn ghost sm" onClick={() => setShowKeys(false)} aria-label="Close"><X size={15} /></button></div>
            {SHORTCUTS.map(([g, rows]) => (
              <div key={g} className="vs-keys" style={{ marginBottom: 8 }}>
                <b>{g}</b>
                {rows.map(([k, what]) => <span key={k}><kbd>{k}</kbd> {what}</span>)}
              </div>
            ))}
          </div>
        </div>
      )}
      {showHistory && (
        <div className="vs-modal-back" role="dialog" aria-modal="true" aria-label="Version history" onClick={() => setShowHistory(false)}>
          <div className="vs-modal" style={{ maxWidth: 640 }} onClick={e => e.stopPropagation()}>
            <div className="vs-row" style={{ marginBottom: 8 }}><h2 style={{ margin: 0, fontSize: 17 }}><History size={16} /> Version history</h2><span className="vs-spacer" /><button type="button" className="vs-btn ghost sm" onClick={() => setShowHistory(false)} aria-label="Close"><X size={15} /></button></div>
            <VersionsPanel ctx={ctx} onGo={v => void go(v)} />
          </div>
        </div>
      )}
    </div>
    {hasSource && !playOnly && <PublishPanel ctx={ctx} />}
    {hasSource && !playOnly && <OutputsBoard ctx={ctx} />}
    </>
  );
}

export type { Clip };
