/**
 * Setting up one business, a card at a time (docs/CLIENT-FINDER-PLAN.md §5a,
 * cards 2 to 6): what we read, is this you, where, who, and a first look.
 *
 * ── The server holds it ──
 *
 * Every answer is saved as it is given and the work is done there one small
 * job at a time. This screen asks for the next job and shows what came back,
 * so a stage is ticked when it is finished and never on a timer. Closing the
 * page loses nothing: the server goes on, and the same card opens next time.
 *
 * ── What is typed wins ──
 *
 * `edits` is everything changed on this screen since it opened, laid over what
 * the server sends, so an answer arriving late cannot put back old words.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, CircleAlert, Loader, Mail, Plus, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { apartPlaces, business, coveredBy, FEW, placeLabel } from '../../../worker/src/lib/clientSetupPlan';
import {
  PER_DAY, discardSetup, findPlace, finishSetup, goSetup, readSetup, retrySetup, saveSetup, stepSetup,
  type Answers, type Group, type Lead, type SetupReply, type SetupView,
} from '../../services/clientSetup';
import { coldEmailNote } from '../../services/emailRules';
import { readLogoFromUrl } from '../../services/projects';
import { readPulse } from '../../services/autopilotPulse';
import { setCurrentProject } from '../../services/currentProject';
import { shrinkLogo } from '../Autopilot/newProject/logoImage';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const many = (n: number, one: string, more: string) => `${n.toLocaleString()} ${n === 1 ? one : more}`;
/** Counted from an index, so said the way it is known: exactly when small, "about" when not, "more than" when the counting stopped. */
const about = (n: number, more: boolean) => {
  if (n < 100) return more ? `more than ${n}` : String(n);
  const unit = 10 ** (String(n).length - 2);
  return `${more ? 'more than' : 'about'} ${((more ? Math.floor : Math.round)(n / unit) * unit).toLocaleString()}`;
};
/** In a sentence, unless its capitals are its own: "Pre-Engineered", "HVAC". */
const inLine = (s: string) => (/^\p{Lu}\p{Ll}+(\s|$)/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const CARDS = ['Your business', 'Where', 'Who buys', 'First look'];

export default function FinderSetup({ id }: { id: string }) {
  const navigate = useNavigate();
  const [v, setV] = useState<SetupView | null>(null);
  const [gone, setGone] = useState('');
  const [edits, setEdits] = useState<Answers>({});
  const [opened, setScreen] = useState(0);
  const [error, setError] = useState<{ field: string; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [offline, setOffline] = useState(false);
  const [saved, setSaved] = useState<'' | 'saving' | 'saved' | 'failed'>('');
  const body = useRef<HTMLDivElement>(null);

  const answers = useMemo<Answers>(() => ({ ...v?.answers, ...edits }), [v, edits]);
  /* What we read is in: on to the first card. */
  const readIn = opened === 2 && v?.status === 'open' && !!v.found.about && !v.job;
  const screen = readIn ? 3 : opened;
  const latest = useRef({ answers, screen });
  useEffect(() => { latest.current = { answers, screen }; });
  useEffect(() => { if (readIn) void saveSetup(id, {}, 3); }, [readIn, id]);

  /* ── Reading it, and asking for the next piece of work ── */
  const take = useCallback((r: { setup?: SetupView } & SetupReply): boolean => {
    if (r.success && r.setup) { setV(r.setup); setOffline(false); return true; }
    if (r.offline) setOffline(true);
    else if (r.code === 'gone' || r.code === 'done') setGone(r.code);
    return false;
  }, []);
  useEffect(() => {
    let live = true;
    void readSetup(id).then(r => { if (!live) return; if (take(r)) setScreen(r.setup.status === 'done' ? 0 : r.setup.screen); else if (!r.offline && r.code !== 'gone') setGone('error'); });
    return () => { live = false; };
  }, [id, take]);

  const working = !!v?.job && !v.failed;
  useEffect(() => {
    if (!working) return;
    let live = true;
    void (async () => {
      let last = '';
      while (live) {
        const r = await stepSetup(id);
        if (!live) return;
        take(r);
        if (r.success && (!r.setup.job || r.setup.failed)) return;
        /* Unchanged means another tab, or the server by itself, is on it. */
        await wait(!r.success ? 4_000 : r.setup.updatedAt === last ? 2_000 : 200);
        if (r.success) last = r.setup.updatedAt;
      }
    })();
    return () => { live = false; };
  }, [working, id, take]);

  /* ── Saving as it is typed ── */
  const pending = useRef<Answers>({});
  const timer = useRef(0);
  const flush = useCallback(async (at?: number) => {
    window.clearTimeout(timer.current);
    const patch = pending.current; pending.current = {};
    if (!Object.keys(patch).length && at === undefined) return;
    setSaved('saving');
    const r = await saveSetup(id, patch, at ?? latest.current.screen);
    if (r.success) { setSaved('saved'); return; }
    pending.current = { ...patch, ...pending.current };
    setSaved('failed');
    if (r.code === 'gone' || r.code === 'done') setGone(r.code);
  }, [id]);
  const edit = useCallback((patch: Answers) => {
    setEdits(e => ({ ...e, ...patch })); setError(null); setSaved('saving');
    pending.current = { ...pending.current, ...patch };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 700);
  }, [flush]);
  /* Leaving with something typed in the last moment: sent, not dropped. */
  useEffect(() => () => { if (Object.keys(pending.current).length) void flush(); }, [flush]);
  useEffect(() => { if (saved !== 'failed') return; const t = window.setTimeout(() => void flush(), 5_000); return () => window.clearTimeout(t); }, [saved, flush]);

  const show = useCallback((n: number) => {
    setScreen(n); setError(null);
    body.current?.scrollIntoView({ block: 'start' });
  }, []);
  useEffect(() => { body.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }); }, [screen]);

  const refuse = useCallback((r: SetupReply) => {
    if (r.code === 'gone' || r.code === 'done') { setGone(r.code); return; }
    setError({ field: r.field ?? '', text: r.error || 'That did not work. Try again.' });
    window.setTimeout(() => body.current?.querySelector<HTMLElement>(`[data-field="${r.field}"]`)?.focus(), 0);
  }, []);
  const go = useCallback(async (what: Parameters<typeof goSetup>[1], next: number, extra: Parameters<typeof goSetup>[4] & { set?: Answers } = {}) => {
    window.clearTimeout(timer.current); pending.current = {};
    setBusy(what); setError(null);
    const { set, ...rest } = extra;
    const sent = { ...latest.current.answers, ...set };
    const r = await goSetup(id, what, sent, next, rest);
    setBusy('');
    if (!r.success) { pending.current = set ?? {}; refuse(r); return false; }
    /* The server has them all now, and may have dropped a choice that no longer means anything. */
    setEdits({}); setV(r.setup); setSaved('saved');
    if (next !== latest.current.screen) show(next);
    return true;
  }, [id, refuse, show]);

  if (gone) {
    return (
      <div className="fd fd-page"><div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden />
        <div><b>{gone === 'done' ? 'This business is already set up.' : gone === 'gone' ? 'This set-up is not in your account any more.' : 'This set-up could not be opened.'}</b>
          <p>{gone === 'error' ? 'Nothing is lost. Try again in a minute.' : 'It was finished or removed, perhaps in another window.'}</p></div>
        <Link to="/" className="fd-btn">Go to the dashboard</Link></div></div>
    );
  }
  if (!v || !screen) {
    return v?.status === 'done' ? <div className="fd fd-page"><div className="fd-card fd-say"><Check size={18} aria-hidden /><div><b>This business is set up.</b></div><Link to="/" className="fd-btn">Go to the dashboard</Link></div></div>
      : <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> {offline ? 'No connection. Trying again…' : 'Opening your set-up…'}</div>;
  }

  const back = () => { const to = screen - 1; show(to); void flush(to); };
  const groups = v.found.groups;
  const look = v.found.look;
  /* Counting a group they added, or replacing a few, happens on the card itself. */
  const busyScreen = screen === 2 || (screen === 5 && (!groups?.length || !answers.picked) && (working || !!v.failed)) || (screen === 6 && !look?.list.length && (working || !!v.failed));
  const common = { v, answers, edit, error, busy, working, go, refuse, setError };

  return (
    <div className="fd fd-setup" ref={body}>
      <header className="fd-setup-top">
        {screen > 3 && !busyScreen ? <button type="button" className="fd-text fd-setup-back" onClick={back}><ArrowLeft size={16} aria-hidden /> Back</button> : <span />}
        <ol className="fd-dots" aria-label="Set-up">
          {CARDS.map((c, i) => <li key={c} data-on={screen === i + 3 ? '1' : screen > i + 3 ? 'done' : undefined} aria-current={screen === i + 3 ? 'step' : undefined}><span>{c}</span></li>)}
        </ol>
        <span className="fd-saved" role="status">{saved === 'saving' ? 'Saving…' : saved === 'saved' ? 'Saved' : saved === 'failed' ? 'Not saved yet. Trying again…' : ''}</span>
      </header>

      {busyScreen ? <Working v={v} screen={screen} offline={offline} onBack={back}
        onRetry={async () => { const r = await retrySetup(id); if (!take(r)) refuse(r); }}
        onDiscard={async describe => { await discardSetup(id); navigate(describe ? '/?new=1&describe=1' : '/?new=1'); }} />
        : screen === 3 ? <You {...common} onNext={() => {
          if ((business(answers, v.found).name).trim().length < 2) return refuse({ field: 'setup.name', error: 'Type the name of your business.' });
          if ((business(answers, v.found).what).trim().length < 15) return refuse({ field: 'setup.what', error: 'Say what you sell, in a sentence.' });
          show(4); void flush(4);
        }} />
          : screen === 4 ? <Where {...common} />
            : screen === 5 ? <Who {...common} />
              : <FirstLook {...common} onDone={async daily => {
                setBusy(daily ? 'daily' : 'finish'); setError(null);
                await flush();
                const r = await finishSetup(v, latest.current.answers, daily);
                if (!r.ok) { setBusy(''); setError({ field: 'finish', text: r.error }); return; }
                setCurrentProject(r.projectId);
                await readPulse(true);
                /* The dashboard is the same page to the browser, which would keep it scrolled to where the button was. */
                body.current?.scrollIntoView({ block: 'start' });
                navigate('/', { replace: true });
              }} />}
      {v.failed && !busyScreen && (
        <div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden /><div><b>{v.failed}</b></div>
          <button type="button" className="fd-btn" onClick={async () => { const r = await retrySetup(id); if (!take(r)) refuse(r); }}>Try again</button></div>
      )}
    </div>
  );
}

/* ── Watching it work ───────────────────────────────────────────────────── */

const STAGES: Record<number, { h: string; jobs: [string, string][] }> = {
  2: { h: 'Getting to know your business', jobs: [['read', 'Reading your website'], ['understand', 'Working out what you sell, and where'], ['near', 'Looking for businesses like yours']] },
  5: { h: 'Finding out who buys from you', jobs: [['groups', 'Thinking about who needs this'], ['count', 'Counting how many of them can be emailed']] },
  6: { h: 'Finding your first ten', jobs: [['find', 'Searching the business directory'], ['check', 'Checking each address and website'], ['write', 'Writing an example email']] },
};

function Working({ v, screen, offline, onRetry, onDiscard, onBack }: {
  v: SetupView; screen: number; offline: boolean; onRetry: () => void; onDiscard: (describe: boolean) => Promise<void>; onBack: () => void;
}) {
  const s = STAGES[screen] ?? STAGES[2];
  const at = s.jobs.findIndex(([j]) => j === v.job);
  const site = !!v.source.website;
  const detail = (job: string): string => {
    const { pages, about: a, groups, look } = v.found;
    if (job === 'read' && pages?.length) return `Read ${many(pages.filter(p => p.ok).length, 'page', 'pages')}: ${pages.filter(p => p.ok).map(p => { try { return new URL(p.url).pathname.replace(/\/$/, '') || 'home page'; } catch { return p.url; } }).join(', ')}`;
    if (job === 'understand' && a) return [a.name, a.places[0] && placeLabel(a.places[0].name)].filter(Boolean).join(', ');
    if (job === 'groups' && groups) return groups.map(g => g.title).join(', ');
    if (job === 'count' && groups?.some(g => g.count)) return groups.filter(g => g.count).map(g => `${g.title}: ${g.count!.trades.length ? about(g.count!.emails, g.count!.more) : 'none listed'}`).join(', ');
    if (job === 'find' && look) return `${many(look.looked, 'business', 'businesses')} looked at`;
    if (job === 'check' && look?.list.length) return `${look.list.length} checked and kept`;
    return '';
  };
  const failed = !!v.failed;
  /* Said after 20 seconds on one stage: a slow answer and a stuck page look the same. */
  const [slow, setSlow] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setSlow(v.job), 20_000); return () => window.clearTimeout(t); }, [v.job]);
  return (
    <section className="fd-work">
      <h1 tabIndex={-1}>{s.h}</h1>
      <p className="fd-lead">{v.title}</p>
      <ol className="fd-stages" aria-live="polite">
        {s.jobs.map(([job, label], i) => {
          const state = i < at || at < 0 ? 'done' : i === at ? (failed ? 'bad' : 'now') : 'next';
          const more = state === 'next' ? '' : detail(job);
          return (
            <li key={job} data-state={state}>
              <span className="fd-stage-dot" aria-hidden>{state === 'done' ? <Check size={14} /> : state === 'now' ? <Loader size={14} className="spin" /> : state === 'bad' ? <X size={14} /> : null}</span>
              <div><b>{job === 'read' && !site ? 'Reading what you told us' : label}</b>{state === 'bad' ? <p>{v.failed}</p> : more && <p>{more}</p>}</div>
            </li>
          );
        })}
      </ol>
      {failed ? (
        <div className="fd-actions">
          <button type="button" className="fd-btn fd-btn-main" onClick={onRetry}>Try again</button>
          {screen === 2 ? <button type="button" className="fd-btn" onClick={() => void onDiscard(site)}>{site ? 'Describe my business instead' : 'Start again'}</button>
            : <button type="button" className="fd-btn" onClick={onBack}>Back</button>}
        </div>
      ) : <p className="fd-note-line">{offline ? 'No connection. This goes on by itself when you are back online. ' : slow && slow === v.job ? 'This one is taking longer than usual. It has not stopped. ' : ''}{offline ? '' : screen === 6 ? 'You can close this page. We carry on, and email you when the list is ready.' : 'You can close this page. Your place is kept.'}</p>}
    </section>
  );
}

/* ── The cards ──────────────────────────────────────────────────────────── */

interface CardProps {
  v: SetupView; answers: Answers; edit: (a: Answers) => void; busy: string; working: boolean;
  error: { field: string; text: string } | null; setError: (e: { field: string; text: string } | null) => void;
  go: (what: Parameters<typeof goSetup>[1], next: number, extra?: { group?: string; again?: boolean; set?: Answers }) => Promise<boolean>;
  refuse: (r: SetupReply) => void;
}
const Refusal = ({ error, field }: { error: CardProps['error']; field: string }) =>
  error?.field === field ? <p className="fd-error" role="alert" id={`e-${field}`}>{error.text}</p> : null;

/** Type one, press Enter or Add. */
function Adder({ field, label, placeholder, busy, onAdd, error }: { field: string; label: string; placeholder: string; busy?: boolean; onAdd: (text: string) => boolean | Promise<boolean>; error: CardProps['error'] }) {
  const [text, setText] = useState('');
  const add = async () => { if (!busy && (text.trim() || error)) { if (await onAdd(text.trim())) setText(''); } };
  return (
    <>
      <div className="fd-adder">
        <input type="text" data-field={field} aria-label={label} placeholder={placeholder} maxLength={120} value={text} aria-invalid={error?.field === field} aria-describedby={error?.field === field ? `e-${field}` : undefined}
          onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void add(); } }} />
        <button type="button" className="fd-btn" disabled={busy || !text.trim()} onClick={() => void add()}>{busy ? <Loader size={15} className="spin" aria-hidden /> : <Plus size={15} aria-hidden />} Add</button>
      </div>
      <Refusal error={error} field={field} />
    </>
  );
}
const Chip = ({ children, onRemove, name }: { children: React.ReactNode; onRemove?: () => void; name: string }) => (
  <span className="fd-chip"><span>{children}</span>{onRemove && <button type="button" aria-label={`Remove ${name}`} onClick={onRemove}><X size={14} aria-hidden /></button>}</span>
);

/** 3. Is this you? */
function You({ v, answers, edit, error, onNext }: CardProps & { onNext: () => void }) {
  const b = business(answers, v.found);
  const site = v.found.site;
  /* Looked for once; "none" is somebody's own choice and is kept. */
  const looked = answers.logo !== undefined;
  const logoBusy = !!site && !looked;
  useEffect(() => {
    if (!site || looked) return;
    let live = true;
    void (async () => {
      const r = await readLogoFromUrl(site).catch(() => null);
      const small = r?.success && r.logo ? await shrinkLogo(r.logo) : null;
      if (live) edit({ logo: small?.ok ? small.dataUrl : '' });
    })();
    return () => { live = false; };
  }, [site, looked, edit]);
  const logo = answers.logo && answers.logo !== 'none' ? answers.logo : '';
  const read = v.found.pages?.filter(p => p.ok) ?? [];
  const setServices = (services: string[]) => edit({ services, first: services.includes(b.first) ? b.first : services[0] ?? '' });

  return (
    <section className="fd-ask">
      <h1 tabIndex={-1}>Is this you?</h1>
      <p className="fd-lead">{site ? 'This is what your website says. Change anything that is wrong: it decides who we look for.' : 'This is what we understood. Change anything that is wrong: it decides who we look for.'}</p>

      <div className="fd-you">
        <div className="fd-you-logo">
          {logo ? <><img src={logo} alt="Your logo" /><button type="button" className="fd-text" onClick={() => edit({ logo: 'none' })}>Take it off</button></>
            : <span className="fd-dot fd-dot-big" aria-hidden>{logoBusy ? <Loader size={18} className="spin" /> : b.name.trim()[0]?.toUpperCase() || '?'}</span>}
        </div>
        <label className="fd-field fd-field-wide"><span>Business name</span>
          <input type="text" data-field="setup.name" maxLength={120} value={b.name} aria-invalid={error?.field === 'setup.name'} onChange={e => edit({ name: e.target.value })} /></label>
      </div>
      <Refusal error={error} field="setup.name" />
      <label className="fd-field"><span>What you do</span>
        <textarea data-field="setup.what" rows={4} maxLength={1200} value={b.what} aria-invalid={error?.field === 'setup.what'} onChange={e => edit({ what: e.target.value })} /></label>
      <Refusal error={error} field="setup.what" />

      <fieldset className="fd-set">
        <legend>What should we sell first?</legend>
        <p className="fd-help">The first emails talk about this one. {answers.first === undefined && v.found.about?.firstWhy ? `We picked it for you: ${v.found.about.firstWhy}` : ''}</p>
        <ul className="fd-rows">
          {b.services.map(s => (
            <li key={s} data-on={s === b.first ? '1' : undefined}>
              <label><input type="radio" name="fd-first" checked={s === b.first} onChange={() => edit({ first: s })} /><span>{s}</span></label>
              <button type="button" className="fd-icon" aria-label={`Remove ${s}`} onClick={() => setServices(b.services.filter(x => x !== s))}><X size={15} aria-hidden /></button>
            </li>
          ))}
        </ul>
        <Adder field="setup.service" label="Add something you sell" placeholder="Something else you sell" error={error}
          onAdd={t => { if (!t) return false; if (!b.services.includes(t)) edit({ services: [...b.services, t].slice(0, 14), ...(b.services.length ? {} : { first: t }) }); return true; }} />
      </fieldset>

      <fieldset className="fd-set">
        <legend>Who should we never write to?</legend>
        <p className="fd-help">{v.found.near?.list.length && !answers.rivals ? `The directory lists these under your trade in ${placeLabel(v.found.near.place)}. Take off any that should hear from you.` : 'Competitors, partners, customers you already have. A name or a website.'}</p>
        <div className="fd-chips">{b.rivals.map(r => <Chip key={r} name={r} onRemove={() => edit({ rivals: b.rivals.filter(x => x !== r) })}>{r}</Chip>)}</div>
        <Adder field="setup.rival" label="Add a business never to write to" placeholder="A business name or website" error={error}
          onAdd={t => { if (!t) return false; if (!b.rivals.includes(t)) edit({ rivals: [...b.rivals, t].slice(0, 20) }); return true; }} />
      </fieldset>

      {!!read.length && (
        <details className="fd-more"><summary>Where this came from</summary>
          <ul>{(v.found.pages ?? []).map(p => <li key={p.url}><a href={p.url} target="_blank" rel="noreferrer noopener">{p.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>{p.ok ? '' : `: ${p.error}`}</li>)}</ul></details>
      )}
      <div className="fd-actions"><button type="button" className="fd-btn fd-btn-main fd-btn-big" onClick={onNext}>This is right <ArrowRight size={16} aria-hidden /></button></div>
    </section>
  );
}

/** 4. Where are your customers? */
function Where({ v, answers, edit, error, busy, go, refuse, setError }: CardProps) {
  const b = business(answers, v.found);
  const [adding, setAdding] = useState(false);
  const add = async (typed: string): Promise<boolean> => {
    setAdding(true); setError(null);
    const r = await findPlace(typed);
    setAdding(false);
    if (!r.success) { refuse(r); return false; }
    const has = coveredBy(b.places, r.place.name);
    if (has && has !== r.place.name) { setError({ field: 'setup.place', text: `${placeLabel(has)} is on the list, and covers it. Remove that one to look only in ${r.place.name.split(',')[0]}.` }); return false; }
    if (!has) edit({ places: apartPlaces([...b.places, r.place]).slice(0, 12) });
    return true;
  };
  const wider = [...new Set(b.places.map(p => p.wider).filter(w => w && !coveredBy(b.places, w)))].slice(0, 4);
  const note = coldEmailNote(b.places.map(p => p.cc));
  const lost = answers.places ? [] : v.found.about?.lost ?? [];
  const sizes: [NonNullable<Answers['size']>, string, string][] = [['any', 'Any size', ''], ['small', 'Small and independent', ''], ['large', 'Larger companies', '']];
  return (
    <section className="fd-ask">
      <h1 tabIndex={-1}>Where are your customers?</h1>
      <p className="fd-lead">{b.places.length ? 'We only look in these places. Add as many as you serve.' : 'Your website does not say where you work, so tell us. We only look in the places you add.'}</p>
      <ul className="fd-rows">
        {b.places.map(p => (
          <li key={p.name}><div><b>{placeLabel(p.name)}</b>{p.why && <small>{p.why}</small>}</div>
            <button type="button" className="fd-icon" aria-label={`Remove ${placeLabel(p.name)}`} onClick={() => edit({ places: b.places.filter(x => x.name !== p.name) })}><X size={15} aria-hidden /></button></li>
        ))}
      </ul>
      <Adder field="setup.place" label="Add a town, state or country" placeholder="A town, a state or a country" busy={adding} error={error} onAdd={add} />
      {!!wider.length && <p className="fd-help fd-wider">Look wider: {wider.map(w => <button key={w} type="button" className="fd-text" disabled={adding} onClick={() => void add(w)}>all of {placeLabel(w)}</button>)}</p>}
      {!!lost.length && <p className="fd-help">Your website also names {lost.join(' and ')}. We have no businesses there to look through, so {lost.length > 1 ? 'they are' : 'it is'} left out.</p>}
      {note && <p className="fd-law"><CircleAlert size={16} aria-hidden /><span>{note}</span></p>}

      <fieldset className="fd-set">
        <legend>What size of business?</legend>
        <div className="fd-segs">{sizes.map(([k, label]) => <label key={k} data-on={b.size === k ? '1' : undefined}><input type="radio" name="fd-size" checked={b.size === k} onChange={() => edit({ size: k })} />{label}</label>)}</div>
        {b.size !== 'any' && <p className="fd-help">We judge this from each website and listing. Not every business says how big it is.</p>}
      </fieldset>
      <div className="fd-actions"><button type="button" className="fd-btn fd-btn-main fd-btn-big" disabled={!!busy} onClick={() => void go('groups', 5)}>{busy ? <Loader size={16} className="spin" aria-hidden /> : null} Find who buys there <ArrowRight size={16} aria-hidden /></button></div>
    </section>
  );
}

/** 5. Who buys from you? */
function Who({ v, answers, edit, error, busy, working, go }: CardProps) {
  const b = business(answers, v.found);
  const groups = v.found.groups ?? [];
  const picked = answers.picked ?? [];
  const on = groups.filter(g => picked.includes(g.id));
  const total = on.reduce((n, g) => n + (g.count?.emails ?? 0), 0);
  const more = on.some(g => g.count?.more);
  const place = b.places.map(p => p.name.split(',')[0]).join(', ');
  const wider = [...new Map(b.places.filter(p => p.wider).map(p => [p.wider, p])).values()];
  const [stay, setStay] = useState(false);
  const line = (g: Group): string => {
    if (!g.count) return 'Counting…';
    if (!g.count.trades.length) return 'The business directory has no list of these. Try a plainer name.';
    if (!g.count.emails) return `Nobody here publishes an email address${g.count.websites ? `, though ${about(g.count.websites, g.count.more)} have a website` : ''}.`;
    return g.count.emails === 1 && !g.count.more ? '1 publishes an email address' : `${cap(about(g.count.emails, g.count.more))} publish an email address`;
  };
  const widen = async () => {
    const places = b.places.map(p => (p.wider ? { name: p.wider, cc: p.cc, wider: '' } : p));
    /* What is round the new place is looked up, so it can be widened again. */
    const known = await Promise.all(places.map(async p => { if (p.wider || !wider.length) return p; const r = await findPlace(p.name); return r.success ? r.place : p; }));
    await go('recount', 5, { set: { places: apartPlaces(known) } });
  };
  return (
    <section className="fd-ask">
      <h1 tabIndex={-1}>Who buys from you?</h1>
      <p className="fd-lead">The kinds of business most likely to need {b.first ? <b>{inLine(b.first)}</b> : 'what you sell'} in {place}. Start with the best one, or choose a few.</p>
      <ul className="fd-groups" data-field="setup.groups" tabIndex={-1}>
        {groups.map(g => {
          const can = !!g.count?.emails;
          return (
            <li key={g.id} data-on={picked.includes(g.id) ? '1' : undefined} data-off={g.count && !can ? '1' : undefined}>
              <label>
                <input type="checkbox" checked={picked.includes(g.id)} disabled={!can && !picked.includes(g.id)}
                  onChange={e => edit({ picked: e.target.checked ? [...picked, g.id].slice(-6) : picked.filter(x => x !== g.id) })} />
                <div>
                  <div className="fd-group-top"><b>{cap(g.title)}</b>{g.fit > 0 && <span className="fd-pill" data-tone={g.fit >= 75 ? 'good' : undefined}>Fit {g.fit} of 100</span>}</div>
                  <p>{g.who}</p>
                  {g.why && <p className="fd-why">{g.why}</p>}
                  <p className="fd-group-n">{!g.count && <Loader size={13} className="spin" aria-hidden />}{line(g)}</p>
                </div>
              </label>
            </li>
          );
        })}
      </ul>
      <Adder field="setup.group" label="Add another kind of business" placeholder="Another kind of business, like hotels" busy={busy === 'group'} error={error} onAdd={t => go('group', 5, { group: t })} />
      <p className="fd-help">Fit is our estimate. The numbers are counted from a public business directory, and every address is checked again before it is used.</p>

      {!working && !!on.length && total < FEW && !more && !stay && !!wider.length && (
        <div className="fd-card fd-say fd-few"><CircleAlert size={18} aria-hidden />
          <div><b>Only {many(total, 'business', 'businesses')} can be emailed in {place}.</b><p>That is a small start. Look in a wider area, or stay with these.</p></div>
          <div className="fd-few-b"><button type="button" className="fd-btn" disabled={!!busy} onClick={() => void widen()}>{busy === 'recount' ? 'Counting…' : `Look in ${[...new Set(wider.map(w => placeLabel(w.wider)))].join(' and ')}`}</button>
            <button type="button" className="fd-btn" onClick={() => setStay(true)}>Stay with these</button></div></div>
      )}
      <Refusal error={error} field="setup.groups" />
      <div className="fd-actions">
        <button type="button" className="fd-btn fd-btn-main fd-btn-big" disabled={!!busy || working || !on.length} onClick={() => void go('look', 6)}>{busy === 'look' ? <Loader size={16} className="spin" aria-hidden /> : null} Show me ten of them <ArrowRight size={16} aria-hidden /></button>
        {!!on.length && !working && <span className="fd-help">{cap(about(total, more))} to choose from</span>}
      </div>
    </section>
  );
}

/** 6. A first look: ten real businesses, and one email. */
function FirstLook({ v, answers, edit, error, busy, working, go, onDone }: CardProps & { onDone: (daily: boolean) => Promise<void> }) {
  const b = business(answers, v.found);
  const look = v.found.look;
  const list = look?.list ?? [];
  const email = v.found.email;
  const fit = answers.fit ?? {};
  const bad = list.filter(l => fit[l.ref] === 'bad');
  const [note, setNote] = useState('');
  const mark = (l: Lead, m: 'good' | 'bad') => {
    const next = { ...fit };
    if (next[l.ref] === m) delete next[l.ref]; else next[l.ref] = m;
    edit({ fit: next });
  };
  const removed = look?.removed;
  const writing = busy === 'write' || (working && v.job === 'write');
  const replacing = working && (v.job === 'find' || v.job === 'check');
  const site = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
  const mail = useRef<HTMLElement>(null);

  if (!list.length) {
    return (
      <section className="fd-ask"><h1 tabIndex={-1}>Nobody to show yet</h1>
        <p className="fd-lead">We looked at {many(look?.looked ?? 0, 'business', 'businesses')}, and none passed the checks. Go back and choose another group, or a wider area.</p></section>
    );
  }
  return (
    <section className="fd-ask fd-ask-wide">
      <h1 tabIndex={-1}>{list.length === 1 ? 'One business that could buy from you' : `${list.length} businesses that could buy from you`}</h1>
      <p className="fd-lead">Say who fits and who does not. It teaches the search what you want. Nobody has been written to.</p>
      <div className="fd-look">
        <div>
          <ul className="fd-leads">
            {list.map(l => (
              <li key={l.ref} data-fit={fit[l.ref]} data-writing={email?.ref === l.ref ? '1' : undefined}>
                <div className="fd-lead-who">
                  <b>{l.name}</b>
                  <span>{cap(l.category)}{l.address ? `, ${l.address}` : ''}</span>
                  <span className="fd-lead-at">{l.email}{l.website && <> · <a href={l.website} target="_blank" rel="noreferrer noopener">{site(l.website)}</a></>}</span>
                  {l.why && <p>{l.why}</p>}
                  {fit[l.ref] === 'bad' && <input type="text" className="fd-why-in" maxLength={200} aria-label={`What is wrong with ${l.name}?`} placeholder="What is wrong? It helps the next ones (optional)"
                    value={answers.why?.[l.ref] ?? ''} onChange={e => edit({ why: { ...answers.why, [l.ref]: e.target.value } })} />}
                </div>
                <div className="fd-lead-b">
                  <button type="button" className="fd-btn" aria-pressed={fit[l.ref] === 'good'} onClick={() => mark(l, 'good')}><ThumbsUp size={14} aria-hidden /> Good fit</button>
                  <button type="button" className="fd-btn" aria-pressed={fit[l.ref] === 'bad'} onClick={() => mark(l, 'bad')}><ThumbsDown size={14} aria-hidden /> Not a fit</button>
                  {email?.ref !== l.ref && <button type="button" className="fd-text" disabled={!!busy || working}
                    onClick={async () => { if (await go('write', 6, { set: { writeFor: l.ref, emailNote: '' } })) mail.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }}>Write to this one</button>}
                </div>
              </li>
            ))}
          </ul>
          {(!!bad.length || replacing) && (
            <button type="button" className="fd-btn fd-replace" disabled={!!busy || working} onClick={() => void go('look', 6, { again: true })}>
              {replacing || busy === 'look' ? <><Loader size={15} className="spin" aria-hidden /> Finding better ones…</> : `Replace the ${bad.length === 1 ? 'one that does' : `${bad.length} that do`} not fit`}
            </button>
          )}
          {look && removed && (
            <details className="fd-more"><summary>{many(look.looked, 'business', 'businesses')} looked at, {removed.same + removed.dead + removed.notfit.length} left out{look.waiting ? `, ${look.waiting} more waiting` : ''}</summary>
              <ul>
                {!!removed.same && <li>{many(removed.same, 'was', 'were')} the same company again, or on your never-write list.</li>}
                {!!removed.dead && <li>{many(removed.dead, 'has an address', 'have an address')} that takes no email.</li>}
                {removed.notfit.map(n => <li key={n.name}>{n.name}{n.why ? `: ${n.why}` : ''}</li>)}
              </ul></details>
          )}
        </div>

        <aside className="fd-mail" ref={mail} aria-label="Example email" aria-busy={writing}>
          <h2><Mail size={16} aria-hidden /> An example, not sent</h2>
          {writing || (working && !email) ? <p className="fd-none"><Loader size={15} className="spin" aria-hidden /> Writing it…</p> : email ? (
            <>
              <dl><dt>To</dt><dd>{email.to}</dd><dt>Subject</dt><dd>{email.subject}</dd></dl>
              <div className="fd-mail-body">{email.body}</div>
              {email.known && <p className="fd-help">What it uses about them: {email.known}</p>}
              <div className="fd-adder">
                <input type="text" maxLength={300} aria-label="Ask for a change to the email" placeholder="Ask for a change: shorter, friendlier…" value={note} onChange={e => setNote(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && note.trim() && !working && !busy) { e.preventDefault(); void go('write', 6, { set: { writeFor: email.ref, emailNote: note.trim() } }).then(k => k && setNote('')); } }} />
                <button type="button" className="fd-btn" disabled={!note.trim() || working || !!busy} onClick={() => void go('write', 6, { set: { writeFor: email.ref, emailNote: note.trim() } }).then(k => k && setNote(''))}>Rewrite</button>
              </div>
            </>
          ) : <p className="fd-none">No example was written. Choose “Write to this one” beside a business.</p>}
        </aside>
      </div>

      <div className="fd-finish">
        <h2>Save {b.name || 'this business'}</h2>
        <p>We can look for up to {PER_DAY} new businesses a day and add them to Contacts. Nothing is sent to anybody: that starts only with a campaign you approve.</p>
        <Refusal error={error} field="finish" />
        <Refusal error={error} field="" />
        <div className="fd-actions">
          <button type="button" className="fd-btn fd-btn-main fd-btn-big" disabled={!!busy || working} onClick={() => void onDone(true)}>{busy === 'daily' ? <><Loader size={16} className="spin" aria-hidden /> Saving…</> : 'Save, and find more every day'}</button>
          <button type="button" className="fd-btn" disabled={!!busy || working} onClick={() => void onDone(false)}>{busy === 'finish' ? 'Saving…' : 'Save without the daily search'}</button>
        </div>
        <p className="fd-credit-line">Business data: Overture Maps Foundation, Foursquare, © OpenStreetMap contributors</p>
      </div>
    </section>
  );
}
