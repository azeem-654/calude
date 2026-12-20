/**
 * The preview's stand-ins for Protected Central's real screens. Inside the
 * app a live view's 'app' and 'site' screens are the real pages (embed mode);
 * this stand-alone page has no app behind it, so it draws each screen in the
 * app's own look: warm black, orange accents, pill menu, icon rail.
 *
 * Every field Protron can work on carries data-k, so its pointer, the lit
 * outline and the typing caret land on it exactly as they will in the app.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ScreenCtx } from '../src/components/ProtronSun/LiveScreen';
import { CarArt } from '../src/components/ProtronSun/LiveScreen';
import { Glyph } from '../src/components/ProtronSun/DetailPanel';
import { serviceById } from '../src/components/ProtronSun/services';
import type { Preview, Status } from '../src/components/ProtronSun/types';
import './appMocks.css';

const MENU = ['Dashboard', 'AI Autopilot', 'Customers', 'Sales', 'Marketing', 'Content', 'Reports'];
const AREA: Record<string, string> = {
  email: 'Marketing', sms: 'Marketing', whatsapp: 'Customers', inbox: 'Customers', support: 'Customers', calls: 'Customers', contacts: 'Customers',
  booking: 'Customers', calendar: 'Customers', websites: 'Content', seo: 'Content', funnels: 'Content', video: 'Content', shorts: 'Content',
  graphics: 'Content', social: 'Content', reviews: 'Marketing', deals: 'Sales', quotes: 'Sales', jobs: 'Sales', shop: 'Sales', marketplaces: 'Sales',
  autopilot: 'AI Autopilot', prospecting: 'Sales',
};
const RAIL = ['people', 'email', 'calendar', 'inbox', 'pulse', 'star'];
const WORD: Record<Status, string> = { good: 'Active', watch: 'Watch', bad: 'Needs work' };

/* ── Your own edits, typed straight into an editor screen ─────────────
 * Shared by every screen of the same piece of work, so what you type in the
 * editor shows at once on the live page or in the playing Short. */
const edits = new Map<string, Record<string, string>>();
const subs = new Set<() => void>();
const setEdit = (item: string, key: string, v: string) => { edits.set(item, { ...(edits.get(item) ?? {}), [key]: v }); subs.forEach(f => f()); };
const EMPTY: Record<string, string> = {};
function useEdits(item: string): Record<string, string> {
  return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => edits.get(item) ?? EMPTY, () => EMPTY);
}

/** A field you can type in. While Protron types into it, it shows Protron's typing. */
function Edit({ ctx, k, value, className = '' }: { ctx: ScreenCtx; k: string; value: string | undefined; className?: string }) {
  const mine = useEdits(ctx.item.id);
  const ref = useRef<HTMLDivElement>(null);
  const v = mine[k] ?? value ?? '';
  const typing = ctx.state?.typing?.key === k;
  useLayoutEffect(() => { const el = ref.current; if (el && document.activeElement !== el && el.textContent !== v) el.textContent = v; }, [v, typing]);
  if (typing) return <div data-k={k} className={`${className}${ctx.hot(k)}`}>{ctx.typed(k, value)}</div>;
  return <div ref={ref} data-k={k} className={`${className} am-edit${ctx.hot(k)}`} contentEditable suppressContentEditableWarning spellCheck={false}
    onInput={e => setEdit(ctx.item.id, k, e.currentTarget.textContent ?? '')} />;
}

/** A field as the customer sees it: Protron's typing, your edit, or the saved text. */
function Shown({ ctx, k, value }: { ctx: ScreenCtx; k: string; value: string | undefined }) {
  const mine = useEdits(ctx.item.id);
  return <>{ctx.state?.typing?.key === k ? ctx.typed(k, value) : mine[k] ?? value}</>;
}

/* ── A short note at the bottom of a window: what a click did ──────── */
const notes = new Map<string, string>();
const noteSubs = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
function note(item: string, text: string) {
  notes.set(item, text); noteSubs.forEach(f => f());
  clearTimeout(timers.get(item));
  timers.set(item, setTimeout(() => { notes.delete(item); noteSubs.forEach(f => f()); }, 3200));
}
function Note({ ctx }: { ctx: ScreenCtx }) {
  const t = useSyncExternalStore(f => { noteSubs.add(f); return () => { noteSubs.delete(f); }; }, () => notes.get(ctx.item.id) ?? '', () => '');
  return t ? <p className="am-toast" role="status">{t}</p> : null;
}

/** A button that works: it does its part in the preview, or says what it does in the app. */
function Btn({ ctx, k, primary, children, says, onClick }: { ctx: ScreenCtx; k?: string; primary?: boolean; children: ReactNode; says?: string; onClick?: () => void }) {
  return (
    <button type="button" data-k={k} className={`am-btn${primary ? ' am-primary' : ''}${k ? ctx.hot(k) : ''}`}
      onClick={() => { onClick?.(); if (says) note(ctx.item.id, says); }}>{children}</button>
  );
}
const ASKS = 'In the app this asks for your yes first, then goes out. Nothing is sent from this preview.';

/** The preview's orb: the same markup and CSS as the app's OrbAvatar. */
export function PreviewOrb({ size }: { size: number }) {
  return (
    <span className="orb-av" role="img" aria-label="Protron" style={{ width: size, height: size, ['--s' as string]: `${size}px` }}>
      <span className="orb-fluid"><i className="orb-b1" /><i className="orb-b2" /><i className="orb-b3" /><i className="orb-b4" /></span>
      <span className="orb-glass" />
    </span>
  );
}

function Shell({ ctx, area, icon, title, sub, children, tabs, tab }: { ctx: ScreenCtx; area: string; icon: string; title: string; sub?: string; children: ReactNode; tabs?: string[]; tab?: string }) {
  const [on, setOn] = useState(tab ?? "");
  return (
    <div className="am">
      <div className="am-top">
        <span className="am-shield" />
        <nav>{MENU.map(m => <button type="button" key={m} className={m === area ? 'am-on' : m === 'AI Autopilot' ? 'am-lit' : ''} onClick={() => note(ctx.item.id, `In the app this opens ${m}.`)}>{m}</button>)}</nav>
        <PreviewOrb size={20} />
      </div>
      <div className="am-wrap">
        <aside className="am-rail">{RAIL.map(r => <button type="button" key={r} className={r === icon ? 'am-on' : ''} aria-label={r} onClick={() => note(ctx.item.id, 'In the app this opens that part of the menu.')}><Glyph name={r} size={13} /></button>)}</aside>
        <main className="am-main">
          <h5>{title}</h5>
          {sub && <p className="am-sub">{sub}</p>}
          {tabs && <div className="am-tabs" role="tablist">{tabs.map(t => <button type="button" role="tab" aria-selected={t === on} key={t} className={t === on ? 'am-on' : ''} onClick={() => setOn(t)}>{t}</button>)}</div>}
          {!tabs || on === tab ? children : <div className="am-emptytab"><b>{on}</b><p>In the app this tab shows {on.toLowerCase()} for {ctx.item.name}. This sample only fills in {tab?.toLowerCase()}.</p><Btn ctx={ctx} onClick={() => setOn(tab ?? "")}>Back to {tab}</Btn></div>}
        </main>
      </div>
      <Note ctx={ctx} />
    </div>
  );
}

function pv<K extends Preview['kind']>(ctx: ScreenCtx, kind: K): Extract<Preview, { kind: K }> | null {
  const base = ctx.item.preview;
  if (!base || base.kind !== kind) return null;
  return { ...base, ...(ctx.state?.patch ?? {}) } as Extract<Preview, { kind: K }>;
}

function Stats({ ctx }: { ctx: ScreenCtx }) {
  return (
    <div className="am-stats">
      {(ctx.item.stats ?? []).slice(0, 4).map(s => <div key={s.label}><span>{s.label}</span><b>{s.value}</b></div>)}
    </div>
  );
}

/* ── Email ──────────────────────────────────────────────────────────── */

function EmailEditor({ ctx }: { ctx: ScreenCtx }) {
  const e = pv(ctx, 'email');
  if (!e) return null;
  const { typed, hot } = ctx;
  return (
    <Shell ctx={ctx} area="Marketing" icon="email" title="Email campaigns" tabs={['Campaigns', 'Sequences', 'Automations', 'Import a list']} tab="Campaigns">
      <div className="am-crumb">Campaigns › <b>{ctx.item.name}</b> <span className={`am-badge am-${ctx.item.status}`}>{WORD[ctx.item.status]}</span></div>
      <div className="am-split">
        <div className="am-form">
          <label><span>From</span><div className="am-in">{e.from}</div></label>
          <label><span>Subject</span><Edit ctx={ctx} k="subject" value={e.subject} className="am-in am-strong" /></label>
          <label><span>Preview text</span><Edit ctx={ctx} k="preheader" value={e.preheader} className="am-in" /></label>
          <label><span>Audience</span><div className="am-in">All customers · 2,400 contacts</div></label>
          <div className="am-btns">
            <Btn ctx={ctx} says="Draft saved.">Save draft</Btn>
            <Btn ctx={ctx} says="In the app a test goes to your own inbox. Nothing is sent from this preview.">Send a test</Btn>
            <Btn ctx={ctx} k="send" primary says={ASKS}>Send…</Btn>
          </div>
        </div>
        <div className="am-canvas">
          <div className="am-paper">
            <p className="am-paper-brand">{ctx.workspace.name}</p>
            <Edit ctx={ctx} k="heading" value={e.heading} className="am-h4" />
            {e.ctaTop && <span data-k="cta" className={`am-cta${hot('cta')}`}>{typed('cta', e.cta)}</span>}
            {e.body.map((l, i) => <Edit key={i} ctx={ctx} k={`body${i}`} value={l} className="am-p" />)}
            {!e.ctaTop && <span data-k="cta" className={`am-cta${hot('cta')}`}>{typed('cta', e.cta)}</span>}
          </div>
        </div>
      </div>
    </Shell>
  );
}

function EmailResults({ ctx }: { ctx: ScreenCtx }) {
  const e = pv(ctx, 'email');
  const trend = (ctx.item.trend ?? []).slice(-14);
  const max = Math.max(1, ...trend);
  const b = !!(ctx.state?.patch && 'subject' in ctx.state.patch);
  return (
    <Shell ctx={ctx} area="Marketing" icon="email" title={ctx.item.name} sub="Results, last 14 days" tabs={['Overview', 'Clicks', 'Recipients']} tab="Overview">
      <Stats ctx={ctx} />
      <div className="am-card">
        <p className="am-k">Clicks per day</p>
        <div className="am-chart">{trend.map((v, i) => <i key={i} style={{ height: `${(v / max) * 100}%` }} />)}</div>
      </div>
      <div className="am-card">
        <p className="am-k">Versions</p>
        <div className="am-ab"><span>A</span><b>{ctx.item.metric}</b><em>{ctx.item.preview?.kind === 'email' ? ctx.item.preview.subject : ''}</em></div>
        {b && <div data-k="versionB" className={`am-ab am-new${ctx.hot('versionB')}`}><span>B</span><b>Draft</b><em><Shown ctx={ctx} k="subject" value={e?.subject} /></em></div>}
      </div>
    </Shell>
  );
}

/* ── SMS / WhatsApp ─────────────────────────────────────────────────── */

function SmsEditor({ ctx }: { ctx: ScreenCtx }) {
  const m = pv(ctx, 'sms');
  if (!m) return null;
  return (
    <Shell ctx={ctx} area={AREA[ctx.serviceId] ?? 'Marketing'} icon="email" title={serviceById(ctx.serviceId)?.name ?? 'SMS'} tabs={['Campaigns', 'Templates', 'Opt-outs']} tab="Campaigns">
      <div className="am-crumb">Campaigns › <b>{ctx.item.name}</b> <span className={`am-badge am-${ctx.item.status}`}>{WORD[ctx.item.status]}</span></div>
      <div className="am-form">
        <label><span>To</span><div className="am-in">{m.to}</div></label>
        <label><span>Message</span><Edit ctx={ctx} k="msg0" value={m.messages[0]} className="am-in am-area" /></label>
        <p className="am-note">{(m.messages[0] ?? '').length} characters · 1 text each · STOP to opt out is added</p>
      </div>
      <Stats ctx={ctx} />
    </Shell>
  );
}

function Phone({ ctx }: { ctx: ScreenCtx }) {
  const m = pv(ctx, 'sms');
  return (
    <div className="am-phone-wrap">
      <div className="am-phone">
        <p className="am-phone-top">{ctx.workspace.name}</p>
        {(m?.messages ?? []).map((t, i) => <p key={i} className={`am-bubble${i % 2 ? ' am-me' : ''}`}>{i === 0 ? <Shown ctx={ctx} k="msg0" value={t} /> : t}</p>)}
      </div>
    </div>
  );
}

/* ── Websites, funnels, SEO ─────────────────────────────────────────── */

function LiveSite({ ctx }: { ctx: ScreenCtx }) {
  const p = pv(ctx, 'page');
  if (!p) return null;
  const { typed, hot } = ctx;
  return (
    <div className="am-site">
      <div className="am-site-nav"><b>{ctx.workspace.name}</b>{['Services', 'Prices', 'Contact'].map(t => <button type="button" key={t} onClick={() => note(ctx.item.id, `On the live site this goes to ${t}.`)}>{t}</button>)}<button type="button" className="am-site-btn" onClick={() => note(ctx.item.id, 'On the live site this opens the booking page.')}>Book online</button></div>
      <div className="am-site-hero">
        <h4 data-k="heading" className={hot('heading')}><Shown ctx={ctx} k="heading" value={p.heading} /></h4>
        <p data-k="sec0" className={hot('sec0')}><Shown ctx={ctx} k="sec0" value={p.sections[0]} /></p>
        <button type="button" className="am-site-btn am-site-big" onClick={() => note(ctx.item.id, 'On the live site this opens the booking page.')}>Book a visit</button>
      </div>
      <div className="am-site-cards">{p.sections.slice(1).map((s, i) => <div key={i} data-k={`sec${i + 1}`} className={hot(`sec${i + 1}`)}><Shown ctx={ctx} k={`sec${i + 1}`} value={s} /></div>)}</div>
      <form className="am-site-form" onSubmit={e => { e.preventDefault(); note(ctx.item.id, 'On the live site this lands in Form replies. Nothing is sent from this preview.'); }}>
        <b>Ask us anything</b><input placeholder="Name" aria-label="Name" /><input placeholder="Phone" aria-label="Phone" /><input placeholder="Message" aria-label="Message" /><button type="submit" className="am-site-btn">Send</button>
      </form>
      <Note ctx={ctx} />
    </div>
  );
}

function SiteEditor({ ctx }: { ctx: ScreenCtx }) {
  const [part, setPart] = useState('Hero');
  const p = pv(ctx, 'page');
  if (!p) return null;
  const { hot } = ctx;
  const title = ctx.serviceId === 'funnels' ? 'Funnels' : ctx.serviceId === 'seo' ? 'Blog & SEO' : 'Websites';
  return (
    <Shell ctx={ctx} area="Content" icon="pulse" title={title} sub={`${ctx.workspace.name} · ${p.url}`} tabs={['Pages', 'Design', 'Forms', 'Settings']} tab="Pages">
      <div className="am-editor">
        <div className="am-blocks">
          <p className="am-k">Home page</p>
          {['Header', 'Hero', 'Services', 'Prices', 'Contact form', 'Footer'].map(b => <button type="button" key={b} className={b === part ? 'am-on' : ''} onClick={() => setPart(b)}>{b}</button>)}
        </div>
        <div className="am-props">
          <p className="am-k">{part} section</p>
          <label><span>Headline</span><Edit ctx={ctx} k="heading" value={p.heading} className="am-in am-strong" /></label>
          <label><span>Sub-headline</span><Edit ctx={ctx} k="sec0" value={p.sections[0]} className="am-in" /></label>
          <label><span>Button</span><div className="am-in">Book a visit → /book</div></label>
          <div className="am-btns"><Btn ctx={ctx} says="The live page beside this one already shows your changes.">Preview</Btn><Btn ctx={ctx} k="publish" primary says={ASKS}>Publish</Btn></div>
          <p className="am-note">Type in any field: the live page beside this one shows it straight away. Nothing is published until you press Publish.</p>
        </div>
      </div>
    </Shell>
  );
}

const REPLIES: [string, string, string, string][] = [
  ['Amira K.', '07700 9xx 112', 'Do you take new NHS patients? I would like a check-up for two kids.', '12 min ago'],
  ['Tom R.', '07700 9xx 845', 'Is whitening possible on a Saturday morning?', '2 h ago'],
  ['Priya S.', '07700 9xx 390', 'Price for one implant, roughly?', 'Yesterday'],
  ['Dan M.', '07700 9xx 671', 'Can I move my cleaning to next week?', 'Yesterday'],
];

function FormReplies({ ctx }: { ctx: ScreenCtx }) {
  const [open, setOpen] = useState<number | null>(null);
  const [done, setDone] = useState<number[]>([]);
  return (
    <Shell ctx={ctx} area="Content" icon="inbox" title="Form replies" sub={`${ctx.workspace.name} · contact form`} tabs={['All', 'New', 'Answered']} tab="All">
      <div className="am-table">
        <div className="am-tr am-th"><span>Name</span><span>Message</span><span>Received</span><span /></div>
        {REPLIES.map(([n, , m, t], i) => (
          <button type="button" key={n} data-k={`reply${i}`} className={`am-tr${open === i ? ' am-new' : ''}${ctx.hot(`reply${i}`)}`} onClick={() => setOpen(open === i ? null : i)}>
            <span><b>{n}</b></span><span>{m}</span><span>{t}</span>
            <span className={`am-badge ${i < 2 && !done.includes(i) ? 'am-watch' : 'am-good'}`}>{i < 2 && !done.includes(i) ? 'New' : 'Answered'}</span>
          </button>
        ))}
      </div>
      {open !== null && (
        <div className="am-card">
          <p className="am-k">{REPLIES[open][0]} · {REPLIES[open][1]} · {REPLIES[open][3]}</p>
          <p>{REPLIES[open][2]}</p>
          <Edit ctx={ctx} k={`answer${open}`} value="" className="am-in am-area am-answer" />
          <div className="am-btns">
            <Btn ctx={ctx} says={ASKS} onClick={() => setDone(d => [...d, open])}>Send reply</Btn>
            <Btn ctx={ctx} onClick={() => setOpen(null)}>Close</Btn>
          </div>
        </div>
      )}
      {typeof ctx.state?.patch?.draft === 'string' && (
        <div className="am-card am-draft" data-k="draft">
          <p className="am-k">Draft reply to Amira K. (not sent)</p>
          <p>{ctx.typed('draft', ctx.state.patch.draft as string)}</p>
        </div>
      )}
    </Shell>
  );
}

/* ── Blog posts ─────────────────────────────────────────────────────── */

function BlogPost({ ctx }: { ctx: ScreenCtx }) {
  const p = pv(ctx, 'page');
  if (!p) return null;
  return (
    <div className="am-site am-blog">
      <div className="am-site-nav"><b>{ctx.workspace.name}</b><button type="button" onClick={() => note(ctx.item.id, 'On the live site this lists every post.')}>Blog</button><button type="button" onClick={() => note(ctx.item.id, 'On the live site this goes to Services.')}>Services</button><button type="button" className="am-site-btn" onClick={() => note(ctx.item.id, 'On the live site this opens the quote form.')}>Get a quote</button></div>
      <article>
        <p className="am-blog-meta">Blog · 4 min read</p>
        <h4 data-k="heading" className={ctx.hot('heading')}><Shown ctx={ctx} k="heading" value={p.heading} /></h4>
        {p.sections.map((t, i) => <p key={i} data-k={`sec${i}`} className={ctx.hot(`sec${i}`)}><Shown ctx={ctx} k={`sec${i}`} value={t} /></p>)}
        {typeof ctx.state?.patch?.added === 'string' && <p data-k="added" className={`am-blog-new${ctx.hot('added')}`}><Shown ctx={ctx} k="added" value={ctx.state.patch.added as string} /></p>}
      </article>
      <Note ctx={ctx} />
    </div>
  );
}

function BlogEditor({ ctx }: { ctx: ScreenCtx }) {
  const p = pv(ctx, 'page');
  if (!p) return null;
  return (
    <Shell ctx={ctx} area="Content" icon="pulse" title="Blog & SEO" sub={`${ctx.workspace.name} · ${ctx.item.name} · ${ctx.item.metric}`} tabs={['Write', 'Search', 'Schedule']} tab="Write">
      <div className="am-doc">
        <Edit ctx={ctx} k="heading" value={p.heading} className="am-doc-h" />
        {p.sections.map((t, i) => <Edit key={i} ctx={ctx} k={`sec${i}`} value={t} className="am-doc-p" />)}
        {typeof ctx.state?.patch?.added === 'string' && <Edit ctx={ctx} k="added" value={ctx.state.patch.added as string} className="am-doc-p am-doc-new" />}
      </div>
      <div className="am-btns"><Btn ctx={ctx} says="Draft saved.">Save draft</Btn><Btn ctx={ctx} k="publish" primary says={ASKS}>Update post</Btn><span className="am-note">Type anywhere above: the live post beside this one follows.</span></div>
    </Shell>
  );
}

/* ── Shorts and videos ──────────────────────────────────────────────── */

/** Which scene the editor asked the player to show (clicking a clip), shared by the two windows. */
const jumps = new Map<string, { scene: number; n: number }>();
const jumpSubs = new Set<() => void>();
function jumpTo(item: string, scene: number) { jumps.set(item, { scene, n: (jumps.get(item)?.n ?? 0) + 1 }); jumpSubs.forEach(f => f()); }
function useJump(item: string) { return useSyncExternalStore(f => { jumpSubs.add(f); return () => { jumpSubs.delete(f); }; }, () => jumps.get(item), () => undefined); }

function Player({ ctx }: { ctx: ScreenCtx }) {
  const v = pv(ctx, 'video');
  const n = v?.scenes.length ?? 1;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(true);
  const jump = useJump(ctx.item.id);
  useEffect(() => { if (jump) { setAt(jump.scene); setPlaying(false); } }, [jump]);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setAt(a => (a + 1) % n), 1800);
    return () => clearInterval(t);
  }, [playing, n]);
  if (!v) return null;
  const i = at % n;
  return (
    <div className="am-play">
      <div className={`am-frame ${v.format === '9:16' ? 'am-tall' : 'am-wide'}${playing ? '' : ' am-paused'}`}>
        <button type="button" className="am-frame-hit" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(p => !p)} />
        <div className={`am-scene am-scene${i % 4}`} />
        <p data-k="hook" className={`am-hook${ctx.hot('hook')}`}><Shown ctx={ctx} k="hook" value={v.hook} /></p>
        <p data-k={`scene${i}`} className={`am-capt${ctx.hot(`scene${i}`)}`}><Shown ctx={ctx} k={`scene${i}`} value={v.scenes[i]} /></p>
        {!playing && <span className="am-bigplay" aria-hidden="true">▶</span>}
        <div className="am-ctrls">
          <button type="button" onClick={() => setAt((i - 1 + n) % n)} aria-label="Previous scene">⏮</button>
          <button type="button" onClick={() => setPlaying(p => !p)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : '▶'}</button>
          <button type="button" onClick={() => setAt((i + 1) % n)} aria-label="Next scene">⏭</button>
          <div className="am-seek" role="slider" aria-label="Scene" aria-valuemin={1} aria-valuemax={n} aria-valuenow={i + 1} tabIndex={0}
            onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n)))); }}
            onKeyDown={e => { if (e.key === 'ArrowRight') setAt((i + 1) % n); if (e.key === 'ArrowLeft') setAt((i - 1 + n) % n); }}>
            {v.scenes.map((_, k) => <i key={k} className={k <= i ? 'am-on' : ''} />)}
          </div>
          <button type="button" onClick={() => setMuted(m => !m)} aria-label={muted ? 'Sound on' : 'Sound off'}>{muted ? '🔇' : '🔊'}</button>
        </div>
      </div>
      <div className="am-play-side">
        <h5>{v.title}</h5>
        <p className="am-sub">{v.length} · {v.format === '9:16' ? 'Short' : 'Video'} · scene {i + 1} of {n} · {ctx.workspace.name}</p>
        <Stats ctx={ctx} />
        <p className="am-note">Click the video to pause or play, the bar to jump, or a clip in the editor to see that scene. Edits in the editor show here as you type.</p>
      </div>
    </div>
  );
}

function VideoEditor({ ctx }: { ctx: ScreenCtx }) {
  const v = pv(ctx, 'video');
  if (!v) return null;
  return (
    <Shell ctx={ctx} area="Content" icon="pulse" title={ctx.serviceId === 'shorts' ? 'AI Shorts' : 'AI Video Studio'} sub={`${ctx.workspace.name} · ${v.title}`} tabs={['Edit', 'Captions', 'Music', 'Post']} tab="Edit">
      <label className="am-hookrow"><span>Opening line on screen</span><Edit ctx={ctx} k="hook" value={v.hook} className="am-in am-strong" /></label>
      <div className="am-timeline">
        {v.scenes.map((t, i) => (
          <div key={i} className="am-clip">
            <button type="button" className={`am-thumb am-scene${i % 4}`} onClick={() => jumpTo(ctx.item.id, i)} aria-label={`Show scene ${i + 1} in the player`}><span>{i + 1}</span></button>
            <Edit ctx={ctx} k={`scene${i}`} value={t} className="am-in am-cap" />
          </div>
        ))}
      </div>
      <div className="am-btns"><Btn ctx={ctx} says="In the app this opens the music list.">Music: Upbeat 2</Btn><Btn ctx={ctx} says="Rendered. The player shows the new version.">Render</Btn><Btn ctx={ctx} k="post" primary says={ASKS}>Post…</Btn></div>
    </Shell>
  );
}

/* ── Booking ────────────────────────────────────────────────────────── */

function BookingEditor({ ctx }: { ctx: ScreenCtx }) {
  const s = pv(ctx, 'schedule');
  if (!s) return null;
  return (
    <Shell ctx={ctx} area="Customers" icon="calendar" title={serviceById(ctx.serviceId)?.name ?? 'Booking'} sub={s.title} tabs={['Week', 'Services', 'Reminders']} tab="Week">
      <div className="am-week">{s.days.map(d => (
        <div key={d.day}><b>{d.day}</b>{Array.from({ length: d.slots }, (_, i) => (
          <button type="button" key={i} className={i < d.booked ? 'am-on' : ''} aria-label={`${d.day} slot ${i + 1}`}
            onClick={() => note(ctx.item.id, i < d.booked ? `${d.day}, slot ${i + 1}: booked. In the app this opens the booking.` : `${d.day}, slot ${i + 1}: free. In the app you can block it or book someone in.`)} />
        ))}<span>{d.booked}/{d.slots}</span></div>
      ))}</div>
      <Stats ctx={ctx} />
    </Shell>
  );
}

function BookingPage({ ctx }: { ctx: ScreenCtx }) {
  const [pick, setPick] = useState('');
  const s = pv(ctx, 'schedule');
  return (
    <div className="am-site">
      <div className="am-site-nav"><b>{ctx.workspace.name}</b><span className="am-site-btn">Book online</span></div>
      <div className="am-site-hero"><h4>{ctx.item.name}</h4><p>Pick a time that suits you.</p></div>
      <div className="am-slots">{(s?.days ?? []).slice(0, 5).map(d => (
        <div key={d.day}><b>{d.day}</b>{['09:00', '10:30', '13:00', '15:30'].map((t, i) => {
          const off = i < Math.round((d.booked / d.slots) * 4), id = `${d.day} ${t}`;
          return <button type="button" key={t} disabled={off} className={`${off ? 'am-off' : ''}${pick === id ? ' am-pick' : ''}`} onClick={() => { setPick(id); note(ctx.item.id, `${id} chosen. On the live page the visitor then adds their name and phone.`); }}>{t}</button>;
        })}</div>
      ))}</div>
      <Note ctx={ctx} />
    </div>
  );
}

/* ── Marketplaces ───────────────────────────────────────────────────── */

function StoreMonitor({ ctx }: { ctx: ScreenCtx }) {
  const s = pv(ctx, 'store');
  if (!s) return null;
  return (
    <Shell ctx={ctx} area="Sales" icon="pulse" title="Marketplace monitor" sub={`${ctx.workspace.name} · ${s.channel}`} tabs={['Prices', 'Listings', 'Orders']} tab="Prices">
      <div className="am-table">
        <div className="am-tr am-th am-tr4"><span>Product</span><span>Your price</span><span>What Protron sees</span></div>
        {s.rows.map((r, i) => (
          <div key={r.name} data-k={`row${i}`} className={`am-tr am-tr4${ctx.hot(`row${i}`)}`}>
            <span><b>{r.name}</b></span><Edit ctx={ctx} k={`price${i}`} value={r.price} className="am-cell" /><span className={`am-${r.status}-t`}>{r.note}</span>
          </div>
        ))}
      </div>
      <Stats ctx={ctx} />
    </Shell>
  );
}

function SellerSite({ ctx }: { ctx: ScreenCtx }) {
  const s = pv(ctx, 'store');
  const r = s?.rows[0];
  return (
    <div className="am-ext">
      <div className="am-ext-top"><b>{ctx.tab.label}</b><span>Inventory › Pricing</span></div>
      {r && (
        <div className="am-ext-card">
          <p className="am-k">{r.name}</p>
          <label><span>Your price</span><Edit ctx={ctx} k="price0" value={r.price} className="am-in am-light" /></label>
          <label><span>Lowest other offer</span><div className="am-in am-light">£41.99</div></label>
          <p className="am-note">Protron fills this in your Chrome, signed in as you. It stops before Save and asks.</p>
          <Btn ctx={ctx} primary says={ASKS}>Save</Btn>
        </div>
      )}
      <Note ctx={ctx} />
    </div>
  );
}

function ListingForm({ ctx }: { ctx: ScreenCtx }) {
  const l = pv(ctx, 'listing');
  if (!l) return null;
  return (
    <div className="am-ext">
      <div className="am-ext-top"><b>Sell your car</b><span>{l.site}</span></div>
      <div className="am-listing">
        <div className="am-listing-photo"><CarArt /></div>
        <div className="am-form">
          <label><span>Title</span><Edit ctx={ctx} k="title" value={l.title} className="am-in am-light" /></label>
          {l.fields.map(([k, v]) => <label key={k}><span>{k}</span><Edit ctx={ctx} k={k} value={v} className="am-in am-light" /></label>)}
          <label><span>Price</span><Edit ctx={ctx} k="price" value={l.price} className="am-in am-light am-strong" /></label>
          <Btn ctx={ctx} k="publish" primary says={ASKS}>{l.status === 'Live' ? 'Live' : 'Publish'}</Btn>
        </div>
      </div>
      <Note ctx={ctx} />
    </div>
  );
}

function ListingMonitor({ ctx }: { ctx: ScreenCtx }) {
  const cars = ctx.workspace.groups.find(g => g.service === 'marketplaces')?.items ?? [];
  return (
    <Shell ctx={ctx} area="Sales" icon="pulse" title="Marketplace monitor" sub={`${ctx.workspace.name} · listings`} tabs={['Listings', 'Enquiries', 'Prices']} tab="Listings">
      <div className="am-table">
        {cars.map(c => (
          <button type="button" key={c.id} className={`am-tr am-tr3${c.id === ctx.item.id ? ' am-new' : ''}`} onClick={() => note(ctx.item.id, c.id === ctx.item.id ? `${c.name} is the one open here.` : `Click ${c.name} on the map to open it in a window of its own.`)}>
            <span><b>{c.name}</b></span><span>{c.metric}</span><span className={`am-badge am-${c.status}`}>{WORD[c.status]}</span>
          </button>
        ))}
      </div>
    </Shell>
  );
}

/* ── Any other module ───────────────────────────────────────────────── */

function Module({ ctx }: { ctx: ScreenCtx }) {
  const def = serviceById(ctx.serviceId);
  const items = ctx.workspace.groups.find(g => g.service === ctx.serviceId)?.items ?? [ctx.item];
  return (
    <Shell ctx={ctx} area={AREA[ctx.serviceId] ?? 'Dashboard'} icon="pulse" title={def?.name ?? ctx.item.name} sub={ctx.workspace.name}>
      <Stats ctx={ctx} />
      <div className="am-table">
        {items.map(c => (
          <button type="button" key={c.id} className={`am-tr am-tr3${c.id === ctx.item.id ? ' am-new' : ''}`} onClick={() => note(ctx.item.id, c.id === ctx.item.id ? `${c.name} is the one open here.` : `Click ${c.name} on the map to open it in a window of its own.`)}>
            <span><b>{c.name}</b></span><span>{c.metric}</span><span className={`am-badge am-${c.status}`}>{WORD[c.status]}</span>
          </button>
        ))}
      </div>
      {ctx.item.note && <div className="am-card"><p className="am-k">Protron</p><p>{ctx.item.note}</p></div>}
    </Shell>
  );
}

/** Picks the stand-in for one screen of a live view. */
export function renderMock(ctx: ScreenCtx): ReactNode {
  const { serviceId: s, tab } = ctx;
  const k = ctx.item.preview?.kind;
  if (k === 'email') return tab.id === 'results' ? <EmailResults ctx={ctx} /> : <EmailEditor ctx={ctx} />;
  if (k === 'sms') return tab.id === 'phone' ? <Phone ctx={ctx} /> : <SmsEditor ctx={ctx} />;
  if (k === 'page' && s === 'seo') return tab.id === 'site' ? <BlogPost ctx={ctx} /> : <BlogEditor ctx={ctx} />;
  if (k === 'page') return tab.id === 'site' ? <LiveSite ctx={ctx} /> : tab.id === 'forms' ? <FormReplies ctx={ctx} /> : <SiteEditor ctx={ctx} />;
  if (k === 'video') return tab.id === 'player' ? <Player ctx={ctx} /> : <VideoEditor ctx={ctx} />;
  if (k === 'schedule') return tab.id === 'site' ? <BookingPage ctx={ctx} /> : <BookingEditor ctx={ctx} />;
  if (k === 'store') return tab.kind === 'chrome' ? <SellerSite ctx={ctx} /> : <StoreMonitor ctx={ctx} />;
  if (k === 'listing') return tab.kind === 'chrome' ? <ListingForm ctx={ctx} /> : <ListingMonitor ctx={ctx} />;
  return <Module ctx={ctx} />;
}
