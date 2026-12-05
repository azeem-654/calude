/**
 * Step three: only what this project still needs, a few at a time.
 *
 * One topic per screen, three questions at most. Each says whether it is
 * required or optional; most offer "Let AI decide", which resolves to a named
 * choice the blueprint shows as "chosen for you" — so deciding nothing is a
 * real option, and never a hidden one. Optional questions can be skipped.
 *
 * The business question is the one with a shape of its own, because there are
 * five honest ways to answer it and a dropdown would hide four.
 */
import { cleanUrlPart, suggestUrlName } from '../../../services/pageAddress';
import TemplatePicker from './TemplatePicker';
import BookingSetup from './BookingSetup';
import { useMemo, useRef } from 'react';
import { Building2, Globe, Upload, PenLine, Sparkles, Check, Image as ImageIcon, UserCircle2, Loader, AlertTriangle, RefreshCcw } from 'lucide-react';
import { GROUP_TITLE, type Question } from '../../../services/projectSolutions';
import type { Attachment, IntakeState, KnownSource, Screen, WorkspaceFacts } from '../../../services/projectIntake';
import { readAttachment } from './attachments';
import { MANUAL_FIELDS, PROFILE_FIELDS, profileSource, type ProfileCheck } from './questionRules';
import { listChoices } from './contactFacts';
import { PlacesField, TradesField, tradesOf } from './ProspectFields';
import { LayoutField, ThemeField, ColourField, LogoField, BackgroundField, type LogoFieldState, type BackgroundState } from './DesignFields';
import { aiChoice } from '../../../services/projectIntake';
import { DEFAULT_THEME, KIND_OF, resolveTheme } from '../../../services/designOptions';
import { SuggestChips, useIdeas, isOpenChoice, type IdeaInputs } from './Suggest';
import type { Ideas } from '../../../services/answerIdeas';
import { pageAddressBase } from '../../../services/publishedPages';

/** The ideas for one screen, as Field reads them. */
interface ScreenIdeas { ideas: Record<string, Ideas>; busy: boolean; byAi: boolean }

/** What the design questions need beyond the answers: the logo and how to get one. */
export interface DesignHooks {
  logo: LogoFieldState;
  onFind: (url: string) => void;
  onFile: (f: File) => void;
  /** The client's name and words, for the template previews (colour comes from the theme). */
  brand: { name: string; tagline: string; heroTitle: string; heroImage?: string };
  /** Which templates to show first. */
  prefer: 'website' | 'funnel';
  /** Whether the business already has a website — then a second one is not recommended. */
  hasSite: boolean;
  /** The picture behind the first section of a page. */
  background: BackgroundState;
  onBackground: (mode: 'stock' | 'upload' | 'none') => void;
  onBackgroundFile: (f: File) => void;
  /** Whether the project builds a website or funnel — the background is only for one. */
  hasPage: boolean;
}

export default function Questions({ screen, state, ws, files, answer, onFiles, onLink, index, total, profile, onProfile, onReadProfile, design, company, booking }: {
  /** This business's own booking page (NewProject's draft), edited where "our booking page" is picked. */
  booking?: Pick<React.ComponentProps<typeof BookingSetup>, 'value' | 'onChange' | 'page'>;
  screen: Screen;
  design: DesignHooks;
  /** The business as read so far, and the two ways to change it. */
  profile: ProfileCheck;
  onProfile: (patch: Record<string, string>) => void;
  onReadProfile: () => void;
  state: IntakeState;
  ws: WorkspaceFacts;
  files: Attachment[];
  answer: (id: string, value: string | string[] | null, source?: KnownSource) => void;
  /** The business's name as the wizard knows it — the booking page is titled and addressed with it. */
  company?: string;
  onFiles: (atts: Attachment[]) => void;
  onLink: (url: string) => void;
  index: number;
  total: number;
}) {
  /*
   * "Let AI decide" for the whole screen, not only per question.
   *
   * A design screen is three or four decisions somebody may not want to make
   * at all; answering each with the same button is a chore. Only questions
   * still open are filled, so pressing it never overrides a choice already
   * made on this screen.
   */
  const open = screen.questions.filter(q => !state.known[q.id] && aiChoice(q) !== null && aiChoice(q) !== 'detect');
  /* What the suggestions are for: the request, the business as read, and the
     answers so far — so "who it is for" is offered patients of a med spa, not
     Amazon sellers. */
  const said = (id: string) => { const v = state.known[id]?.value; return Array.isArray(v) ? v.join('; ') : String(v ?? ''); };
  const inputs: IdeaInputs = {
    prompt: state.prompt,
    business: {
      companyName: company || String(profile.draft?.companyName ?? ''),
      description: String(profile.draft?.description ?? '') || said('bizWhat') || ws.workspace?.description || '',
      website: said('website') || String(profile.draft?.website ?? ''),
      locations: String(profile.draft?.locations ?? ''),
    },
    answers: Object.fromEntries(Object.keys(state.known).map(id => [id, said(id)])),
  };
  const ideas = useIdeas(screen.questions, inputs);
  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#64748b', letterSpacing: '0.05em' }}>
            QUESTIONS {index + 1} OF {total}
          </span>
          <h2 className="wz-title" style={{ marginTop: 4 }}>{GROUP_TITLE[screen.group]}</h2>
        </div>
        {open.length > 1 && (
          <button type="button" className="np-opt" data-ai="1" onClick={() => open.forEach(q => answer(q.id, aiChoice(q), 'default'))}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkles size={13} /> Let AI decide all of these</span>
          </button>
        )}
      </div>
      {screen.questions.map(q => (
        <Field key={q.id} q={q} state={state} ws={ws} files={files} answer={answer} onFiles={onFiles} onLink={onLink} design={design} company={company} ideas={ideas} reading={profile.reading} booking={booking} />
      ))}
      {screen.questions.some(q => q.id === 'business') && (
        <ProfileFound state={state} files={files} profile={profile} onProfile={onProfile} onRead={onReadProfile} />
      )}
      {/* The logo the website gave, the moment it is found — approved here
          rather than only on the logo screen several screens later. */}
      {screen.questions.some(q => q.id === 'business') && design.logo.logo.dataUrl && design.logo.logo.from && (
        <div className="np-q">
          <div className="np-q-head">
            <span style={{ fontSize: 17, fontWeight: 750, color: '#17191c' }}>Your logo</span>
            <span className="np-need" data-need="optional">FOUND ON {design.logo.logo.from.toUpperCase()}</span>
          </div>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="np-logo-well" data-big="1"><img src={design.logo.logo.dataUrl} alt="Logo found on the website" /></span>
            <span style={{ display: 'grid', gap: 8, flex: '1 1 200px' }}>
              <span style={{ fontSize: 13, color: '#6b7280', lineHeight: 1.5 }}>Is this your logo? It goes on the posts, pages and emails this business workspace makes.</span>
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="np-use-logo" aria-pressed={state.known.logo?.source === 'you' && state.known.logo.value === 'site'}
                  onClick={() => answer('logo', 'site', 'you')}>
                  <Check size={15} /> {state.known.logo?.source === 'you' && state.known.logo.value === 'site' ? 'Using this logo' : 'Yes, use this logo'}
                </button>
                <button type="button" className="np-skip" onClick={() => answer('logo', null)}>Not this one — I’ll choose later</button>
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * What was read about the business, right under where it was given.
 *
 * The site is read here, the moment its address is in, rather than during the
 * build — so a reading that came back without a name, or could not open the
 * page at all, is answered on this screen with a field to type into, instead
 * of stopping the build at 35% with nowhere to put the answer.
 */
function ProfileFound({ state, files, profile, onProfile, onRead }: {
  state: IntakeState; files: Attachment[]; profile: ProfileCheck;
  onProfile: (patch: Record<string, string>) => void; onRead: () => void;
}) {
  const business = String(state.known.business?.value ?? '');
  if (business !== 'website' && business !== 'upload') return null;
  const source = profileSource(state, files);
  if (!source) return null;
  const what = business === 'website' ? 'the website' : 'the profile';
  const fresh = profile.readFor === source && !!profile.draft;

  if (profile.reading) {
    return (
      <div className="np-q" role="status" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, display: 'flex' }}>
        <Loader size={16} className="spin" color="#5b46e5" />
        <span style={{ fontSize: 14, color: '#334155' }}>Reading {what} — this takes a few seconds…</span>
      </div>
    );
  }
  if (!fresh) {
    return (
      <div className="np-q" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {profile.error && (
          <span style={{ display: 'flex', gap: 7, alignItems: 'flex-start', fontSize: 13, color: '#9a3412', flex: '1 1 260px' }}>
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} /> {profile.error}
          </span>
        )}
        <button type="button" className="np-tool" onClick={onRead}>
          <RefreshCcw size={14} /> {profile.error ? 'Try again' : `Read ${what} now`}
        </button>
        {profile.error && (
          <button type="button" className="np-skip" onClick={() => onProfile({ companyName: '', description: '' })}>
            Type it in instead
          </button>
        )}
      </div>
    );
  }
  const draft = profile.draft ?? {};
  const missing = PROFILE_FIELDS.filter(f => f.need && !String(draft[f.id] ?? '').trim());
  return (
    <div className="np-q">
      <div className="np-q-head">
        <span style={{ fontSize: 17, fontWeight: 750, color: '#17191c' }}>What I found</span>
        <span className="np-need" data-need={missing.length ? 'required' : 'optional'}>
          {missing.length ? `${missing.length} TO ADD` : 'LOOKS COMPLETE'}
        </span>
      </div>
      <p style={{ margin: '-4px 0 0', fontSize: 13, color: '#6b7280', lineHeight: 1.55 }}>
        {missing.length
          ? `${what.charAt(0).toUpperCase()}${what.slice(1)} did not say everything. Fill in what is missing — every post and email is written from this.`
          : 'Check it reads right — every post and email is written from this. Change anything that is off.'}
      </p>
      <div style={{ display: 'grid', gap: 10 }}>
        {PROFILE_FIELDS.map(f => {
          const v = String(draft[f.id] ?? '');
          const gap = f.need && !v.trim();
          return (
            <label key={f.id} style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700, color: gap ? '#b45309' : '#475569' }}>
              <span>{f.label}{gap ? ' — needed' : ''}</span>
              {f.id === 'description'
                ? <textarea className="np-input" rows={2} value={v} placeholder={f.placeholder}
                    onChange={e => onProfile({ [f.id]: e.target.value })} style={gap ? { borderColor: '#f59e0b' } : undefined} />
                : <input className="np-input" value={v} placeholder={f.placeholder}
                    onChange={e => onProfile({ [f.id]: e.target.value })} style={gap ? { borderColor: '#f59e0b' } : undefined} />}
            </label>
          );
        })}
      </div>
    </div>
  );
}

function Field({ q, state, ws, files, answer, onFiles, onLink, design, company, ideas, reading, booking }: {
  q: Question; state: IntakeState; ws: WorkspaceFacts; files: Attachment[];
  booking?: Pick<React.ComponentProps<typeof BookingSetup>, 'value' | 'onChange' | 'page'>;
  /** The business's site or profile is being read right now (shown beside the website's tag). */
  reading?: boolean;
  design: DesignHooks; company?: string; ideas: ScreenIdeas;
  answer: (id: string, value: string | string[] | null, source?: KnownSource) => void;
  onFiles: (atts: Attachment[]) => void;
  onLink: (url: string) => void;
}) {
  const known = state.known[q.id];
  const val = known?.value;
  const vals = Array.isArray(val) ? val : val ? [val] : [];
  const byAi = known?.source === 'default';
  const aiValue = q.aiDecides;
  const picker = useRef<HTMLInputElement>(null);

  const head = (
    <div className="np-q-head">
      <span style={{ fontSize: 17, fontWeight: 750, color: '#17191c', letterSpacing: '-0.01em' }}>{q.prompt}</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {/* Right beside the tag, where the address was typed (owner, 2026-11-12) —
            the reading's own panel is further down and was missed. */}
        {q.id === 'website' && reading && (
          <span className="np-site-state" role="status"><Loader size={13} className="spin" /> Reading the website…</span>
        )}
        <span className="np-need" data-need={q.need}>{q.need === 'required' ? 'NEEDED' : 'OPTIONAL'}</span>
      </span>
    </div>
  );
  const help = q.help ? <p style={{ margin: '-4px 0 0', fontSize: 13, color: '#6b7280', lineHeight: 1.55 }}>{q.help}</p> : null;
  const aiButton = aiValue !== undefined && aiValue !== 'detect' ? (
    <button type="button" className="np-opt" data-ai="1" aria-pressed={byAi}
      onClick={() => answer(q.id, byAi ? null : aiValue, 'default')}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkles size={13} /> Let AI decide</span>
    </button>
  ) : aiValue === 'detect' ? (
    <button type="button" className="np-opt" data-ai="1" aria-pressed={vals[0] === 'detect'}
      onClick={() => answer(q.id, vals[0] === 'detect' ? null : 'detect', 'default')}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkles size={13} /> Let AI work it out</span>
    </button>
  ) : null;
  const idea = ideas.ideas[q.id];
  /* Suggested answers for a typed question; picking one is the customer's
     answer, "Let AI decide" is the AI's — said as "chosen for you". */
  const chips = (idea || (ideas.busy && q.type === 'text')) && !isOpenChoice(q) ? (
    <SuggestChips id={q.id} value={Array.isArray(val) ? val.join('; ') : String(val ?? '')} ideas={idea} busy={ideas.busy} fromAi={ideas.byAi}
      onChange={(v, decided) => answer(q.id, v.trim() ? v : null, decided ? 'default' : 'you')} />
  ) : null;
  const skipped = known?.note === 'skipped';
  const skip = q.need !== 'optional' ? null : skipped ? (
    <span style={{ fontSize: 12.5, color: '#6b7280' }}>Skipped{aiValue !== undefined ? ' — AI Autopilot will choose' : ''}.</span>
  ) : !vals.length ? (
    <button type="button" className="np-skip" onClick={() => answer(q.id, q.type === 'multi' ? [] : '', 'you')}>Skip for now</button>
  ) : null;

  /* ── The business ── */
  if (q.type === 'business') {
    const opts: { value: string; label: string; hint: string; icon: typeof Globe }[] = [
      ...ws.portfolios.map(p => ({ value: `existing:${p.id}`, label: p.name, hint: 'Already in Protected Central', icon: Building2 })),
      ...(ws.workspace?.companyName ? [{ value: 'workspace', label: `My ${ws.workspace.companyName} profile`, hint: 'From your account setup', icon: UserCircle2 }] : []),
    ];
    /* New sources look like actions, not like the businesses above (np-src). */
    const sources: { value: 'website' | 'upload' | 'manual'; label: string; hint: string; icon: typeof Globe }[] = [
      { value: 'website', label: 'Read my website', hint: 'AI Autopilot reads it now', icon: Globe },
      { value: 'upload', label: 'Upload a company profile', hint: 'A PDF, brochure or document', icon: Upload },
      { value: 'manual', label: 'Type it in', hint: 'Three short lines', icon: PenLine },
    ];
    const docs = files.filter(f => f.kind === 'pdf' || f.kind === 'text');
    return (
      <div className="np-q">
        {head}{help}
        {opts.length > 0 && <span className="np-src-group">ALREADY IN PROTECTED CENTRAL</span>}
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))' }}>
          {opts.map(o => {
            const on = vals[0] === o.value;
            return (
              <button key={o.value} type="button" className="np-sol" aria-pressed={on} onClick={() => answer(q.id, o.value, 'you')}>
                <span className="np-sol-icon"><o.icon size={16} /></span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: '#17191c' }}>{o.label}</span>
                  <span style={{ display: 'block', fontSize: 12, color: '#6b7280', marginTop: 2 }}>{o.hint}</span>
                </span>
                {on && <Check size={15} color="#5b46e5" style={{ marginLeft: 'auto', flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>
        <span className="np-src-group">{opts.length ? 'OR ADD IT A NEW WAY' : 'HOW SHOULD AI AUTOPILOT LEARN ABOUT THE BUSINESS?'}</span>
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))' }}>
          {sources.map(o => {
            const on = vals[0] === o.value;
            return (
              <button key={o.value} type="button" className="np-src" data-kind={o.value} aria-pressed={on} onClick={() => answer(q.id, o.value, 'you')}>
                <span className="np-src-icon"><o.icon size={16} /></span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 750, color: '#17191c' }}>{o.label}</span>
                  <span style={{ display: 'block', fontSize: 12, color: '#475569', marginTop: 2 }}>{o.hint}</span>
                </span>
                {on && <Check size={15} style={{ marginLeft: 'auto', flexShrink: 0, color: 'var(--src-on)' }} />}
              </button>
            );
          })}
        </div>
        {vals[0] === 'upload' && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="np-tool" onClick={() => picker.current?.click()}><Upload size={14} /> Choose a file</button>
            <input ref={picker} type="file" hidden accept="application/pdf,.pdf,.txt,.md"
              onChange={async e => {
                const f = e.target.files?.[0]; e.target.value = '';
                if (!f) return;
                const r = await readAttachment(f);
                if (r.ok) onFiles([r.att]);
              }} />
            <span style={{ fontSize: 12.5, color: docs.length ? '#0f7b3d' : '#6b7280' }}>
              {docs.length ? `Using ${docs.map(d => d.name).join(', ')}` : 'PDF or text, up to 3 MB'}
            </span>
          </div>
        )}
        {vals[0] === 'manual' && (
          <div style={{ display: 'grid', gap: 10 }}>
            {MANUAL_FIELDS.map(f => (
              <label key={f.id} style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#475569' }}>
                {f.label}
                <input className="np-input" value={String(state.known[f.id]?.value ?? '')} placeholder={f.placeholder}
                  onChange={e => answer(f.id, e.target.value, 'you')} />
              </label>
            ))}
          </div>
        )}
      </div>
    );
  }

  /* ── Design ── */
  const said = (id: string) => { const v = state.known[id]?.value; return String(Array.isArray(v) ? v[0] ?? '' : v ?? ''); };
  const palette = resolveTheme(said('theme') || DEFAULT_THEME, said('brandColor'), said('designStyle'));
  const logoShown = said('logo') === 'none' ? '' : design.logo.logo.dataUrl;
  if (q.type === 'layout') {
    return (
      <div className="np-q">
        {head}{help}
        <LayoutField kind={KIND_OF[q.id] ?? 'social'} value={vals[0] ?? ''} byAi={byAi} aiValue={String(aiValue ?? '')}
          onPick={v => answer(q.id, v, 'you')} onAi={() => answer(q.id, byAi ? null : aiValue ?? null, 'default')}
          palette={palette} logo={logoShown} />
        {skip}
      </div>
    );
  }
  if (q.type === 'template') {
    return (
      <div className="np-q">
        {head}{help}
        <TemplatePicker value={vals[0] ?? ''} prefer={design.prefer} hasSite={design.hasSite} website={said('website')}
          brand={{ name: design.brand.name || 'Your business', color: palette.accent, tagline: design.brand.tagline, heroTitle: design.brand.heroTitle, heroImage: design.brand.heroImage }}
          onPick={v => answer(q.id, v, v === 'ai' ? 'default' : 'you')} />
      </div>
    );
  }
  if (q.type === 'theme') {
    return (
      <>
      <div className="np-q">
        {head}{help}
        <ThemeField value={vals[0] ?? ''} byAi={byAi} brandColor={said('brandColor')} words={said('designStyle')}
          onPick={v => answer(q.id, v, 'you')} onAi={() => answer(q.id, byAi ? null : aiValue ?? null, 'default')} />
      </div>
      {/* Its own block: the picture is a separate choice from the colours, already made (a photo for the trade) until changed. */}
      {design.hasPage && <div className="np-q">
        <BackgroundField st={design.background} palette={palette} name={design.brand.name} headline={design.brand.heroTitle}
          onMode={design.onBackground} onFile={design.onBackgroundFile} />
      </div>}
      </>
    );
  }
  if (q.type === 'logo') {
    return (
      <div className="np-q">
        {head}{help}
        <LogoField value={vals[0] ?? ''} byAi={byAi} st={design.logo}
          chosen={known?.source === 'you' && (vals[0] === 'site' || vals[0] === 'upload' || vals[0] === 'on')}
          onUse={() => answer(q.id, design.logo.logo.from ? 'site' : 'upload', 'you')}
          onFind={url => { answer(q.id, 'site', 'you'); design.onFind(url); }}
          onFile={f => { answer(q.id, 'upload', 'you'); design.onFile(f); }}
          onNone={() => answer(q.id, 'none', 'you')}
          onAi={() => answer(q.id, byAi ? null : 'auto', 'default')} />
      </div>
    );
  }
  if (q.id === 'urlName') {
    /* Filled with a suggestion from the business name, so most people only
       look and move on; what they type is cleaned as they type it. */
    const suggested = suggestUrlName(company ?? '');
    const shown = String(val ?? '') || suggested;
    return (
      <div className="np-q">
        {head}{help}
        <input className="np-input" data-field="urlName" value={shown} placeholder={q.placeholder} maxLength={30}
          onChange={e => answer(q.id, cleanUrlPart(e.target.value.replace(/\s+/g, '-')) || null, 'you')} />
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: '#64748b' }}>
          Your pages: <b>{pageAddressBase()}{shown || 'your-business'}/…</b> — for example {pageAddressBase()}{shown || 'your-business'}/free-quote
        </p>
      </div>
    );
  }
  if (q.id === 'brandColor') {
    return (
      <div className="np-q">
        {head}{help}
        <ColourField value={String(val ?? '')} placeholder={q.placeholder} onChange={v => answer(q.id, v, 'you')} />
        {skip}
      </div>
    );
  }

  /* ── Style examples ── */
  if (q.type === 'inspiration') {
    const imgs = files.filter(f => f.kind === 'image');
    return (
      <div className="np-q">
        {head}{help}
        <div className="np-opts">
          <button type="button" className="np-opt" onClick={() => picker.current?.click()}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><ImageIcon size={13} /> Upload examples</span>
            <small>Images, a design, a brand guide</small>
          </button>
          <input ref={picker} type="file" hidden multiple accept="image/*,application/pdf"
            onChange={async e => {
              const list = [...(e.target.files ?? [])]; e.target.value = '';
              const out: Attachment[] = [];
              for (const f of list.slice(0, 6)) { const r = await readAttachment(f); if (r.ok) out.push(r.att); }
              if (out.length) { onFiles(out); answer(q.id, 'attached', 'you'); }
            }} />
          <button type="button" className="np-opt" data-ai="1" aria-pressed={vals[0] === 'ai'} onClick={() => answer(q.id, 'ai', 'default')}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkles size={13} /> Skip — let AI decide</span>
            <small>From your brand, industry and audience</small>
          </button>
        </div>
        <input className="np-input" placeholder="…or paste a link to a post or site you like"
          onKeyDown={e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const u = (e.target as HTMLInputElement).value.trim();
            if (!u) return;
            onLink(/^https?:\/\//.test(u) ? u : `https://${u}`);
            answer(q.id, 'link', 'you');
            (e.target as HTMLInputElement).value = '';
          }} aria-label="Link to an example" />
        {(imgs.length > 0 || vals[0] === 'link') && (
          <span style={{ fontSize: 12.5, color: '#0f7b3d' }}>
            {vals[0] === 'link' ? 'Link added as a reference. ' : ''}{imgs.length ? `${imgs.length} example image${imgs.length === 1 ? '' : 's'} attached.` : ''}
          </span>
        )}
      </div>
    );
  }

  /* ── The daily prospect finder: who, where, and a live look ── */
  if (q.id === 'prospectTrades') {
    return (
      <div className="np-q">
        {head}{help}
        <TradesField value={vals[0] ?? ''} onChange={v => answer(q.id, v || null, 'you')} placeholder={idea?.placeholder.replace(/^e\.g\.\s*/, 'Add a kind of business — e.g. ')}
          onPlace={p => { if (!String(state.known.prospectPlaces?.value ?? '').trim()) answer('prospectPlaces', p, 'you'); }} />
        {chips}
      </div>
    );
  }
  if (q.id === 'prospectPlaces') {
    const trades = tradesOf(String(state.known.prospectTrades?.value ?? ''));
    return (
      <div className="np-q">
        {head}{help}
        <PlacesField value={vals[0] ?? ''} trades={trades} sample={false} onChange={v => answer(q.id, v || null, 'you')} />
        {chips}
      </div>
    );
  }

  /* ── A contact list ── */
  if (q.id === 'contactList') {
    return (
      <div className="np-q">
        {head}{help}
        <ListPicker value={vals[0] ?? ''} onPick={v => answer(q.id, v, 'you')} />
      </div>
    );
  }

  /* ── Choices ── */
  if (q.type === 'single' || q.type === 'multi') {
    const toggle = (v: string) => {
      if (q.type === 'single') { answer(q.id, vals[0] === v && !byAi ? null : v, 'you'); return; }
      const base = byAi ? [] : vals;
      const next = base.includes(v) ? base.filter(x => x !== v) : [...base.filter(x => x !== 'none' || v === 'none'), v].filter(x => v === 'none' ? x === 'none' : x !== 'none');
      answer(q.id, next.length ? next : null, 'you');
    };
    return (
      <div className="np-q">
        {head}{help}
        <div className="np-opts">
          {(q.options ?? []).map(o => {
            const on = vals.includes(o.value);
            /* The daily finder is the one answer that makes the project find
               its own customers; it is drawn as the lead option. */
            const hero = q.id === 'contactSource' && o.value === 'find';
            const suggested = !hero && !on && (Array.isArray(aiValue) ? aiValue.includes(o.value) : aiValue === o.value);
            return (
              <button key={o.value} type="button" className={hero ? 'np-opt np-opt-hero' : 'np-opt'} aria-pressed={on} onClick={() => toggle(o.value)}>
                {hero && <span className="np-hero-badge"><Sparkles size={11} /> Total automation · Recommended</span>}
                <span>{o.label}{byAi && on ? ' ✦' : ''}</span>
                {o.hint && <small>{o.hint}</small>}
                {suggested && <small className="np-suggested">✦ Suggested</small>}
              </button>
            );
          })}
          {aiButton ?? (idea && (
            /* No fixed default for this one: the AI (or the request's own words) picks, and says why. */
            <button type="button" className="np-opt" data-ai="1" aria-pressed={byAi}
              onClick={() => {
                if (byAi) { answer(q.id, null); return; }
                let values = idea.pick.map(l => (q.options ?? []).find(o => o.label === l)?.value).filter((v): v is string => !!v);
                /* Never a dead end: "a contact list I have" with no lists in the workspace becomes "already in Protected Central". */
                if (q.id === 'contactSource' && values[0] === 'list' && !listChoices().lists.length) values = ['crm'];
                if (values.length) answer(q.id, q.type === 'multi' ? values : values[0], 'default');
              }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkles size={13} /> Let AI decide</span>
            </button>
          ))}
        </div>
        {byAi && idea && !aiButton && idea.why && <span className="np-suggest-why"><b>Why:</b> {idea.why}</span>}
        {byAi && <span style={{ fontSize: 12, color: '#5b46e5' }}>✦ chosen for you — press any option to change it</span>}
        {q.id === 'emailStyle' && <EmailStyleExample style={String(vals[0] ?? aiValue ?? 'researched')} company={company} offer={said('offer')} />}
        {/* Our booking page, shown and set up the moment it is picked — not on another screen later. */}
        {((q.id === 'booking' && vals[0] === 'page') || (q.id === 'calendar' && vals[0] === 'pc')) && <BookingSetup business={company} website={design.logo.website} {...booking} />}
        {skip}
      </div>
    );
  }

  /* ── Words ── */
  return (
    <div className="np-q">
      {head}{help}
      <input className="np-input" inputMode={q.type === 'number' ? 'numeric' : undefined} data-field={`project.${q.id}`}
        value={byAi && !chips ? '' : String(val ?? '')} placeholder={idea?.placeholder || q.placeholder}
        onChange={e => answer(q.id, e.target.value, 'you')} aria-label={q.prompt} />
      {chips}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {aiButton && !chips && <div className="np-opts">{aiButton}</div>}
        {skip}
      </div>
    </div>
  );
}

/**
 * The workspace's hand-picked lists, one press each.
 *
 * Says how many on each have an email address — a list of forty businesses
 * with six addresses is a project that writes to six — and whether they are
 * strangers, because that changes how Autopilot sends to them: a few at a
 * time, each batch waiting for the customer.
 */
function ListPicker({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const { lists, smart } = useMemo(() => listChoices(), []);
  const picked = lists.find(l => l.id === value);
  if (!lists.length) {
    return (
      <div style={{ display: 'grid', gap: 8 }}>
        <span style={{ fontSize: 13.5, color: '#9a3412', lineHeight: 1.55 }}>
          You have no hand-picked contact lists yet{smart ? ` (${smart} smart list${smart === 1 ? '' : 's'}, which a business workspace cannot follow)` : ''}.
          Fill one in Prospecting or make one in Contacts, then come back — or choose another answer above.
        </span>
        <a href="/prospecting" target="_blank" rel="noopener noreferrer" className="np-tool" style={{ justifySelf: 'start', textDecoration: 'none' }}>Open Prospecting</a>
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className="np-opts" role="radiogroup" aria-label="Contact lists" data-field="project.contactList">
        {lists.map(l => (
          <button key={l.id} type="button" role="radio" className="np-opt" aria-pressed={l.id === value} aria-checked={l.id === value}
            data-list={l.id} onClick={() => onPick(l.id)}>
            <span>{l.name}</span>
            <small>{l.count} {l.count === 1 ? 'contact' : 'contacts'} · {l.withEmail} with an email{l.cold ? ' · strangers' : ''}</small>
          </button>
        ))}
      </div>
      {picked?.cold && (
        <span style={{ fontSize: 12.5, color: '#92400e', lineHeight: 1.55 }}>
          Nobody on “{picked.name}” asked to hear from you, so AI Autopilot treats them as cold: it starts them a
          few at a time, and every batch waits for you to approve it — whatever the business workspace&rsquo;s other settings say.
        </span>
      )}
      {picked && picked.withEmail === 0 && (
        <span style={{ fontSize: 12.5, color: '#9a3412', lineHeight: 1.55 }}>
          Nobody on this list has an email address yet, so there is nobody to write to. In Prospecting,
          “Look up email addresses” reads each business&rsquo;s own website for one.
        </span>
      )}
      {smart > 0 && (
        <span style={{ fontSize: 12, color: '#6b7280' }}>
          {smart} smart list{smart === 1 ? ' is' : 's are'} not shown — {smart === 1 ? 'it is' : 'they are'} worked out in your browser, and AI Autopilot runs on the server.
        </span>
      )}
    </div>
  );
}

/**
 * What an email in the chosen style looks like. The researched one is an
 * illustration (a made-up dental practice) and is labelled so: the real
 * opening is written for each business from its own website when the email
 * is sent, and left out when the site says nothing specific.
 */
function EmailStyleExample({ style, company, offer }: { style: string; company?: string; offer: string }) {
  const me = company || 'Your business';
  const what = offer ? offer.charAt(0).toLowerCase() + offer.slice(1) : 'a free 20-minute review';
  const parts = style === 'researched'
    ? [
      { tag: 'Their business', text: 'I saw on your site that Brightsmile opened a second practice in Hove this spring and now offers Invisalign — congratulations on the growth.' },
      { tag: 'Their challenge', text: 'Practices that add a location often find the new chairs fill slower than the first ones did, especially for higher-value treatments.' },
      { tag: 'Your offer', text: `That is exactly what ${me} helps with. Would ${what} be useful? You can pick a time here: {{bookingLink}}` },
    ]
    : style === 'value'
      ? [
        { tag: 'A useful tip', text: 'One thing that works for practices like yours: a short reminder two days before, with a one-tap reschedule link, cuts no-shows noticeably.' },
        { tag: 'Your offer', text: `${me} sets this up for you. Would ${what} be useful? {{bookingLink}}` },
      ]
      : [{ tag: 'Same for everyone', text: `I’m writing from ${me}. We help businesses like {{company}} get more bookings. Would ${what} be useful? {{bookingLink}}` }];
  return (
    <div className="np-email-ex" aria-label="Example email">
      <span className="np-email-ex-head">EXAMPLE{style === 'researched' ? ' — each one is written from that business’s own website when it is sent' : ''}</span>
      <p style={{ margin: 0 }}>Hi Sarah,</p>
      {parts.map(p => (
        <p key={p.tag} style={{ margin: 0 }}><mark>{p.tag}</mark> {p.text}</p>
      ))}
      {style === 'researched' && (
        <span style={{ fontSize: 11.5, color: '#6b7280', lineHeight: 1.5 }}>
          Read from their website only — never social media, never guessed. When a site says nothing specific, those two lines are left out and the email reads as written.
        </span>
      )}
    </div>
  );
}
