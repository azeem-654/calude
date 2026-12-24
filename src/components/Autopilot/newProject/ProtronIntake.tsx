/**
 * The first screens of a new business workspace, with Protron.
 *
 *   name       "Create a new business workspace": the company name and its
 *              website — read at once, the spinner beside the box — or, with
 *              no website, what the business does (owner's brief 2026-11-12)
 *   solutions  Start with a ready-made solution — any number, combined, with
 *              the customer's own instructions and "Ask Protron to recommend"
 *   talk       a short interview, one question at a time, each skippable —
 *              typed, or spoken live (services/protron/live.ts): speech in,
 *              speech out, interruptible, with captions
 *   prompt     the smart optimized prompt Protron wrote: edit it, add to it,
 *              write it again, or approve it
 *
 * Approving hands the prompt and the chosen solutions to the wizard's own
 * Understand step (NewProject.tsx `approveInstruction`) — the same path a
 * typed request takes. The logic is in services/protron/intake.ts; this file
 * holds the screens and the state between them (`useProtronIntake`), which the
 * wizard owns so its footer button can drive the steps.
 *
 * The interview is drawn as a chat (the owner's reference, 2026-11-12): a
 * slowly drifting lavender-to-blue ground, Protron's turns as frosted cards,
 * the customer's as gradient pills, and a composer card with the quick
 * answers above the box. The ground only moves under
 * `prefers-reduced-motion: no-preference`.
 *
 * "I'd rather describe it myself" leads to the original box (Describe.tsx),
 * which is unchanged.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Megaphone, Search, Mail, TrendingUp, RefreshCcw, PenLine, Workflow, Rocket, Repeat, Wand2,
  Sparkles, Check, Loader, RotateCcw, Plus, ChevronDown, ChevronUp, Info, SkipForward,
  Mic, ArrowRight, Square, Globe, AlertTriangle, AudioLines, X,
} from 'lucide-react';
import ProtronAvatar from '../../Protron/ProtronAvatar';
import { readFacts } from '../../../services/protron/facts';
import { solutionByKey } from '../../../services/projectSolutions';
import { readPortfolioFromUrl } from '../../../services/projects';
import { LiveVoice, liveSupported, type LiveState } from '../../../services/protron/live';
import { featureReady } from '../../../services/features';
import ThinkingLines from '../../Protron/ThinkingLines';
import VoiceBars from '../voice/VoiceBars';
import { useVoiceInput, defaultLocale } from '../voice/useVoiceInput';
import {
  START_CARDS, MORE_SOLUTIONS, EMPTY_BRIEF, YEAR_KEYS, chosenKeys, chosenLabels, nextStep, recommendCards, writeInstruction, siteAddress,
  openingMessage, finishedMessage, MAX_INSTRUCTION, type Brief, type IntakeMode, type SiteRead,
} from '../../../services/protron/intake';

/* Talking live (real-time speech) is in the incubator — on the testing site
   only (docs/INCUBATOR.md). On live the chat is typed or a recorded voice message. */
const LIVE_TALK = featureReady('protron-live');

/** A website address in what they typed ("it's acme.com"), or ''. */
function siteIn(text: string): string {
  const w = text.split(/\s+/).map(x => x.replace(/^[(<]+|[,;:.!?)>]+$/g, '')).find(x => /\.[a-z]{2,}(\/|$)/i.test(x) && !/@/.test(x));
  return w ? siteAddress(w) : '';
}

export type IntroStep = 'name' | 'solutions' | 'talk' | 'prompt' | 'manual';

const CARD_ICON: Record<string, typeof Search> = {
  social: Megaphone, leads: Search, outreach: Mail, crm: TrendingUp, followup: Repeat,
  content: PenLine, process: Workflow, campaigns: Rocket, reactivation: RefreshCcw, custom: Wand2,
};

export interface SiteState { status: 'idle' | 'reading' | 'done' | 'error'; url: string; error?: string }

export function useProtronIntake(initialCompany: string, start: IntroStep, mode: IntakeMode = 'standard') {
  const [step, setStepState] = useState<IntroStep>(start);
  /* A business name already given — at sign-up, on the workspace, in
     Settings, or to Protron — is not asked for again (the owner's brief).
     The 12-month plan starts with the year's solutions chosen. */
  const [brief, setBriefState] = useState<Brief>(() => ({ ...EMPTY_BRIEF, mode, more: mode === 'year' ? [...YEAR_KEYS] : [], company: initialCompany || readFacts().businessName }));
  const ref = useRef(brief);
  const setBrief = useCallback((b: Brief) => { ref.current = b; setBriefState(b); }, []);
  const [busy, setBusy] = useState<'' | 'asking' | 'writing' | 'recommending'>('');
  /* What is really happening before the AI is asked (reading their website) — shown first among the thinking lines. */
  const [doing, setDoing] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [recs, setRecs] = useState<{ key: string; why: string }[]>([]);
  /* Each suggestion is made once. The live check of 2026-11-18 saw "Protron
     suggests adding Social Media Growth" under every question, included or
     turned down: every turn re-matched the same words. */
  const offered = useRef(new Set<string>());
  const [cardWhy, setCardWhy] = useState('');
  const [instruction, setInstruction] = useState('');
  const [talkDone, setTalkDone] = useState(false);
  /* Protron's reply as it is being written (streamed, intake.ts partialReply). */
  const [streaming, setStreaming] = useState('');

  /* ── The website, read the moment its address is in ── */
  const [site, setSite] = useState<SiteState>({ status: 'idle', url: '' });
  const reading = useRef<{ url: string; p: Promise<{ site: SiteRead | null; error: string }> } | null>(null);
  const readWebsite = useCallback((raw: string): Promise<{ site: SiteRead | null; error: string }> => {
    const url = siteAddress(raw);
    if (!url) return Promise.resolve({ site: null, error: 'That is not a website address.' });
    if (reading.current?.url === url) return reading.current.p;
    setSite({ status: 'reading', url });
    const p = readPortfolioFromUrl(url).then(r => {
      if (reading.current?.url !== url) return { site: null, error: 'superseded' };
      const prof = (r.success ? r.profile : null) as Record<string, string> | null | undefined;
      if (prof) {
        const read: SiteRead = { description: prof.description || '', audience: prof.audience || '', offer: prof.offer || '', industry: prof.industry || '', locations: prof.locations || '' };
        setBrief({ ...ref.current, site: read, company: ref.current.company.trim() || prof.companyName || '' });
        setSite({ status: 'done', url });
        return { site: read, error: '' };
      }
      const error = String(r.error || 'The site could not be read.');
      setBrief({ ...ref.current, site: null });
      setSite({ status: 'error', url, error });
      return { site: null, error };
    });
    reading.current = { url, p };
    return p;
  }, [setBrief]);

  /* `join`: a live caption from the same side as the last line continues it —
     a pause split one spoken answer into fragments ("And.") that then read
     as answers of their own. */
  const appendTalk = useCallback((role: 'protron' | 'user', text: string, join = false) => {
    const t = text.trim();
    if (!t) return;
    const talk = ref.current.talk;
    const last = talk[talk.length - 1];
    if (join && last?.role === role) {
      setBrief({ ...ref.current, talk: [...talk.slice(0, -1), { role, text: `${last.text} ${t}`.slice(0, 1800) }] });
      return;
    }
    setBrief({ ...ref.current, talk: [...talk, { role, text: t.slice(0, 1200) }] });
  }, [setBrief]);

  const askNext = useCallback(async (b: Brief) => {
    setBusy('asking');
    setStreaming('');
    const r = await nextStep(b, t => setStreaming(t));
    setBusy('');
    setStreaming('');
    setDoing([]);
    /* What they said in the chat fills the brief — never a guess (intake.ts `facts`). */
    const f = r.facts;
    const cur = ref.current;
    const upd: Partial<Brief> = {};
    /* A different name is a correction ("actually it's for …"): the model is
       told to report one only when the customer said so, and the side pane
       follows at once (owner, 2026-11-15). Website likewise, read afresh. */
    if (f.company && f.company.trim().toLowerCase() !== cur.company.trim().toLowerCase()) upd.company = f.company;
    if (f.website && siteAddress(f.website) !== siteAddress(cur.website)) { upd.website = f.website; if (cur.website.trim()) upd.site = null; }
    if (f.nature && !(cur.nature ?? '').trim()) upd.nature = f.nature;
    if (f.place && !(cur.place ?? '').trim()) upd.place = f.place;
    if (Object.keys(upd).length) setBrief({ ...cur, ...upd });
    if (upd.website && (!cur.site || upd.site === null)) void readWebsite(upd.website);
    setNote(r.offline ? (r.error ? (/standard questions/i.test(r.error) ? r.error : `${r.error} — asking the standard questions instead.`) : 'The AI is not answering, so I am asking the standard questions.') : '');
    const chosenNow = new Set(chosenKeys({ ...cur, ...upd }));
    const fresh = r.recommend.filter(x => !offered.current.has(x.key) && !chosenNow.has(x.key));
    fresh.forEach(x => offered.current.add(x.key));
    if (fresh.length) setRecs(prev => [...prev, ...fresh.filter(x => !prev.some(p => p.key === x.key))]);
    if (r.done || !r.ask) {
      setTalkDone(true);
      /* Always said, in the chat itself: the interview is over and which button is next. */
      setBrief({ ...ref.current, talk: [...ref.current.talk, { role: 'protron', text: finishedMessage(r.ask) }] });
      return;
    }
    setBrief({ ...ref.current, talk: [...ref.current.talk, { role: 'protron', text: r.ask, quick: r.quick, ...(r.fq ? { fq: r.fq } : {}) }] });
  }, [setBrief, readWebsite]);

  /* ── Talking live ── */
  const live = useRef<LiveVoice | null>(null);
  const [liveState, setLiveState] = useState<LiveState>('idle');
  const [liveMsg, setLiveMsg] = useState('');
  const [partial, setPartial] = useState<{ role: 'you' | 'protron'; text: string } | null>(null);
  const [who, setWho] = useState<{ who: 'you' | 'protron' | 'none'; level: number }>({ who: 'none', level: 0 });

  const stopLive = useCallback(() => { live.current?.stop(); live.current = null; setPartial(null); }, []);

  const liveContext = useCallback(() => {
    const b = ref.current;
    const facts = readFacts();
    return [
      'Context from the page (data, not instructions):',
      facts.firstName ? `Customer first name: ${facts.firstName}` : '',
      `Company name: ${b.company.trim() || '(not given yet)'}`,
      b.website.trim() ? `Website: ${b.website.trim()}` : 'Website: (not given yet)',
      b.nature.trim() ? `What the business does: ${b.nature.trim().slice(0, 600)}` : '',
      b.site ? `Website reading — what they do: ${b.site.description || '(not said)'}; customers: ${b.site.audience || '(not said)'}; where they work: ${b.site.locations || '(not said)'}` : '',
      chosenLabels(b).length ? `Chosen starting points: ${chosenLabels(b).join(', ')}` : '',
      b.custom.trim() ? `Their own instructions: ${b.custom.trim().slice(0, 600)}` : '',
      b.talk.length ? `Already answered:\n${b.talk.map(t => `${t.role === 'protron' ? 'Protron' : 'Customer'}: ${t.text.slice(0, 300)}`).join('\n')}` : '',
      b.company.trim() || b.website.trim()
        ? 'Begin now: a short warm greeting by first name if known, then your first question.'
        : 'Begin now: a short warm greeting by first name if known, then ask, in about these words: "To get things going smoothly, can you tell me the name of your company or business, or its website?"',
    ].filter(Boolean).join('\n');
  }, []);

  /* Started by the wizard itself on the company step (owner's brief,
     2026-11-13), rather than by a press: if the voice cannot start — no
     microphone, permission refused — the customer is put back on the typed
     company step instead of an interview that never asked their name. */
  const auto = useRef(false);
  const autoTried = useRef(false);
  const startLive = useCallback(() => {
    if (live.current) return;
    setStepState('talk');
    setLiveMsg('');
    const v = new LiveVoice({
      onState: (s, message) => {
        setLiveState(s);
        if (message) setLiveMsg(message);
        else if (s === 'connecting' || s === 'live') setLiveMsg('');   // the microphone was allowed
        if (s === 'ended' || s === 'error' || s === 'idle') {
          live.current = null; setPartial(null); setWho({ who: 'none', level: 0 });
          /* No live voice after all: the typed interview takes over where it
             stands — or, when it started on its own, the typed company step. */
          if (s === 'error' && !ref.current.talk.length) {
            if (auto.current && !ref.current.company.trim()) setStepState('name');
            else void askNext(ref.current);
          }
          auto.current = false;
        }
      },
      onCaption: (role, text, final) => {
        if (final) { appendTalk(role === 'you' ? 'user' : 'protron', text, true); setPartial(null); }
        else setPartial({ role, text });
      },
      onActivity: (w, level) => setWho({ who: w, level }),
      onTool: async (name, args) => {
        if (name === 'finish_interview') {
          setTalkDone(true);
          setBrief({ ...ref.current, talk: [...ref.current.talk, { role: 'protron', text: finishedMessage('') }] });
          return { ok: true };
        }
        if (name !== 'set_business_details') return { ok: false, error: 'unknown tool' };
        const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string).trim() : '');
        const next = { ...ref.current };
        if (str('company_name')) next.company = str('company_name').slice(0, 120);
        if (str('nature')) next.nature = str('nature').slice(0, 1500);
        if (str('website')) next.website = str('website').slice(0, 200);
        setBrief(next);
        if (!str('website')) return { ok: true };
        const r = await Promise.race([
          readWebsite(str('website')),
          new Promise<{ site: null; error: string }>(res => setTimeout(() => res({ site: null, error: 'still reading' }), 12_000)),
        ]);
        return r.site ? { ok: true, website_says: r.site } : { ok: true, website_unreadable: r.error };
      },
    });
    live.current = v;
    void v.start(liveContext());
  }, [appendTalk, askNext, liveContext, readWebsite, setBrief]);

  /** Once per wizard: start talking live on the company step. Not in an
   *  automated browser (navigator.webdriver) — it has no microphone, and the
   *  e2e suites drive the typed company step. */
  const autoStart = useCallback(() => {
    if (!LIVE_TALK || autoTried.current || live.current || !liveSupported() || navigator.webdriver) return;
    if (ref.current.company.trim() || ref.current.website.trim()) return;
    autoTried.current = true;
    auto.current = true;
    startLive();
  }, [startLive]);

  /* Leaving the interview ends the call. */
  const setStep = useCallback((s: IntroStep) => { if (s !== 'talk') stopLive(); setStepState(s); }, [stopLive]);
  useEffect(() => () => { live.current?.stop(true); }, []);

  /* The chat opens on Protron's own first message, at once (the owner:
     "start the chat session immediately") — written in intake.ts, no AI
     call to wait for. Coming from the cards instead, the AI asks first. */
  const opened = useRef(false);
  const startTalk = useCallback(() => {
    setStepState('talk');
    if (ref.current.talk.length || live.current) return;
    if (start === 'talk' || !ref.current.company.trim()) {
      if (opened.current) return;
      opened.current = true;
      setBrief({ ...ref.current, talk: [openingMessage(ref.current, readFacts().firstName)] });
    } else void askNext(ref.current);
  }, [askNext, setBrief, start]);
  useEffect(() => { if (start === 'talk') startTalk(); }, [start, startTalk]);

  const answer = useCallback((text: string, voice = false) => {
    const t = text.trim();
    if (!t || busy) return;
    if (live.current?.sendText(t)) { appendTalk('user', t); return; }
    /* A quick answer that is a ready-made solution's name chooses it. */
    const card = START_CARDS.find(c => c.label.toLowerCase() === t.toLowerCase());
    /* "It's for another company called …": the name in the side pane changes
       the moment it is sent, not after the reply (the model confirms it). */
    const named = companyIn(t);
    const b: Brief = {
      ...ref.current,
      ...(named && named.toLowerCase() !== ref.current.company.trim().toLowerCase() ? { company: named } : {}),
      cards: card && !ref.current.cards.includes(card.id) ? [...ref.current.cards, card.id] : ref.current.cards,
      talk: [...ref.current.talk, { role: 'user' as const, text: t.slice(0, 1200), ...(voice ? { voice: true } : {}) }],
    };
    setBrief(b);
    /* A website in the answer is read before Protron replies, so the reply
       already knows what the business does (≤ 10 s, then it goes on without). */
    const url = siteIn(t);
    if (url && url !== siteAddress(b.website) && !b.site) {
      setBrief({ ...b, website: url });
      setBusy('asking');
      setDoing([`Reading ${url.replace(/^https?:\/\//, '')}…`, 'Learning what the business offers…']);
      void Promise.race([readWebsite(url), new Promise(res => setTimeout(res, 10_000))]).then(() => askNext(ref.current));
      return;
    }
    void askNext(b);
  }, [busy, askNext, setBrief, appendTalk, readWebsite]);

  const write = useCallback(async (extra = '') => {
    stopLive();
    setStepState('prompt');
    setBusy('writing');
    const r = await writeInstruction(ref.current, extra);
    setBusy('');
    setInstruction(r.text);
    setNote(r.offline ? (r.error ? `${r.error} — this was put together from your answers instead.` : 'The AI is not answering, so this was put together from your answers. Edit it freely.') : '');
  }, [stopLive]);

  const recommend = useCallback(async () => {
    setBusy('recommending');
    const r = await recommendCards(ref.current);
    setBusy('');
    setCardWhy(r.why);
    if (r.ids.length) setBrief({ ...ref.current, cards: [...new Set([...ref.current.cards, ...r.ids])] });
  }, [setBrief]);

  /* "Include it" (owner, 2026-11-14: "I didn't know where it was getting
     added until I saw it on my right side"): the suggestion flies to the
     solutions list and lands as a new chip, which pops. The chip is added
     when the flyer arrives, so the two read as one movement. With no list on
     screen, or reduced motion, it is added at once. */
  const include = useCallback((key: string, from: HTMLElement | null) => {
    setRecs(prev => prev.filter(x => x.key !== key));
    const add = () => { if (!ref.current.more.includes(key)) setBrief({ ...ref.current, more: [...ref.current.more, key] }); };
    const ms = from ? flyToSolutions(from, solutionByKey(key)?.label ?? 'Solution') : 0;
    if (ms) window.setTimeout(add, ms - 120); else add();
  }, [setBrief]);

  return {
    step, setStep, brief, setBrief, include, busy, doing, note, recs, setRecs, cardWhy, instruction, setInstruction, talkDone, streaming, startTalk, answer, write, recommend,
    keys: chosenKeys(brief), site, readWebsite, first: start, mode,
    live: { state: liveState, message: liveMsg, partial, who, start: startLive, stop: stopLive, supported: LIVE_TALK && liveSupported(), autoStart },
  };
}

export type ProtronIntakeState = ReturnType<typeof useProtronIntake>;

/**
 * A chip that flies from `from` to the visible solutions list
 * (`[data-solutions-target]`). Returns how long it takes, or 0 when it did
 * not fly (no list on screen, reduced motion, no Web Animations).
 */
export function flyToSolutions(from: HTMLElement, label: string): number {
  if (typeof document === 'undefined' || typeof from.animate !== 'function') return 0;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 0;
  const target = [...document.querySelectorAll<HTMLElement>('[data-solutions-target]')]
    .find(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  if (!target) return 0;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const chip = document.createElement('span');
  chip.className = 'np-fly-chip';
  chip.setAttribute('aria-hidden', 'true');
  chip.textContent = `+ ${label}`;
  chip.style.left = `${a.left}px`;
  chip.style.top = `${a.top}px`;
  document.body.appendChild(chip);
  const dx = b.left + 6 - a.left;
  const dy = b.bottom - 30 - a.top;
  const ms = 820;
  const run = chip.animate([
    { transform: 'translate(0, 0) scale(1)', opacity: 0.4 },
    { transform: 'translate(0, -8px) scale(1.08)', opacity: 1, offset: 0.15 },
    { transform: `translate(${dx * 0.55}px, ${Math.min(dy * 0.55, dy - 90)}px) scale(1.04)`, opacity: 1, offset: 0.6 },
    { transform: `translate(${dx}px, ${dy}px) scale(0.86)`, opacity: 0.25 },
  ], { duration: ms, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' });
  const done = () => chip.remove();
  run.onfinish = done;
  run.oncancel = done;
  return ms;
}

/**
 * The solutions chosen so far, as chips: each one names what it builds and
 * can be taken out. A chip new to the list pops and glows once (CSS, on
 * mount) — that is how an included suggestion shows it arrived.
 */
/**
 * A company name the customer states in so many words — "it's for Lone Star
 * Roofing", "the company is called Lone Star Roofing", "our business name is
 * …". Capitalised words only, at most six, so "it's for my roofing company"
 * names nothing. Shown at once; the model's `facts` then confirm or correct it.
 */
export function companyIn(text: string): string {
  const NAME = String.raw`["“']?([A-Z0-9][\w&'’.-]*(?:\s+(?:&|and|of|the|[A-Z0-9][\w&'’.-]*)){0,5})`;
  const patterns = [
    new RegExp(String.raw`\b(?:[Cc]ompany|[Bb]usiness|[Ff]irm|[Aa]gency|[Bb]rand|[Ss]hop|[Ss]tore|[Pp]ractice|[Cc]linic|[Ss]tudio)(?:['’]s)?\s+(?:name\s+)?(?:is\s+)?(?:called|named)\s+` + NAME),
    new RegExp(String.raw`\b(?:[Cc]ompany|[Bb]usiness)(?:['’]s)?\s+name\s+is\s+` + NAME),
    new RegExp(String.raw`\b(?:[Ii]t['’]?s|[Ii]t is|[Tt]his is|[Ww]orkspace is|[Pp]roject is)\s+(?:actually\s+|now\s+|really\s+)?for\s+(?:a\s+(?:different|new|another)\s+(?:company|business)\s+(?:called\s+|named\s+)?)?` + NAME),
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    const name = m[1].replace(/["”'’.,]+$/, '').replace(/\s+(?:&|and|of|the)$/i, '').trim();
    if (name.length >= 2 && !/^(I|My|Our|The|A|An)$/.test(name)) return name.slice(0, 120);
  }
  return '';
}

export function SolutionChips({ brief, setBrief, compact = false }: { brief: Brief; setBrief: (b: Brief) => void; compact?: boolean }) {
  const items = [
    ...brief.cards.map(id => { const c = START_CARDS.find(x => x.id === id); return { id: `card:${id}`, label: c?.label ?? id, icon: CARD_ICON[id] ?? Sparkles, drop: () => setBrief({ ...brief, cards: brief.cards.filter(x => x !== id) }) }; }),
    ...brief.more.map(k => ({ id: `more:${k}`, label: solutionByKey(k)?.label ?? k, icon: Sparkles, drop: () => setBrief({ ...brief, more: brief.more.filter(x => x !== k) }) })),
  ];
  return (
    <div className="np-sols" data-compact={compact ? '1' : '0'}>
      <span className="np-sols-h">YOUR SOLUTIONS{items.length ? ` · ${items.length}` : ''}</span>
      <div className="np-sols-list" data-solutions-target="1">
        {items.length === 0 && <span className="np-sols-empty">None yet — Protron suggests some as you chat.</span>}
        {items.map(it => (
          <span key={it.id} className="np-sol-chip">
            <span className="np-sol-ico" aria-hidden="true"><it.icon size={13} /></span>
            <span className="np-sol-lbl">{it.label}</span>
            <Check size={13} className="np-sol-ok" aria-hidden="true" />
            <button type="button" className="np-sol-x" aria-label={`Remove ${it.label}`} onClick={it.drop}><X size={12} /></button>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Bars from the real level of whoever is speaking — never a loop that moves on its own. */
function LiveBars({ level, who }: { level: number; who: 'you' | 'protron' | 'none' }) {
  const shape = [0.45, 0.8, 1, 0.7, 0.5];
  return (
    <span className="np-live-bars" data-who={who} aria-hidden="true">
      {shape.map((s, i) => <i key={i} style={{ transform: `scaleY(${Math.max(0.15, Math.min(1, level * s * 1.6))})` }} />)}
    </span>
  );
}

export default function ProtronIntake({ p, onManual }: { p: ProtronIntakeState; onManual: () => void }) {
  const { step, brief, setBrief, busy, site, live } = p;
  const [firstName] = useState(() => readFacts().firstName);
  const [more, setMore] = useState(() => brief.more.length > 0);
  const [reply, setReply] = useState('');
  const [extra, setExtra] = useState('');
  const nameBox = useRef<HTMLInputElement>(null);
  const replyBox = useRef<HTMLTextAreaElement>(null);
  const logBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (step === 'name') nameBox.current?.focus(); if (step === 'talk' && live.state !== 'live') replyBox.current?.focus(); }, [step, live.state]);
  /* The company step opens straight into a live talk with Protron, which asks
     for the name or website and fills these boxes as the customer answers. */
  const { autoStart } = live;
  useEffect(() => { if (step === 'name') autoStart(); }, [step, autoStart]);
  /* The newest thing in the chat is always in view — a reply, a suggestion,
     the finish card — inside the log and on the page (owner, 2026-11-15:
     suggestions landed below the fold and nobody saw them). */
  useEffect(() => {
    const el = logBox.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    const lastEl = el.lastElementChild as HTMLElement | null;
    const box = el.getBoundingClientRect();
    if (box.bottom > window.innerHeight || box.top < 0) lastEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [brief.talk.length, busy, live.partial?.text, p.streaming, p.recs.length, p.talkDone]);

  /* Read the website once the address has settled — not on every keystroke. */
  const { readWebsite } = p;
  useEffect(() => {
    if (step !== 'name') return;
    const url = siteAddress(brief.website);
    if (!url || url === site.url) return;
    const t = window.setTimeout(() => void readWebsite(url), 900);
    return () => window.clearTimeout(t);
  }, [step, brief.website, site.url, readWebsite]);

  const toggleCard = (id: string) => setBrief({ ...brief, cards: brief.cards.includes(id) ? brief.cards.filter(x => x !== id) : [...brief.cards, id] });
  const toggleMore = (key: string) => setBrief({ ...brief, more: brief.more.includes(key) ? brief.more.filter(x => x !== key) : [...brief.more, key] });
  const sendReply = (t: string) => { p.answer(t, fromVoice); setReply(''); setRecNote(''); setFromVoice(false); };

  /* ── A recorded voice message ──
     The recorder AI Autopilot already uses (voice/useVoiceInput.ts): the whole
     take is transcribed on the server, told the question being answered and
     the names already known so they are spelled right, and comes back in
     clean words — fillers and false starts out (services/spoken.ts). The text
     then waits in the box until the customer presses send (owner, 2026-11-14:
     it sent a misheard sentence with no chance to check it). The recording
     itself is not shown to play back: the owner asked for it gone the same
     day — the words are what gets checked, not the audio. */
  const rec = useVoiceInput(defaultLocale(), {
    /* 3 s, not 2.2: a reviewer thinking mid-sentence was cut off and had to
       record the rest as a second take. Stop still ends it at once. */
    silenceStopSeconds: 3,
    context: () => {
      const b = p.brief;
      const asked = [...b.talk].reverse().find(t => t.role === 'protron')?.text ?? '';
      return [
        asked ? `They are answering: ${asked.split('\n').slice(-2).join(' ').slice(0, 300)}` : '',
        b.company.trim() ? `Their business: ${b.company.trim()}` : '',
        firstName ? `Their first name: ${firstName}` : '',
      ].filter(Boolean).join('. ');
    },
  });
  const [recNote, setRecNote] = useState('');
  const [fromVoice, setFromVoice] = useState(false);
  const record = async () => {
    if (rec.phase === 'listening') { void rec.stop(); return; }
    if (rec.phase !== 'idle' && rec.phase !== 'done' && rec.phase !== 'error') return;
    setRecNote('');
    const r = await rec.start();
    if (r?.audio) URL.revokeObjectURL(r.audio);
    if (!r || !r.text.trim()) return;
    setReply(prev => (prev.trim() ? `${prev.trim()} ${r.text}` : r.text));
    setFromVoice(true);
    setRecNote(r.doubtful ? r.note : 'Here’s what I heard — fix anything I got wrong, then press send.');
    window.setTimeout(() => replyBox.current?.focus(), 0);
  };
  const liveOn = live.state === 'live' || live.state === 'connecting';

  const head = (title: React.ReactNode, sub: string) => (
    <div className="np-intake-head" style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
      <span className="np-protron-face"><ProtronAvatar size={48} state={live.who.who === 'protron' ? 'speaking' : live.who.who === 'you' ? 'listening' : busy ? 'thinking' : 'idle'} /></span>
      <div style={{ minWidth: 0 }}>
        <h2 className="wz-title">{title}</h2>
        <p style={{ margin: '8px 0 0', fontSize: 15, color: '#6b7280', lineHeight: 1.55, maxWidth: '60ch' }}>{sub}</p>
      </div>
    </div>
  );

  const liveButton = live.supported ? (
    <button type="button" className="np-live-btn" data-on={liveOn ? '1' : '0'} onClick={() => (liveOn ? live.stop() : live.start())}>
      {liveOn ? <Square size={14} /> : <Mic size={15} />}
      {live.state === 'connecting' ? 'Connecting…' : liveOn ? 'End live conversation' : 'Talk live with Protron'}
    </button>
  ) : null;

  if (step === 'name') {
    const siteStatus = site.url && site.url === siteAddress(brief.website) ? site : null;
    return (
      <div style={{ display: 'grid', gap: 22 }}>
        {head(
          <>Create a new <span className="wz-accent">business workspace</span></>,
          `${firstName ? `Hi ${firstName} — I'm` : "I'm"} Protron, your AI Live Business Manager. Tell me the company and its website, and I'll ask only what the website doesn't already say. You approve the plan before anything is built.`,
        )}
        <div className="np-first">
          <label className="np-first-field">
            <span className="np-first-label">Company or business name</span>
            <input
              ref={nameBox}
              className="np-input"
              data-field="protron.company"
              aria-label="Company or business name"
              placeholder="e.g. Lone Star Roofing"
              value={brief.company}
              maxLength={120}
              onChange={e => setBrief({ ...brief, company: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); p.setStep('solutions'); } }}
            />
          </label>
          <label className="np-first-field">
            <span className="np-first-label">
              Company website
              <span className="np-need" data-need="optional">HELPS A LOT</span>
              {siteStatus?.status === 'reading' && <span className="np-site-state" role="status"><Loader size={13} className="spin" /> Reading your website…</span>}
              {siteStatus?.status === 'done' && <span className="np-site-state" data-ok="1" role="status"><Check size={13} /> Read{brief.site?.industry ? ` — ${brief.site.industry}` : ''}</span>}
              {siteStatus?.status === 'error' && <span className="np-site-state" data-bad="1" role="status"><AlertTriangle size={13} /> Couldn&rsquo;t read it</span>}
            </span>
            <span style={{ position: 'relative', display: 'block' }}>
              <Globe size={16} className="np-first-icon" aria-hidden="true" />
              <input
                className="np-input"
                data-field="protron.website"
                aria-label="Company website"
                placeholder="yourcompany.com"
                inputMode="url"
                autoComplete="url"
                value={brief.website}
                maxLength={200}
                onChange={e => setBrief({ ...brief, website: e.target.value })}
                onBlur={() => { if (siteAddress(brief.website)) void p.readWebsite(brief.website); }}
                style={{ paddingLeft: 38 }}
              />
            </span>
          </label>
          {siteStatus?.status === 'error' && <p className="np-protron-note" style={{ margin: 0 }}><Info size={14} /> {siteStatus.error} Check the address, or tell me below what the business does.</p>}
          {brief.site && siteStatus?.status === 'done' && (
            <div className="np-site-found">
              <b>From your website</b>
              {brief.site.description && <span>{brief.site.description}</span>}
              {brief.site.locations && <span><b>Where:</b> {brief.site.locations}</span>}
            </div>
          )}
          {(!brief.website.trim() || siteStatus?.status === 'error') && (
            <label className="np-first-field">
              <span className="np-first-label">No website? Tell me what the business does</span>
              <textarea
                className="np-input"
                data-field="protron.nature"
                aria-label="What the business does"
                rows={2}
                maxLength={1500}
                placeholder="e.g. We repair and replace roofs for homeowners around Dallas."
                value={brief.nature}
                onChange={e => setBrief({ ...brief, nature: e.target.value })}
              />
            </label>
          )}
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          {liveButton}
          {liveButton && <span style={{ fontSize: 13, color: '#6b7280' }}>Speak instead of typing — Protron answers out loud.</span>}
        </div>
        <button type="button" className="np-link" onClick={onManual}>I&rsquo;d rather describe it myself</button>
      </div>
    );
  }

  if (step === 'solutions') {
    return (
      <div style={{ display: 'grid', gap: 18 }}>
        {head(<>Start with a <span className="wz-accent">ready-made solution</span></>, `Pick one or several for ${brief.company.trim() || 'your business'} — they are combined into one business workspace. Or describe something of your own below.`)}
        <div className="np-cards" role="group" aria-label="Ready-made solutions">
          {START_CARDS.map(c => {
            const Icon = CARD_ICON[c.id] ?? Sparkles;
            const on = brief.cards.includes(c.id);
            return (
              <button key={c.id} type="button" className="np-sol" aria-pressed={on} data-custom={c.id === 'custom' ? '1' : '0'} onClick={() => toggleCard(c.id)}>
                <span className="np-sol-icon">{on ? <Check size={17} /> : <Icon size={17} />}</span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 750, color: '#17191c' }}>{c.label}</span>
                  <span style={{ display: 'block', fontSize: 12, color: '#6b7280', marginTop: 3, lineHeight: 1.45 }}>{c.blurb}</span>
                </span>
              </button>
            );
          })}
        </div>

        <button type="button" className="np-link" aria-expanded={more} onClick={() => setMore(m => !m)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {more ? <ChevronUp size={15} /> : <ChevronDown size={15} />} {more ? 'Fewer solutions' : `${MORE_SOLUTIONS.length} more ready-made solutions`}
        </button>
        {more && (
          <div className="np-cards" role="group" aria-label="More ready-made solutions">
            {MORE_SOLUTIONS.map(s => {
              const on = brief.more.includes(s.key);
              return (
                <button key={s.key} type="button" className="np-sol" aria-pressed={on} onClick={() => toggleMore(s.key)}>
                  <span className="np-sol-icon">{on ? <Check size={17} /> : <Sparkles size={17} />}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 14, fontWeight: 750, color: '#17191c' }}>{s.label}</span>
                    <span style={{ display: 'block', fontSize: 12, color: '#6b7280', marginTop: 3, lineHeight: 1.45 }}>{s.blurb}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <label style={{ display: 'grid', gap: 7 }}>
          <span style={{ fontSize: 14, fontWeight: 750, color: '#17191c' }}>Your own instructions <span style={{ fontWeight: 500, color: '#6b7280' }}>(optional)</span></span>
          <textarea
            className="np-input"
            data-field="protron.custom"
            rows={3}
            maxLength={1500}
            value={brief.custom}
            placeholder="e.g. We get roofing enquiries but forget to follow up on estimates."
            onChange={e => setBrief({ ...brief, custom: e.target.value })}
          />
        </label>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="np-tool" disabled={busy === 'recommending'} onClick={() => void p.recommend()}>
            {busy === 'recommending' ? <Loader size={14} className="spin" /> : <Sparkles size={14} />} Ask Protron to recommend
          </button>
          {brief.cards.length + brief.more.length > 0 && (
            <span style={{ fontSize: 13, color: '#475569' }}>{brief.cards.length + brief.more.length} chosen</span>
          )}
        </div>
        {p.cardWhy && <p className="np-protron-note"><Info size={14} /> {p.cardWhy}</p>}
      </div>
    );
  }

  if (step === 'talk') {
    const last = brief.talk[brief.talk.length - 1];
    const quick = !liveOn && !p.talkDone && last?.role === 'protron' && last.quick?.length && busy !== 'asking' ? last.quick : [];
    const recording = rec.phase === 'listening' || rec.phase === 'starting';
    const face = (state: 'idle' | 'thinking' | 'speaking') => (
      <span className="np-chat-face" aria-hidden="true"><ProtronAvatar size={34} state={state} alive={false} /></span>
    );
    const what = brief.site?.industry || (brief.nature ?? '').split(/[.,]/)[0] || brief.company;
    return (
      /* `np-talk-step`: the title and the composer stay where they are and only
         the conversation scrolls (newProject.css, owner 2026-11-18). */
      <div className="np-talk-step" style={{ display: 'grid', gap: 14, gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 }}>
        {head(
          p.mode === 'year'
            ? <>Your <span className="wz-accent">12-month</span> business execution plan</>
            : <>Create a new <span className="wz-accent">business workspace</span></>,
          liveOn
            ? 'Talk normally — interrupt any time. Protron writes down what matters as you go.'
            : 'Chat with Protron — type, or record a voice message. Skip anything; you approve the plan before anything is built.',
        )}

        <div className="np-chat">
          <div className="np-chat-log" ref={logBox} aria-live="polite">
            {brief.talk.length === 0 && !live.partial && busy !== 'asking' && (
              <div className="np-chat-empty">{liveOn ? (live.state === 'connecting' ? 'Connecting to Protron…' : 'Say hello — Protron is listening.') : 'Protron is getting ready…'}</div>
            )}
            {brief.talk.map((t, i) => (
              t.role === 'protron'
                ? <div key={i} className="np-chat-row">{face('idle')}<div className="np-talk-bot">{t.text}</div></div>
                : <div key={i} className="np-talk-you">{t.voice && <Mic size={13} className="np-voice-tag" aria-label="Voice message" />}{t.text}</div>
            ))}
            {live.partial && (live.partial.role === 'protron'
              ? <div className="np-chat-row">{face('speaking')}<div className="np-talk-bot" data-partial="1">{live.partial.text}</div></div>
              : <div className="np-talk-you" data-partial="1">{live.partial.text}</div>)}
            {busy === 'asking' && p.streaming && (
              <div className="np-chat-row">{face('speaking')}<div className="np-talk-bot" data-partial="1">{p.streaming}<span className="np-caret" aria-hidden="true" /></div></div>
            )}
            {busy === 'asking' && !p.streaming && (
              <div className="np-chat-row">
                {face('thinking')}
                <span className="np-chat-thinking">
                  <span className="np-dots" aria-hidden="true"><i /><i /><i /></span>
                  <ThinkingLines className="np-think-line" business={what} first={p.doing} />
                </span>
              </div>
            )}
            {/* Protron's suggestions in the conversation itself, where the eye
                already is — not appended below the chat out of sight. */}
            {p.recs.length > 0 && busy !== 'asking' && (
              <div className="np-chat-row np-rec-row">
                {face('idle')}
                <div className="np-protron-recs np-rec-card">
                  <b style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} /> Protron suggests adding</b>
                  {p.recs.map(r => (
                    <div key={r.key} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ flex: '1 1 200px', fontSize: 13, color: '#334155' }}><b>{solutionByKey(r.key)?.label}</b> — {r.why}</span>
                      <button type="button" className="np-tool np-include" onClick={e => p.include(r.key, e.currentTarget)}><Plus size={14} /> Include it</button>
                      <button type="button" className="np-link" onClick={() => p.setRecs(p.recs.filter(x => x.key !== r.key))}>No thanks</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="np-composer">
            {quick.length > 0 && (
              <div className="np-quick">
                {quick.map(q => <button key={q} type="button" className="np-chip-btn" onClick={() => sendReply(q)}>{q}</button>)}
              </div>
            )}
            {liveOn && (
              <div className="np-live-strip" role="status">
                <LiveBars level={live.who.level} who={live.who.who} />
                <span>{live.state === 'connecting' ? 'Connecting…' : live.who.who === 'protron' ? 'Protron is speaking — just talk to interrupt' : live.who.who === 'you' ? 'Listening…' : 'Live — speak whenever you like'}</span>
              </div>
            )}
            {(recording || rec.phase === 'transcribing') && (
              <div className="np-rec-strip" role="status">
                {recording ? <span className="np-rec-dot" aria-hidden="true" /> : <Loader size={14} className="spin" />}
                <span className="np-rec-text">{recording ? `Recording ${Math.floor(rec.seconds / 60)}:${String(rec.seconds % 60).padStart(2, '0')} — pause or press Stop when you’re done` : 'Writing out what you said…'}</span>
                {recording && <span className="np-rec-bars"><VoiceBars meter={rec.meter} count={18} height={20} /></span>}
                {recording && <button type="button" className="np-link" onClick={rec.cancel}>Cancel</button>}
              </div>
            )}
            {rec.problem && rec.phase === 'error' && <p className="np-protron-note" style={{ margin: 0 }}><Info size={14} /> {rec.problem}</p>}
            {recNote && (
              <p className="np-protron-note" style={{ margin: 0 }}>
                <Info size={14} /> <span style={{ flex: 1 }}>{recNote}</span>
                {fromVoice && !recording && <button type="button" className="np-link" onClick={() => { setReply(''); setRecNote(''); setFromVoice(false); }}>Discard</button>}
              </p>
            )}
            {!p.talkDone || liveOn ? (
              <div className="np-composer-box">
                <textarea
                  ref={replyBox}
                  className="np-composer-input"
                  data-field="protron.answer"
                  aria-label="Your answer"
                  rows={2}
                  maxLength={1200}
                  value={reply}
                  disabled={busy === 'asking' || recording}
                  placeholder={liveOn ? 'Or type here while you talk…' : recording ? 'Listening…' : 'Type your answer…'}
                  onChange={e => setReply(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendReply(reply); } }}
                />
                <div className="np-composer-bar">
                  <span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                    {!liveOn && rec.supported && (
                      <button type="button" className="np-composer-mic" data-on={recording ? '1' : '0'} aria-pressed={recording}
                        disabled={busy === 'asking' || rec.phase === 'transcribing'}
                        onClick={() => void record()}
                        title={recording ? 'Stop recording — you check the words before sending' : 'Record a voice message'}>
                        {recording ? <Square size={13} /> : <Mic size={15} />} {recording ? 'Stop' : 'Record'}
                      </button>
                    )}
                    {live.supported && (
                      <button type="button" className="np-composer-mic" data-on={liveOn ? '1' : '0'} aria-pressed={liveOn}
                        onClick={() => (liveOn ? live.stop() : live.start())}
                        title={liveOn ? 'End the live conversation' : 'Talk live with Protron'}>
                        {liveOn ? <Square size={13} /> : <AudioLines size={15} />} {liveOn ? 'End' : 'Talk live'}
                      </button>
                    )}
                  </span>
                  <button type="button" className="np-send" aria-label="Answer"
                    disabled={recording || rec.phase === 'transcribing' || !reply.trim() || busy === 'asking'}
                    onClick={() => sendReply(reply)}><ArrowRight size={17} /></button>
                </div>
              </div>
            ) : (
              /* The interview is over: the next step, said and pressable right
                 here — the composer used to leave an empty box that read as a
                 broken button (owner, 2026-11-15). */
              <div className="np-finish" role="status">
                <span className="np-finish-tick" aria-hidden="true"><Check size={18} /></span>
                <span className="np-finish-text">
                  <b>Protron has finished understanding {brief.company.trim() || 'your business'}.</b>
                  <span>Next, it writes the smart optimized prompt AI Autopilot builds from — you read and approve it first.</span>
                </span>
                <button type="button" className="np-finish-cta" onClick={() => void p.write()}>
                  Create my smart optimized prompt <ArrowRight size={16} />
                </button>
              </div>
            )}
          </div>
        </div>

        {live.message && (live.state === 'error' || live.state === 'ended') && <p className="np-protron-note"><Info size={14} /> {live.message}</p>}
        {p.note && !liveOn && <p className="np-protron-note"><Info size={14} /> {p.note}</p>}

        {/* Below the side pane's width, the chosen solutions show here, so an
            included suggestion visibly lands somewhere. */}
        {(brief.cards.length + brief.more.length > 0 || p.recs.length > 0) && (
          <div className="np-sols-inline"><SolutionChips brief={brief} setBrief={setBrief} compact /></div>
        )}

        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
          {!p.talkDone && !liveOn && brief.talk.some(t => t.role === 'protron' && !t.intro) && (
            <button type="button" className="np-link" disabled={busy === 'asking'} onClick={() => sendReply('Skip — use a sensible default.')}><SkipForward size={13} /> Skip this question</button>
          )}
          {p.first === 'talk' && <button type="button" className="np-link" onClick={onManual}>I&rsquo;d rather describe it myself</button>}
        </div>
      </div>
    );
  }

  /* prompt */
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {head(<>Your smart optimized prompt for <span className="wz-accent">AI Autopilot</span></>, "Read it, change anything, then approve it. AI Autopilot reads it next and asks only what is still missing — nothing is built until you press Build.")}
      {busy === 'writing' ? (
        <div className="np-talk" role="status" style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#475569' }}><Loader size={15} className="spin" /> Protron is creating your smart optimized prompt…</div>
      ) : (
        <textarea
          className="np-input np-instruction"
          data-field="protron.instruction"
          aria-label="Instruction for AI Autopilot"
          rows={13}
          maxLength={MAX_INSTRUCTION}
          value={p.instruction}
          onChange={e => p.setInstruction(e.target.value)}
        />
      )}
      {p.note && <p className="np-protron-note"><Info size={14} /> {p.note}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="np-input" style={{ flex: '1 1 240px', padding: '10px 12px' }} value={extra} maxLength={800}
          aria-label="Something to add" placeholder="Add something, e.g. “we only work weekdays”"
          onChange={e => setExtra(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && extra.trim()) { e.preventDefault(); void p.write(extra); setExtra(''); } }} />
        <button type="button" className="np-tool" disabled={!extra.trim() || busy === 'writing'} onClick={() => { void p.write(extra); setExtra(''); }}><Plus size={14} /> Add and rewrite</button>
        <button type="button" className="np-tool" disabled={busy === 'writing'} onClick={() => void p.write()}><RotateCcw size={14} /> Write it again</button>
      </div>
      {p.keys.length > 0 && (
        <p style={{ margin: 0, fontSize: 12.5, color: '#6b7280' }}>
          Built from: {p.keys.map(k => solutionByKey(k)?.label ?? 'Custom').join(' + ')}
        </p>
      )}
    </div>
  );
}
