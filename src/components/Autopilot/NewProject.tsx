/**
 * Starting a project: describe it, and Autopilot works out the rest.
 *
 * ── What this replaced, and why ──
 *
 * The wizard used to be six fixed screens — "What is going wrong?", "What kind
 * of business?", "Your sending setup", "Domains and mailboxes" — and every
 * project went through all of them. Somebody who wanted one image post a day
 * was sized for mailboxes; somebody building a shop was asked about reply
 * rates. The questions were right for cold email and wrong for nearly
 * everything else, because the shape was fixed. (docs/AUTOPILOT-NEW-PROJECT.md
 * has the full audit.)
 *
 * Now:
 *
 *   Describe      one box: type, speak, attach files, add a website — or start
 *                 from a ready-made solution card
 *   Understand    the AI reads all of it (routes/intake.ts); without the AI,
 *                 words are matched to the catalogue and the screen says so
 *   Questions     only what is still missing for *this* project, a topic at a
 *                 time, most with "Let AI decide"
 *   Blueprint     the whole project on one screen, editable by sentence or voice
 *   Connections   only the systems this project uses
 *   Review        the counts, then "Build My Autopilot"
 *   Build         every step a real operation, the bar their weighted share
 *
 * The judgement lives in `services/projectSolutions.ts` (the catalogue and its
 * questions) and `services/projectIntake.ts` (matching, extraction, the
 * blueprint). This file holds the conversation and nothing it could get wrong
 * on its own.
 *
 * ── What is kept from before ──
 *
 * Buying domains and mailboxes, for an email project that asked for them — it
 * still happens right after the project is saved, because a purchase has to
 * name something that exists. Nothing is written until "Build My Autopilot",
 * so abandoning halfway leaves nothing behind.
 */
import { cleanUrlPart, suggestUrlName } from '../../services/pageAddress';
import ResultPreview from './newProject/ResultPreview';
import { FinderReview } from './newProject/ProspectFields';
import { DEFAULT_THEME, resolveTheme } from '../../services/designOptions';
import { TEMPLATE_CATALOG } from '../shared/pageTemplates';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Loader, Sparkles, Hammer, Mail } from 'lucide-react';
import { clickAt, pointerDone } from '../../services/protron/cursor';
import { useApp } from '../../context/AppContext';
import { getSession } from '../../services/auth';
import { loadOnboarding } from '../../services/onboarding';
import { WizardBackdrop, WizardCta } from '../shared/WizardChrome';
import DigitalSetupStep from '../Setup/DigitalSetupStep';
import { readPortfolioFromUrl, readLogoFromUrl, type Portfolio } from '../../services/projects';
import type { LogoChoice } from '../../services/designOptions';
import { shrinkLogo, logoFromFile, photoFromFile } from './newProject/logoImage';
import { stockPhotoFor } from '../../services/answerIdeas';
import { checkReadiness, type Readiness } from '../../services/projectReadiness';
import { understand, refine } from '../../services/intake';
import { QUESTIONS, TEMPLATE_COUNT, solutionByKey, CUSTOM, type Question } from '../../services/projectSolutions';
import {
  allQuestions, answersOf, applies, applyOps, buildBlueprint, extractKnown, initialState,
  parseEdit, screensOf, urlsIn, validValue, withDefaults, describeAnswer, DESIGN_QUESTION_IDS, designQuestions, designKindsOf,
  reusablePortfolio, tradeSafeKeys, businessTypesFor,
  type Blueprint, type IntakeState, type KnownSource, type WorkspaceFacts, type Attachment,
} from '../../services/projectIntake';
import Describe, { type DescribeValue } from './newProject/Describe';
import ProtronIntake, { useProtronIntake, SolutionChips } from './newProject/ProtronIntake';
import ProtronHero from '../Protron/ProtronHero';
import Understanding, { type Stage } from './newProject/Understanding';
import Questions from './newProject/Questions';
import FirstLeads from './newProject/FirstLeads';
import { parseAsk } from '../../services/aiProspecting';
import { tradesOf, placesOf } from './newProject/ProspectFields';
import { screenBlocker, profileGap, profileSource, type ProfileCheck } from './newProject/questionRules';
import BlueprintView, { EditPanel, type EditMessage } from './newProject/BlueprintView';
import Requirements from './newProject/Requirements';
import Review from './newProject/Review';
import { finderSpecOf } from './newProject/contactFacts';
import BookingSetup from './newProject/BookingSetup';
import { bookingSlugFor, newBookingPageId } from '../../services/booking';
import type { ScheduleAvailability } from '../../types';

/**
 * A new booking page for a business being set up: the owner's availability
 * from the account's page (one person, one diary), nothing else — no title,
 * words, pictures or meeting types from another business.
 */
function freshBookingSchedule(base: ScheduleAvailability, name: string): ScheduleAvailability {
  return {
    ...base,
    slug: bookingSlugFor({ ...base, slug: '' }, name),
    title: '', description: '', hostName: '', hostRole: '', tagline: '', pointsTitle: '',
    points: [], bullets: [], discuss: [], tags: [], eventTypes: [],
    photoUrl: '', logoUrl: '', videoUrl: '', videoFileUrl: '', imageUrl: '',
    testimonial: null, help: '', accent: '', logoTone: '', logoRatio: 0,
    theme: 'midnight-lime',
  };
}
import Build from './newProject/Build';
import { runBuild, planSteps, type BuildResult, type BuildStep } from './newProject/buildRunner';
import { listChoices } from './newProject/contactFacts';
import { arrivalDefaults, clearPendingPlan, seedState, stillNeeded, type SitePlan } from '../../services/sitePlan';
import { trackKnown } from '../../services/funnel';
import { clientFinder } from '../../services/clientFinder';
import { checkAllowance } from '../../services/allowances';
import './newProject/newProject.css';

type Phase = 'describe' | 'understand' | 'questions' | 'blueprint' | 'requirements' | 'review' | 'build' | 'domains';

const PHASES: { key: Phase[]; label: string }[] = [
  { key: ['describe'], label: 'Describe' },
  { key: ['understand', 'questions'], label: 'Questions' },
  { key: ['blueprint'], label: 'Blueprint' },
  { key: ['requirements', 'review'], label: 'Connections' },
  { key: ['build', 'domains'], label: 'Build' },
];

const EXAMPLES = clientFinder() ? [
  'Find property managers in Dallas and email them about our roof checks.',
  'I have 10,000 previous customers. Create an email reactivation campaign.',
  'Follow up with everyone who asked for a quote and did not answer.',
  'Follow up with customers who miss appointments and try to rebook them.',
] : [
  'Study my company website and create one social image post every weekday.',
  'I have 10,000 previous customers. Create an email reactivation campaign.',
  'I have 80 products with images and prices. Build an e-commerce store.',
  'Follow up with customers who miss appointments and try to rebook them.',
  'Create SEO blog content every week.',
];

const pause = (ms: number) => new Promise(r => window.setTimeout(r, ms));

export default function NewProject({ portfolios, onClose, onCreated, presetListId, seed, seedPrompt, presetSolution, autoDrive }: {
  portfolios: Portfolio[];
  onClose: () => void;
  /** Called with the new project's id when the customer goes into it. */
  onCreated: (projectId?: string) => void;
  /**
   * A contact list to work from, when the wizard was opened from one
   * (Prospecting's "Use this list in a new Autopilot project"). It answers
   * "where are the contacts" and "which list" for any project that asks —
   * and the list question is still shown, chosen, so it can be changed.
   */
  presetListId?: string;
  /**
   * A plan the customer made on the public site before signing up
   * (services/sitePlan.ts). Its answers are taken as given — they approved
   * that blueprint — so only what the site could not ask is asked here, and
   * with nothing left the build starts on arrival.
   */
  seed?: SitePlan | null;
  /**
   * An instruction Protron wrote elsewhere in the app (its
   * `start_autopilot_project` action). It goes in the box for the customer to
   * read; the wizard starts on the box rather than on Protron's questions.
   */
  seedPrompt?: string;
  /**
   * A ready-made solution to start from (`?solution=` — the dashboard's
   * "Build my 12-month plan" opens the chat in its year mode). Its example goes in
   * the box and it is the picked solution; the customer reads, edits and
   * continues as with any other.
   */
  presetSolution?: string;
  /**
   * The customer approved Protron's plan (`propose_setup_plan`), so Protron
   * presses this wizard's own buttons, one screen at a time, with its pointer
   * — every save goes through exactly the routes a click would. It stops at
   * the first screen that needs an answer only the customer has, and carries
   * on once they press the button themselves.
   */
  autoDrive?: boolean;
}) {
  const presetSol = presetSolution ? solutionByKey(presetSolution) ?? null : null;
  const { addNotification, addWebsite, addFunnel, schedule: accountSchedule } = useApp();
  const [phase, setPhase] = useState<Phase>('describe');
  /* Read once: the lists do not change while the wizard is open, and the
     names are what "what I already know" says instead of an id. */
  const [lists] = useState(() => listChoices().lists);
  const preset = lists.find(l => l.id === presetListId) ?? null;
  const [describe, setDescribe] = useState<DescribeValue>(() => ({
    /* A starting sentence, not a submission — the customer reads it and says
       what they are offering before anything is understood. */
    /* Worded to match Email Outreach without the AI, and with no "to …"
       that the audience reader would take for who the emails are about. */
    prompt: seedPrompt ? seedPrompt.slice(0, 4000) : presetSol ? presetSol.example : preset ? `Email outreach for the businesses on my contact list “${preset.name}”: a short email sequence about our offer that books calls with the interested ones.` : '',
    picked: presetSol?.key ?? '', ...(presetSol ? { pickedKeys: [presetSol.key] } : {}), files: [], links: [], voicePending: false,
  }));

  /* ── What the workspace already knows ── */
  const ws: WorkspaceFacts = useMemo(() => {
    const ob = loadOnboarding().profile;
    const real = ob?.companyName && ob.companyName !== 'My Business' && ob.description ? ob : null;
    return {
      portfolios: portfolios.map(p => ({
        id: p.id, name: p.name, website: String(p.profile?.website ?? ''), description: String(p.profile?.description ?? ''),
      })),
      workspace: real ? { companyName: real.companyName, description: real.description, website: real.website ?? '' } : null,
    };
  }, [portfolios]);

  /* ── Protron's first screens ──
     Company name → ready-made solutions → a short interview → the instruction,
     which then goes through Understand like any typed request. A wizard opened
     with something already to say (a list, the site's plan, Protron's own
     hand-off) starts on the box instead. */
  /* The wizard opens on a chat with Protron (owner's brief, 2026-11-14: "start
     the chat session immediately"). The dashboard's 12-month button
     (`?solution=marketing-plan`) opens the same chat in its year mode; any
     other preset — a list, a site plan, Protron's hand-off — has something to
     say already and opens on the original box. */
  const yearPlan = presetSol?.key === 'marketing-plan' && !seed && !preset && !seedPrompt;
  const intake = useProtronIntake(ws.workspace?.companyName ?? '', !yearPlan && (seed || preset || seedPrompt || presetSol) ? 'manual' : 'talk', yearPlan ? 'year' : 'standard');
  const presetBox = !yearPlan && !!(seed || preset || seedPrompt || presetSol);

  /* ── Understanding ── */
  const [state, setState] = useState<IntakeState | null>(null);
  const [stages, setStages] = useState<Stage[]>([]);
  const [understood, setUnderstood] = useState(false);
  /* The business as read from its site or profile document, then corrected by
     the customer. Read where it is given — see ProfileFound in Questions. */
  const [profile, setProfile] = useState<ProfileCheck>({ draft: null, readFor: '', reading: false, error: '' });
  const profileDraft = profile.draft;

  /* ── The logo ──
   *
   * Kept beside the answers rather than in them: the answer says *which* logo
   * ('site', 'upload', 'none', 'auto'); the picture itself is tens of
   * kilobytes and has no business in the snapshot the blueprint editor sends
   * to the AI. The build writes it onto the client's portfolio, which is where
   * a project's logo lives (ProjectLogo.tsx). */
  const [logo, setLogo] = useState<LogoChoice>({ answer: '', dataUrl: '', from: '' });
  const [logoFinding, setLogoFinding] = useState(false);
  const [logoError, setLogoError] = useState('');
  const logoLookedAt = useRef('');

  /* ── The picture behind the first section of a page ──
   *
   * 'stock' (a photograph for the trade, the default), 'upload' (their own)
   * or 'none'. Kept beside the answers like the logo: the picture is data,
   * the answers are words the AI reads. */
  const [background, setBackground] = useState<{ mode: 'stock' | 'upload' | 'none'; dataUrl: string; error: string }>({ mode: 'stock', dataUrl: '', error: '' });
  const stockPhoto = useMemo(() => stockPhotoFor(`${describe.prompt} ${String(profile.draft?.description ?? '')}`), [describe.prompt, profile.draft?.description]);
  const heroImage = background.mode === 'upload' ? background.dataUrl : background.mode === 'stock' ? stockPhoto : '';
  const backgroundFile = useCallback(async (f: File) => {
    const r = await photoFromFile(f);
    if (!r.ok) { setBackground(b => ({ ...b, error: r.error })); return; }
    setBackground({ mode: 'upload', dataUrl: r.dataUrl, error: '' });
  }, []);

  /* ── Questions ── */
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [screenIdx, setScreenIdx] = useState(0);

  /* ── Blueprint editing ── */
  const [log, setLog] = useState<EditMessage[]>([]);
  const [editing, setEditing] = useState(false);
  const aiDown = useRef(false);

  /* ── Connections and build ── */
  const [ready, setReady] = useState<Readiness | null>(null);
  const [steps, setSteps] = useState<BuildStep[]>([]);
  const [say, setSay] = useState('');
  const [result, setResult] = useState<BuildResult | null>(null);
  const building = phase === 'build' && !result;

  const files = describe.files;
  const links = describe.links;

  /* ── The screens of questions, from the answers so far ── */
  const screens = useMemo(() => {
    if (!state) return [];
    return screensOf(allQuestions(state).filter(q => asked.has(q.id) && applies(q, state.known)));
  }, [state, asked]);
  const screen = screens[Math.min(screenIdx, Math.max(0, screens.length - 1))];

  /* ── The first leads, found on the spot ──
   *
   * Leaving the last screen of the finder's questions (who, where, how many)
   * stops on FirstLeads, which runs the search in front of the customer,
   * before any more questions. Once per who-and-where: going back and forward
   * again without changing them does not search twice. */
  const FINDER_IDS = ['prospectTrades', 'prospectPlaces', 'prospectPerDay'];
  const [leadsOpen, setLeadsOpen] = useState(false);
  const leadsSeen = useRef('');
  const finderKey = state ? `${String(state.known.prospectTrades?.value ?? '')}|${String(state.known.prospectPlaces?.value ?? '')}` : '';
  const leadsDue = (): boolean => {
    if (!state || !screen || String(state.known.contactSource?.value ?? '') !== 'find') return false;
    if (!tradesOf(String(state.known.prospectTrades?.value ?? '')).length || !placesOf(String(state.known.prospectPlaces?.value ?? '')).length) return false;
    const here = screen.questions.some(q => FINDER_IDS.includes(q.id));
    const later = screens.slice(screenIdx + 1).some(sc => sc.questions.some(q => FINDER_IDS.includes(q.id)));
    return here && !later && leadsSeen.current !== finderKey;
  };

  /* ── The business, as the blueprint needs to name it ── */
  const company = useMemo(() => {
    if (!state) return '';
    const b = String(state.known.business?.value ?? '');
    if (b.startsWith('existing:')) return portfolios.find(p => p.id === b.slice(9))?.name ?? '';
    if (b === 'workspace') return ws.workspace?.companyName ?? '';
    if (b === 'manual') return String(state.known.bizName?.value ?? '');
    if (profileDraft?.companyName) return profileDraft.companyName;
    /* Until the site is read, its name is the best guess at the business's —
       "pikeplumbing.co.uk" names a project better than nothing does. */
    try {
      const host = new URL(String(state.known.website?.value ?? '')).hostname.replace(/^www\./, '').split('.')[0];
      return host ? host.split(/[-_]/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : '';
    } catch { return ''; }
  }, [state, portfolios, ws, profileDraft]);

  /* ── This business's own booking page ──
     A new page (crm_booking_pages) in this business's name, never the page
     the account already has: the owner set up a roofing company in Texas and
     the preview showed — and would have rewritten — another company's page.
     Only the owner's availability (hours, zone, length) is carried over; the
     words, pictures and look start empty and are read from this business's
     own website by the editor. Its address follows the name until it is
     typed (Protron may learn the real name mid-chat). */
  const [bookingDraft, setBookingDraft] = useState<{ pageId: string; schedule: ScheduleAvailability; named: string; typed: boolean } | null>(null);
  useEffect(() => {
    if (!company) return;
    setBookingDraft(d => {
      if (!d) return { pageId: newBookingPageId(), schedule: freshBookingSchedule(accountSchedule, company), named: company, typed: false };
      if (!d.typed && d.named !== company) return { ...d, named: company, schedule: { ...d.schedule, slug: bookingSlugFor({ ...d.schedule, slug: '' }, company) } };
      return d;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company]);
  const bookingProps = bookingDraft ? {
    value: bookingDraft.schedule,
    onChange: (patch: Partial<ScheduleAvailability>) => setBookingDraft(d => (d ? { ...d, typed: d.typed || 'slug' in patch, schedule: { ...d.schedule, ...patch } } : d)),
    page: { pageId: bookingDraft.pageId, businessName: company },
  } : undefined;

  /* The client's own words for the template previews and the result preview:
     their name, one line of what they do, and their offer as the headline. */
  const brandWords = useMemo(() => {
    const first = (t: string) => (t.split(/(?<=[.!?])\s/)[0] ?? '').trim().slice(0, 120);
    const known = (id: string) => String(state?.known[id]?.value ?? '');
    const what = profileDraft?.description || known('bizWhat') || ws.workspace?.description || '';
    const offer = profileDraft?.offer || known('offer');
    return { name: company, tagline: first(what), heroTitle: first(offer), heroImage };
  }, [company, profileDraft, state, ws, heroImage]);
  /* A funnel is the usual recommendation — one focused page a campaign sends
     people to. A website only leads when there is no site at all and the
     project is about being found rather than about a campaign. */
  const hasSite = !!(String(state?.known.website?.value ?? '') || String(profileDraft?.website ?? '') || ws.workspace?.website);
  const prefersFunnel = hasSite || !state?.solutionKeys.some(k => /local-seo|blog|content/.test(k));

  const bp: Blueprint | null = useMemo(() => (state ? buildBlueprint(state, {
    companyName: company, website: String(state.known.website?.value ?? ''), files, links,
  }) : null), [state, company, files, links]);

  /* The list the wizard was opened from, for whichever project asks where its
     contacts are — applied again when the customer picks another solution. */
  const withPreset = useCallback((st: IntakeState): IntakeState => {
    if (!preset || !allQuestions(st).some(q => q.id === 'contactList')) return st;
    return {
      ...st,
      known: {
        ...st.known,
        contactSource: { value: 'list', source: 'you', note: 'the list you started from' },
        contactList: { value: preset.id, source: 'you', note: 'the list you started from' },
      },
    };
  }, [preset]);

  /* ── Understand ── */
  const runUnderstanding = useCallback(async (override?: string, pickOverride?: string[]) => {
    const prompt = (override ?? describe.prompt).trim();
    /* The solutions the customer chose — one card on the box, or any number
       combined on Protron's screen. A choice made by pressing a card outranks
       the AI's reading of the words; the AI's extra matches ride along. */
    const chosen = (pickOverride ?? describe.pickedKeys ?? (describe.picked ? [describe.picked] : []))
      .filter(k => k !== CUSTOM && solutionByKey(k));
    const urls = [...new Set([...links.map(l => l.url), ...urlsIn(prompt)])];
    const base = initialState(prompt, describe.picked || undefined, ws, files, links);
    const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
    const docs = files.filter(f => f.kind !== 'image');
    const imgs = files.filter(f => f.kind === 'image');
    const init: Stage[] = [
      { key: 'read', label: 'Understanding your request', state: 'now' },
      ...(urls.length ? [{ key: 'site', label: `Reading ${urls.map(host).slice(0, 2).join(' and ')}`, state: 'now' as const }] : []),
      ...(files.length ? [{ key: 'files', label: `Looking at ${[docs.length ? `${docs.length} document${docs.length === 1 ? '' : 's'}` : '', imgs.length ? `${imgs.length} image${imgs.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')}`, state: 'now' as const }] : []),
      { key: 'solutions', label: 'Checking Protected Central solutions', state: 'todo' },
      { key: 'templates', label: 'Searching workflow templates', state: 'todo' },
      { key: 'known', label: 'Checking what Protected Central already knows', state: 'todo' },
      { key: 'missing', label: 'Working out what is still needed', state: 'todo' },
    ];
    let cur = init;
    const mark = (key: string, patch: Partial<Stage>) => { cur = cur.map(s => (s.key === key ? { ...s, ...patch } : s)); setStages(cur); };
    setStages(cur);
    setUnderstood(false);
    setState(null);
    setProfile({ draft: null, readFor: '', reading: false, error: '' });

    /* Only a profile this request is plausibly about goes to the AI: the only
       one on file was sent before, and the model read a plumber into an
       electrician's request (audit H2). */
    const onFile = reusablePortfolio(prompt, ws, urls[0] ?? '')?.id;
    const r = await understand({ prompt, files, urls, portfolioId: onFile, candidates: base.solutionKeys });

    let st: IntakeState = base;
    let readProfile = '';
    if (r.ok && r.understanding) {
      const u = r.understanding;
      const aiKeys = tradeSafeKeys(prompt, u.solutionKeys.filter(k => solutionByKey(k)));
      let keys = aiKeys.length ? aiKeys : base.solutionKeys;
      if (chosen.length) keys = [...chosen, ...aiKeys.filter(k => !chosen.includes(k))].slice(0, Math.max(2, chosen.length));
      const known = extractKnown(prompt, keys, ws, files, links);
      const askedIds = new Set(allQuestions({ solutionKeys: keys, extraQuestions: [] }).map(q => q.id));
      for (const [id, v] of Object.entries(u.facts ?? {})) {
        const q = QUESTIONS[id];
        if (!q || !askedIds.has(id) || known[id]) continue;
        const clean = validValue(q, v);
        if (clean !== null && !(id === 'business' && String(clean).startsWith('existing:'))) {
          known[id] = { value: clean, source: 'ai', note: 'understood from what you gave me' };
        }
      }
      /* The finder searches business directories: "homeowners" from the AI is
         put right the same way as from the words (businessTypesFor). */
      if (known.prospectTrades?.source === 'ai') {
        const was = String(known.prospectTrades.value);
        const kinds = businessTypesFor(was, prompt);
        if (!kinds) delete known.prospectTrades;
        else if (kinds !== was) known.prospectTrades = { value: kinds, source: 'default', note: 'businesses that hire this kind of work — people like homeowners are not listed in business directories' };
      }
      const hasProfile = !!(u.profile?.companyName || u.profile?.description);
      if (hasProfile) {
        /* Remembered with what it was read from, so the business screen knows
           this site has already been read and does not read it twice. */
        setProfile({ draft: u.profile, readFor: urls.length ? urls[0] : docs.map(f => f.id).join(','), reading: false, error: '' });
        readProfile = u.profile.description || u.profile.companyName;
      }
      if (hasProfile && !known.business && askedIds.has('business')) {
        if (urls.length) {
          known.business = { value: 'website', source: 'link', note: `read from ${host(urls[0])}` };
          known.website = { value: urls[0], source: 'link', note: 'the website you gave' };
        } else if (docs.length) {
          known.business = { value: 'upload', source: 'file', note: `read from ${docs[0].name}` };
        }
      }
      const extra: Question[] = keys.includes(CUSTOM) || u.match === 'custom'
        ? u.extraQuestions.map(q => ({ ...q, group: 'custom' as const, type: q.type, need: q.need }))
        : [];
      st = {
        ...base,
        solutionKeys: keys,
        strength: chosen.length ? (keys.length > 1 ? 'partial' : 'strong') : (aiKeys.length ? u.match : base.strength),
        known,
        extraQuestions: extra,
        customWorkflows: u.customWorkflows ?? [],
        unsupported: u.unsupported ?? [],
        summary: u.summary || base.summary,
        name: u.name || '',
        objective: u.objective || '',
        understoodBy: 'ai',
      };
      mark('read', { state: 'done', detail: u.summary || undefined });
    } else {
      aiDown.current = r.noAi;
      /* Matched words, but the cards pressed still decide the solutions. */
      if (chosen.length) {
        st = { ...base, solutionKeys: chosen, strength: chosen.length > 1 ? 'partial' : 'strong', known: extractKnown(prompt, chosen, ws, files, links) };
      }
      mark('read', {
        state: 'warn',
        detail: r.noAi ? 'The AI is not available right now, so I matched your words to our solutions instead.' : `The AI could not be reached (${r.error}), so I matched your words instead.`,
      });
    }
    const siteSources = r.sources.filter(s => /^https?:/.test(s.what));
    const fileSources = r.sources.filter(s => !/^https?:/.test(s.what));
    if (urls.length) {
      const bad = siteSources.filter(s => !s.ok);
      mark('site', r.ok
        ? (bad.length ? { state: 'warn', detail: `Could not read ${bad.map(b => host(b.what)).join(', ')}: ${bad[0].error}` } : { state: 'done', detail: readProfile || undefined })
        : { state: 'warn', detail: 'Not read — it will be read again while the business workspace is built.' });
    }
    if (files.length) {
      const bad = fileSources.filter(s => !s.ok);
      mark('files', r.ok
        ? (bad.length ? { state: 'warn', detail: `${bad.map(b => `${b.what} (${b.error})`).join(', ')}` } : { state: 'done' })
        : { state: 'warn', detail: 'Kept for the build — spreadsheets and images are used either way.' });
    }

    /* The list the wizard was opened from, for whichever project asks where
       its contacts are. Set after the AI's facts, so a guess from the prompt
       ("find new ones") cannot overrule a list somebody chose by pressing a
       button on it. */
    st = withPreset(st);

    /* The four quick ones. Each is real work — a catalogue search, a template
       count, a look at the workspace, the question list — and each is shown
       finishing rather than all at once, so it can be read. */
    const names = st.solutionKeys.map(k => solutionByKey(k)?.label ?? k);
    mark('solutions', { state: 'now' }); await pause(220);
    mark('solutions', { state: 'done', detail: st.strength === 'custom' ? 'No ready-made solution fits exactly — this will be custom.' : names.join(' + ') });
    const draft = buildBlueprint(withDefaults(st), { companyName: '', website: '', files, links });
    const fromTemplates = draft.workflows.filter(w => w.origin === 'template').length;
    mark('templates', { state: 'now' }); await pause(220);
    mark('templates', {
      state: 'done',
      detail: fromTemplates
        ? `${fromTemplates} of ${TEMPLATE_COUNT} ready-made workflow templates fit — they will be personalised.`
        : draft.workflows.length ? 'None fit exactly, so the workflows will be built for this business workspace.' : 'Nothing recurring needed so far.',
    });
    mark('known', { state: 'now' }); await pause(220);
    const knownCount = Object.keys(st.known).length;
    mark('known', {
      state: 'done',
      detail: `${knownCount} thing${knownCount === 1 ? '' : 's'} already known${ws.portfolios.length ? ` · ${ws.portfolios.length} business profile${ws.portfolios.length === 1 ? '' : 's'} on file` : ''}`,
    });
    mark('missing', { state: 'now' }); await pause(220);
    const open = allQuestions(st).filter(q => applies(q, st.known) && !st.known[q.id]);
    mark('missing', { state: 'done', detail: open.length ? `${open.length} question${open.length === 1 ? '' : 's'} left` : 'Nothing — enough to draw up the plan' });

    setState(st);
    setUnderstood(true);
  }, [describe, files, links, ws, withPreset]);

  /* ── Correcting what was understood ──
   *
   * The screen used to offer a dropdown of solution names, which only helps
   * somebody who already knows the catalogue. Now the customer says what is
   * wrong. With the AI, the correction is an edit to the answers (the same
   * `refine` the blueprint uses, which may also restate the summary); when it
   * changes nothing, or there is no AI, the request is read again with the
   * correction added to it — the keyword path then sees the corrected words. */
  const [correcting, setCorrecting] = useState(false);
  const [correction, setCorrection] = useState<{ ok: boolean; text: string } | null>(null);
  const correct = useCallback(async (text: string) => {
    if (!state) return;
    setCorrecting(true); setCorrection(null);
    if (!aiDown.current) {
      const r = await refine({
        instruction: text,
        state: {
          solutionKeys: state.solutionKeys, answers: answersOf(state.known), summary: state.summary,
          name: state.name, objective: state.objective, request: state.prompt,
        },
      });
      if (r.noAi) aiDown.current = true;
      const ops = r.ops;
      const changes = !!ops && (Object.keys(ops.set ?? {}).length || ops.addSolutions?.length || ops.removeSolutions?.length || ops.summary || ops.name || ops.objective);
      if (r.ok && ops && changes) {
        setState(s => (s ? withPreset(applyOps(s, ops)) : s));
        setCorrection({ ok: true, text: r.reply || 'Done — updated.' });
        setCorrecting(false);
        return;
      }
    }
    const combined = `${describe.prompt.trim()}\n\nCorrection: ${text}`;
    setDescribe(d => ({ ...d, prompt: combined }));
    await runUnderstanding(combined);
    setCorrection({ ok: true, text: 'Read again with your correction.' });
    setCorrecting(false);
  }, [state, describe.prompt, runUnderstanding, withPreset]);

  /* A correction to who the finder looks for, from the first-leads screen.
     The AI edits only the two finder answers; without it, a sentence shaped
     like a search ("orthodontists in Fort Lauderdale") is read as one. */
  const correctLeads = useCallback(async (text: string): Promise<{ ok: boolean; said: string }> => {
    if (!state) return { ok: false, said: '' };

    /* A bare place ("virginia", "Fort Lauderdale") is where to look — no AI needed for that. */
    const bare = text.trim().replace(/[.!]+$/, '');
    if (/^[\p{L}][\p{L} .'-]{1,40}(,\s*[\p{L}][\p{L} .'-]{1,40})?$/u.test(bare) && bare.split(/\s+/).length <= 4
      && !/\b(instead|only|also|more|less|bigger|smaller|find|look|search|not|no|with|without|and)\b/i.test(bare)) {
      const place = bare.replace(/\b\p{Ll}/gu, c => c.toUpperCase());
      setState(s => (s ? { ...s, known: { ...s.known, prospectPlaces: { value: place, source: 'you', note: 'you changed this' } } } : s));
      return { ok: true, said: `Now searching in ${place}.` };
    }
    if (!aiDown.current) {
      /* Never left spinning: an AI that has not answered in 20 seconds is treated as unavailable for this one. */
      const r = await Promise.race([
        refine({
          instruction: `${text}\n(Only change prospectTrades — kinds of business, comma-separated — and prospectPlaces — towns, "; "-separated.)`,
          state: { request: state.prompt, answers: { prospectTrades: state.known.prospectTrades?.value, prospectPlaces: state.known.prospectPlaces?.value } },
        }),
        new Promise<Awaited<ReturnType<typeof refine>>>(res => window.setTimeout(() => res({ ok: false, noAi: false, reply: '', error: 'timeout' }), 20_000)),
      ]);
      if (r.noAi) aiDown.current = true;
      const set = Object.fromEntries(Object.entries(r.ops?.set ?? {}).filter(([id]) => id === 'prospectTrades' || id === 'prospectPlaces'));
      if (r.ok && Object.keys(set).length) {
        setState(s => (s ? applyOps(s, { set }) : s));
        return { ok: true, said: r.reply || 'Changed — searching again.' };
      }
      if (r.ok && r.reply) return { ok: false, said: r.reply };
    }
    const ask = parseAsk(text);
    if (ask && (ask.trade || ask.place)) {
      setState(s => {
        if (!s) return s;
        const known = { ...s.known };
        if (ask.trade) known.prospectTrades = { value: ask.trade, source: 'you', note: 'you changed this' };
        if (ask.place) known.prospectPlaces = { value: ask.place, source: 'you', note: 'you changed this' };
        return { ...s, known };
      });
      return { ok: true, said: `Now searching for ${ask.trade || 'the same businesses'}${ask.place ? ` in ${ask.place}` : ''}.` };
    }
    return { ok: false, said: 'I could not tell what to change. Try “dentists in Leeds” or “orthodontists instead”.' };
  }, [state]);

  /* ── Answering ── */
  const answer = useCallback((id: string, value: string | string[] | null, source: KnownSource = 'you') => {
    setState(s => {
      if (!s) return s;
      const known = { ...s.known };
      if (value === null) delete known[id];
      else if (Array.isArray(value) ? !value.length : !String(value).trim() && source === 'you' && QUESTIONS[id]?.need === 'optional') {
        known[id] = { value, source: 'you', note: 'skipped' };
      } else known[id] = { value, source, note: source === 'default' ? 'chosen for you' : undefined };
      return { ...s, known };
    });
  }, []);

  /* ── Finding the logo ──
   *
   * Asked of the website as soon as there is one — while the site is being
   * read for the profile, not as a separate chore — so by the time the logo
   * question comes round it usually has an answer. Found, it becomes a known
   * answer ("taken from your website") and the question is not asked; not
   * found, the question is asked with the upload button first. */
  const findLogo = useCallback(async (url: string, quiet = false) => {
    const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } })();
    logoLookedAt.current = url;
    setLogoFinding(true); setLogoError('');
    const r = await readLogoFromUrl(url);
    let error = '';
    if (r.success && r.logo) {
      const small = await shrinkLogo(r.logo);
      if (small.ok) {
        setLogo(l => ({ ...l, dataUrl: small.dataUrl, from: host }));
        setState(s => (s && (!s.known.logo || s.known.logo.source !== 'you' || s.known.logo.value === 'site')
          ? { ...s, known: { ...s.known, logo: { value: 'site', source: 'link', note: `found on ${host}` } } } : s));
      } else error = small.error;
    } else error = r.error || 'No logo was found on that site.';
    setLogoFinding(false);
    if (error && !quiet) setLogoError(error);
  }, []);

  const logoFile = useCallback(async (f: File) => {
    setLogoError('');
    const r = await logoFromFile(f);
    if (!r.ok) { setLogoError(r.error); return; }
    setLogo(l => ({ ...l, dataUrl: r.dataUrl, from: '' }));
  }, []);

  /* The client already on file may have a logo: that one is theirs, and is
     what the screens show until somebody finds or uploads another. Derived,
     not copied into state, so switching client switches the logo with it. */
  const chosenBusiness = String(state?.known.business?.value ?? '');
  const onFile = chosenBusiness.startsWith('existing:')
    ? String(portfolios.find(p => p.id === chosenBusiness.slice(9))?.profile?.logoUrl ?? '') : '';
  const shownLogo: LogoChoice = logo.dataUrl || !onFile ? logo : { ...logo, dataUrl: onFile, from: '' };

  /* The website to look on: the one given, or the one the profile says. */
  const logoSite = String(state?.known.website?.value ?? '') || String(profile.draft?.website ?? '')
    || (chosenBusiness.startsWith('existing:') ? String(ws.portfolios.find(p => p.id === chosenBusiness.slice(9))?.website ?? '') : '')
    || (chosenBusiness === 'workspace' ? ws.workspace?.website ?? '' : '');
  useEffect(() => {
    if (!state || !/^https?:\/\/[^/\s]+\.[^/\s]+/.test(logoSite) || logoLookedAt.current === logoSite || shownLogo.dataUrl) return;
    if (!designQuestions(state).some(q => q.id === 'logo')) return;
    const t = window.setTimeout(() => void findLogo(logoSite, true), 400);
    return () => window.clearTimeout(t);
  }, [state, logoSite, shownLogo.dataUrl, findLogo]);

  /* ── Reading the business, where it is given ── */
  const readingFor = useRef('');
  const readProfileNow = useCallback(async () => {
    if (!state) return;
    const business = String(state.known.business?.value ?? '');
    const source = profileSource(state, files);
    if (!source || readingFor.current === source) return;
    readingFor.current = source;
    setProfile(p => ({ ...p, reading: true, error: '' }));
    let draft: Record<string, string> | null = null;
    let error = '';
    if (business === 'website') {
      const r = await readPortfolioFromUrl(source);
      if (r.success && r.profile) draft = { ...(r.profile as Record<string, string>), website: source };
      else error = `Could not read that site${r.error ? ` — ${r.error}` : ''}. Check the address, or type the details in.`;
    } else {
      const docs = files.filter(f => f.kind === 'pdf' || f.kind === 'text');
      const u = await understand({ prompt: 'Describe the business in the attached document.', files: docs, urls: [], candidates: [] });
      if (u.ok && u.understanding?.profile) draft = { ...u.understanding.profile };
      else error = u.noAi ? 'The document could not be read without the AI. Type the details in instead.' : `Could not read the document${u.error ? ` — ${u.error}` : ''}.`;
    }
    readingFor.current = '';
    /* A reading that comes back is kept even with gaps: the empty fields are
       exactly what the screen then asks for. */
    setProfile({ draft, readFor: draft ? source : '', reading: false, error });
  }, [state, files]);

  const editProfile = useCallback((patch: Record<string, string>) => {
    if (!state) return;
    const source = profileSource(state, files);
    setProfile(p => ({ ...p, draft: { ...(p.draft ?? {}), ...patch }, readFor: source, error: '' }));
  }, [state, files]);

  /* Read the site once its address has settled — not on every keystroke, and
     not again once it has been read. */
  const source = state ? profileSource(state, files) : '';
  useEffect(() => {
    if (phase !== 'questions' || !source || profile.reading || profile.readFor === source || profile.error) return;
    if (String(state?.known.business?.value ?? '') === 'website' && !/^https?:\/\/[^/\s]+\.[^/\s]+/.test(source)) return;
    const t = window.setTimeout(() => void readProfileNow(), 900);
    return () => window.clearTimeout(t);
  }, [phase, source, profile.reading, profile.readFor, profile.error, readProfileNow, state]);

  /* A new address is a new question: forget the last one's failure. */
  useEffect(() => { setProfile(p => (p.error ? { ...p, error: '' } : p)); }, [source]);

  const gap = state ? profileGap(state, files, profile) : '';

  /* The business questions, asked again. Used when the reading came back
     short, and from Review if something about the business is still missing. */
  const businessIds = (st: IntakeState) => allQuestions(st).filter(q => q.group === 'business').map(q => q.id);

  /* ── Arriving with a plan from the site ──
   *
   * The visitor answered the site's questions and pressed "Build this in my
   * free account". The plan becomes the state; a mailbox is "not sure yet"
   * (the project is built and nothing sends until one is connected); and only
   * the required questions with no safe default — the business, mostly, when
   * they skipped it — are asked before the build runs by itself. */
  const seeded = useRef(false);
  const [autoBuild, setAutoBuild] = useState(false);
  useEffect(() => {
    if (!seed || seeded.current) return;
    seeded.current = true;
    setDescribe(d => ({ ...d, prompt: seed.prompt, picked: seed.picked }));
    const st = arrivalDefaults(withPreset(seedState(seed, ws)));
    setState(st);
    setUnderstood(true);
    /* No business given on the site (it is optional there) is a gap too: the
       project cannot be written about a business nobody named. */
    const gapNow = !st.known.business || profileGap(st, [], { draft: null, readFor: '', reading: false, error: '' });
    const ids = [...(gapNow ? allQuestions(st).filter(q => q.group === 'business').map(q => q.id) : []), ...stillNeeded(st)];
    if (ids.length) {
      setAsked(new Set(ids));
      setScreenIdx(0);
      setPhase('questions');
    } else setAutoBuild(true);
  }, [seed, ws, withPreset]);

  const startQuestions = () => {
    if (!state) return;
    const open = allQuestions(state).filter(q => !state.known[q.id]).map(q => q.id);
    /* Every design question goes on the list, answered or not relevant yet:
       whether it is shown is decided screen by screen from the answers, and a
       project gains its posts (and so a post layout) from an answer given on
       an earlier screen. Known ones are filtered out when the screen is drawn. */
    for (const id of DESIGN_QUESTION_IDS) if (!state.known[id] && !open.includes(id)) open.push(id);
    /* Known, and still shown: an audience is the one answer worth seeing
       before anybody is written to, and it is one press to change. */
    if (state.known.contactList && !open.includes('contactList')) open.push('contactList');
    /* Known is not the same as enough. A site that was read but did not say
       what the business is called still needs the business screen. */
    if (profileGap(state, files, profile)) open.unshift(...businessIds(state).filter(id => !open.includes(id)));
    setAsked(new Set(open));
    setScreenIdx(0);
    const first = screensOf(allQuestions(state).filter(q => open.includes(q.id) && applies(q, state.known)));
    setPhase(first.length ? 'questions' : 'blueprint');
  };

  /* ── Editing the blueprint ── */
  const edit = async (text: string) => {
    if (!state || !bp) return;
    setLog(l => [...l, { who: 'you', text }]);
    setEditing(true);
    let applied = false;
    if (!aiDown.current) {
      const snapshot = {
        solutionKeys: state.solutionKeys,
        answers: answersOf(withDefaults(state).known),
        workflows: bp.workflows.map(w => ({ key: w.key, name: w.name })),
        name: bp.name, objective: bp.objective,
      };
      const r = await refine({ instruction: text, state: snapshot });
      if (r.noAi) aiDown.current = true;
      const ops = r.ops;
      const changes = !!ops && (Object.keys(ops.set ?? {}).length || ops.addSolutions?.length || ops.removeSolutions?.length || ops.removeWorkflows?.length || ops.name || ops.objective);
      if (r.ok && ops && changes) {
        setState(s => (s ? applyOps(s, ops) : s));
        setLog(l => [...l, { who: 'ai', text: r.reply || 'Done — the blueprint is updated.' }]);
        applied = true;
      } else if (r.ok && r.reply && !parseEdit(text, state, bp)) {
        setLog(l => [...l, { who: 'bad', text: r.reply }]);
        setEditing(false);
        return;
      }
    }
    if (!applied) {
      const parsed = parseEdit(text, state, bp);
      if (parsed) {
        setState(s => (s ? applyOps(s, parsed.ops) : s));
        setLog(l => [...l, { who: 'ai', text: `Done: ${parsed.said}.` }]);
      } else {
        setLog(l => [...l, {
          who: 'bad',
          text: aiDown.current
            ? 'I could not work out what to change without the AI. Try something like "three posts a week", "remove LinkedIn", "add a blog every Friday" or "make approval mandatory".'
            : 'I could not work out what to change. Try saying it another way.',
        }]);
      }
    }
    setEditing(false);
  };

  const suggestions = useMemo(() => {
    if (!bp) return [];
    const out: string[] = [];
    const social = bp.workflows.find(w => w.channel === 'social');
    if (social) {
      out.push('Make it three posts a week');
      const plats = (social.nodes ?? []).map(n => n.config.platform).filter(Boolean);
      out.push(plats.includes('linkedin') ? 'Remove LinkedIn' : 'Add LinkedIn');
      if (!bp.workflows.some(w => w.channel === 'blog')) out.push('Add a blog every Friday');
      out.push('Create two image versions');
    }
    if (bp.design.some(d => d.label === 'Social posts')) out.push('Make the posts minimal with luxury colours');
    if (bp.channels.includes('shop')) out.push('Change the store theme to luxury');
    if (bp.channels.includes('email') && bp.outputs.some(o => /sequence/.test(o))) out.push('Make it a 3-email sequence');
    out.push('Make approval mandatory');
    return [...new Set(out)].slice(0, 5);
  }, [bp]);

  /* ── The plan's allowance, said on the blueprint ──
   *
   * A project bigger than the plan allows is said here, while the customer
   * can still take a workflow out, rather than at the build. Asked again when
   * the number of workflows changes. */
  const [planWarn, setPlanWarn] = useState('');
  const wfCount = bp?.workflows.length ?? 0;
  useEffect(() => {
    if (phase !== 'blueprint' || !wfCount) return;
    let alive = true;
    void (async () => {
      for (const [meter, need] of [['autopilot_projects', 1], ['workflows_per_project', wfCount]] as const) {
        const a = await checkAllowance(meter, need);
        if (!alive) return;
        if (!a.ok) {
          setPlanWarn(`${a.message}${a.upgrade ? ` ${a.upgrade.name} allows ${a.upgrade.limit < 0 ? 'unlimited' : a.upgrade.limit}.` : ''}`);
          return;
        }
      }
      setPlanWarn('');
    })();
    return () => { alive = false; };
  }, [phase, wfCount]);

  /* ── Connections: asked when the step is reached, not before ── */
  useEffect(() => {
    if (phase !== 'requirements' || ready || !bp) return;
    if (!bp.requirements.some(r => r === 'mailbox' || r === 'sms' || r === 'payments')) return;
    let alive = true;
    void checkReadiness().then(r => { if (alive) setReady(r); });
    return () => { alive = false; };
  }, [phase, ready, bp]);

  /* ── Build ── */
  const build = async () => {
    if (!state || !bp) return;
    const full = withDefaults(state);
    /* The website or funnel picked from the gallery, built in the client's
       name and theme colour. "ai" leaves the page to the planner. */
    const tplId = String(full.known.pageTemplate?.value ?? '');
    const template = TEMPLATE_CATALOG.find(t => t.id === tplId);
    const said = (id: string) => String(full.known[id]?.value ?? '');
    const pal = resolveTheme(said('theme') || DEFAULT_THEME, said('brandColor'), said('designStyle'));
    const input = {
      bp, state: full, files, portfolios, profileDraft, workspace: ws.workspace ?? null,
      logo: { ...shownLogo, answer: String(full.known.logo?.value ?? '') }, logoSite,
      page: template ? {
        template,
        brand: { name: brandWords.name || 'Your business', color: pal.accent, tagline: brandWords.tagline, heroTitle: brandWords.heroTitle, heroImage: brandWords.heroImage },
        urlName: cleanUrlPart(said('urlName')) || suggestUrlName(brandWords.name || company || ''),
        addWebsite, addFunnel,
      } : undefined,
      bookingPage: bookingDraft ? { pageId: bookingDraft.pageId, schedule: bookingDraft.schedule, businessName: company } : undefined,
    };
    setPhase('build');
    setSteps(planSteps(input));
    setSay(seed ? 'Building your Protected Central business workspace…' : 'I’m getting started.');
    if (seed) clearPendingPlan();
    const solution = bp.solutionKeys[0];
    trackKnown('autopilot_project_build_started', { solution });
    const r = await runBuild(input, (st, line) => { setSteps(st); if (line) setSay(line); });
    setResult(r);
    if (r.projectId) {
      trackKnown('autopilot_project_created', { solution });
      if (r.created.workflows > 0) trackKnown('first_workflow_created', { solution });
      /* Something real to look at: the first post or article, products in the
         shop — or, for a project whose work is its workflows, the workflows.
         A finder's first value is its first prospects (FinderLive). */
      if (r.first || r.created.products > 0 || (!r.finder && r.created.workflows > 0)) trackKnown('first_value_reached', { solution });
    }
    if (r.fatal) addNotification(r.fatal, 'error');
    else addNotification(`"${bp.name}" is built.`, 'success');
  };

  useEffect(() => {
    if (!autoBuild || !state || !bp) return;
    setAutoBuild(false);
    void build();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the seeded state is in
  }, [autoBuild, state, bp]);

  const buyDomains = !!result?.projectId && String(state?.known.mailbox?.value ?? '') === 'buy';

  /* Protron's instruction, approved: into the box, with the chosen solutions,
     and through the same Understand step a typed request takes. */
  const approveInstruction = () => {
    const prompt = intake.instruction.trim().slice(0, 4000);
    if (prompt.length < 8) return;
    const keys = intake.keys;
    setDescribe(d => ({ ...d, prompt, picked: keys[0] ?? '', pickedKeys: keys, voicePending: false }));
    setPhase('understand');
    setCorrection(null);
    void runUnderstanding(prompt, keys);
  };

  /* ── The footer ── */
  const blocker = (() => {
    if (phase === 'describe' && intake.step !== 'manual') {
      if (intake.busy === 'writing') return 'Writing your instruction…';
      if (intake.step === 'prompt' && intake.instruction.trim().length < 8) return 'The instruction is empty';
      if (intake.step === 'talk' && intake.first === 'talk' && !intake.brief.talk.some(t => t.role === 'user') && !intake.brief.custom.trim()) return 'Answer Protron first';
      return '';
    }
    if (phase === 'describe') {
      if (describe.voicePending) return 'Check the transcript first';
      if (describe.prompt.trim().length < 8 && !files.length) return describe.picked ? 'Say a little about what you want' : 'Describe what you want, or pick a solution';
      return '';
    }
    if (phase === 'understand') return correcting ? 'Fixing…' : understood ? '' : 'Understanding…';
    if (phase === 'questions' && leadsOpen) return '';
    if (phase === 'questions' && screen && state) return screenBlocker(screen, state, files, profile);
    return '';
  })();

  const next = () => {
    if (blocker) return;
    if (phase === 'describe' && intake.step === 'name') { intake.setStep('solutions'); return; }
    if (phase === 'describe' && intake.step === 'solutions') { intake.startTalk(); return; }
    if (phase === 'describe' && intake.step === 'talk') { void intake.write(); return; }
    if (phase === 'describe' && intake.step === 'prompt') { approveInstruction(); return; }
    if (phase === 'describe') { setPhase('understand'); setCorrection(null); void runUnderstanding(); return; }
    if (phase === 'understand') { startQuestions(); return; }
    if (phase === 'questions') {
      if (!leadsOpen && leadsDue()) { leadsSeen.current = finderKey; setLeadsOpen(true); return; }
      setLeadsOpen(false);
      if (screenIdx + 1 < screens.length) setScreenIdx(i => i + 1);
      /* The site's visitor approved the blueprint there; these were only
         the last answers it needed. */
      else if (seed) void build();
      else setPhase('blueprint');
      return;
    }
    if (phase === 'blueprint') { setPhase('requirements'); return; }
    if (phase === 'requirements') { setPhase('review'); return; }
    if (phase === 'review') {
      /* Checked once more before anything is written. Rather than a disabled
         button, it takes them to the screen where the answer goes. */
      if (gap && state) {
        const ids = businessIds(state);
        const nextAsked = new Set([...asked, ...ids]);
        setAsked(nextAsked);
        const list = screensOf(allQuestions(state).filter(q => nextAsked.has(q.id) && applies(q, state.known)));
        setScreenIdx(Math.max(0, list.findIndex(sc => sc.questions.some(q => q.id === 'business'))));
        setPhase('questions');
        return;
      }
      void build();
    }
  };

  /* ── Protron driving an approved plan ── */
  const [driving, setDriving] = useState(!!autoDrive);
  const [driveNote, setDriveNote] = useState('');
  const footRef = useRef<HTMLElement>(null);
  const nextRef = useRef(next);
  useEffect(() => { nextRef.current = next; });
  useEffect(() => {
    if (!driving) return;
    if (result) { setDriving(false); setDriveNote(''); pointerDone(); return; }
    if (building || phase === 'build' || phase === 'domains') return;
    if (blocker) {
      /* Waiting on the AI is waiting; a missing answer is the customer's. */
      const thinking = phase === 'understand' || (phase === 'describe' && intake.busy === 'writing');
      if (!thinking) {
        setDriving(false);
        setDriveNote(`I need you for this one: ${blocker.replace(/\.$/, '')}. Answer it and press the button — I carry on from there.`);
        pointerDone();
      }
      return;
    }
    const t = window.setTimeout(() => {
      void (async () => {
        const btn = footRef.current?.querySelector('button.wz-cta:not(:disabled)');
        if (btn) await clickAt(btn, 'Next step');
        nextRef.current();
      })();
    }, 1500);
    return () => window.clearTimeout(t);
  }, [driving, phase, screenIdx, blocker, building, result, leadsOpen, intake.step, intake.busy]);
  /* The customer pressing the button after a pause hands the wheel back. */
  const pressNext = () => {
    if (autoDrive && !driving && driveNote) { setDriveNote(''); setDriving(true); }
    next();
  };

  const back = () => {
    if (phase === 'describe') {
      if (intake.step === 'prompt') intake.setStep('talk');
      else if (intake.step === 'talk' && intake.first !== 'talk') intake.setStep('solutions');
      else if (intake.step === 'solutions') intake.setStep('name');
      else if (intake.step === 'manual' && !presetBox) intake.setStep(intake.first === 'manual' ? 'talk' : intake.first);
      return;
    }
    if (phase === 'understand') setPhase('describe');
    else if (phase === 'questions' && leadsOpen) { setLeadsOpen(false); leadsSeen.current = ''; }
    else if (phase === 'questions') { if (screenIdx > 0) setScreenIdx(i => i - 1); else setPhase('understand'); }
    else if (phase === 'blueprint') { if (screens.length) { setScreenIdx(screens.length - 1); setPhase('questions'); } else setPhase('understand'); }
    else if (phase === 'requirements') setPhase('blueprint');
    else if (phase === 'review') setPhase('requirements');
  };

  const close = () => {
    if (building) return;
    /* Cancelled on purpose: the plan is not offered again on every load. */
    if (seed) clearPendingPlan();
    if (result?.projectId) { onCreated(result.projectId); return; }
    onClose();
  };

  const ctaLabel = (() => {
    if (blocker) return blocker;
    if (phase === 'describe' && intake.step === 'name') return intake.brief.company.trim() ? 'Continue' : 'Continue without a name';
    if (phase === 'describe' && intake.step === 'solutions') return intake.keys.length || intake.brief.custom.trim() ? 'Continue with Protron' : 'Not sure — let Protron ask';
    if (phase === 'describe' && intake.step === 'talk') return 'Create my smart optimized prompt for AI Autopilot';
    if (phase === 'describe' && intake.step === 'prompt') return 'Approve and continue';
    if (phase === 'describe') return 'Continue';
    if (phase === 'understand') return screens.length || (state && allQuestions(state).some(q => applies(q, state.known) && !state.known[q.id])) ? 'Answer a few questions' : 'See the blueprint';
    if (phase === 'questions' && leadsOpen) return screenIdx + 1 < screens.length ? 'These look right — continue' : 'These look right — see the plan';
    if (phase === 'questions' && leadsDue()) return 'Find my first leads';
    if (phase === 'questions') return screenIdx + 1 < screens.length ? 'Next' : seed ? 'Build my business workspace' : 'See the blueprint';
    if (phase === 'blueprint') return 'Looks good — continue';
    if (phase === 'requirements') return 'Review';
    if (phase === 'review') return gap ? `First: ${gap.replace(/…$/, '').toLowerCase()}` : 'Build My AI Autopilot';
    return 'Continue';
  })();

  const phaseIndex = PHASES.findIndex(p => p.key.includes(phase));

  /* ── The companion pane ── */
  /* While Protron is interviewing, the pane is Protron's (owner, 2026-11-14:
     "on the right section … put an animated avatar of Protron there"): its
     living portrait, in the state of the chat, over what it has so far. */
  const withProtron = phase === 'describe' && intake.step !== 'manual';
  const protronState = intake.busy ? 'thinking' : intake.talkDone ? 'done' : 'idle';
  const side = (
    <aside className="np-side" aria-label={withProtron ? 'Protron, your AI Live Business Manager' : 'AI Autopilot'}>
      {withProtron ? (
        <div className="np-side-protron">
          <span className="np-side-avatar"><ProtronHero size={128} state={protronState} /></span>
          <b>Protron</b>
          <span className="np-side-role">Your AI Live Business Manager</span>
          <span className="np-side-status" data-state={protronState} role="status">
            <i aria-hidden="true" />
            {intake.busy === 'writing' ? 'Writing your smart optimized prompt…'
              : intake.busy ? 'Thinking about your business…'
                : intake.talkDone ? 'Finished understanding your business'
                  : 'Listening — answer in the chat'}
          </span>
        </div>
      ) : (
      /* Protron throughout, not the older two-eyed AI Autopilot bot (owner,
         2026-11-15: "show the true bot there"), with the business it is
         working for named under it. */
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <ProtronHero size={64} state={phase === 'build' ? (result ? 'done' : 'working') : (phase === 'understand' && !understood) || editing ? 'thinking' : 'idle'} />
        <span style={{ minWidth: 0 }}>
          <b style={{ display: 'block', fontSize: 14, color: '#17191c' }}>Protron · AI Autopilot</b>
          {company && <span className="np-side-for" data-testid="side-company" key={company}>For <b>{company}</b></span>}
          <span style={{ display: 'block', fontSize: 12, color: '#6b7280', lineHeight: 1.45 }}>
            {phase === 'describe' ? 'Tell me the result. I’ll work out how.'
              : phase === 'understand' ? (understood ? 'Here’s what I took from that.' : 'Reading everything you gave me…')
                : phase === 'questions' ? 'Only what I still need.'
                  : phase === 'blueprint' ? 'Tell me anything to change.'
                    : phase === 'build' ? (result ? 'Done. It keeps running without this open.' : 'Building it now — every tick is a real record.')
                      : 'Almost there.'}
          </span>
        </span>
      </div>
      )}

      {withProtron && (
        <div style={{ display: 'grid', gap: 8 }}>
          <span style={{ fontSize: 11.5, fontWeight: 800, color: '#6b7280', letterSpacing: '0.05em' }}>WHAT PROTRON HAS SO FAR</span>
          {/* Keyed by the name: a correction mid-chat ("it's for another company") flashes as it changes. */}
          <span key={intake.brief.company.trim()} className="np-side-biz" data-testid="side-company" style={{ fontSize: 13, color: '#334155' }}><b>Business:</b> {intake.brief.company.trim() || '—'}</span>
          <span style={{ fontSize: 13, color: '#334155', overflowWrap: 'anywhere' }}><b>Website:</b> {intake.brief.website.trim() || (intake.brief.nature.trim() ? 'none — described instead' : '—')}</span>
          {(intake.brief.place ?? '').trim() && <span style={{ fontSize: 13, color: '#334155' }}><b>Customers in:</b> {intake.brief.place}</span>}
          <span style={{ fontSize: 13, color: '#334155' }}><b>Answers:</b> {intake.brief.talk.filter(t => t.role === 'user').length}</span>
          <SolutionChips brief={intake.brief} setBrief={intake.setBrief} />
          <span style={{ fontSize: 12, color: '#6b7280', lineHeight: 1.5, marginTop: 6 }}>Nothing is saved until you approve the instruction and build the business workspace.</span>
        </div>
      )}

      {phase === 'describe' && intake.step === 'manual' && (
        <div style={{ display: 'grid', gap: 8 }}>
          <span style={{ fontSize: 11.5, fontWeight: 800, color: '#6b7280', letterSpacing: '0.05em' }}>A GOOD REQUEST SAYS</span>
          {['The result you want', 'How often, if it repeats', 'Where it should end up', 'Anything I should read — attach it'].map(t => (
            <span key={t} style={{ fontSize: 13, color: '#334155' }}>• {t}</span>
          ))}
          <span style={{ fontSize: 11.5, fontWeight: 800, color: '#6b7280', letterSpacing: '0.05em', marginTop: 8 }}>TRY ONE</span>
          {EXAMPLES.map(e => (
            <button key={e} type="button" className="np-tool" style={{ textAlign: 'left', borderRadius: 12, fontSize: 12.5, fontWeight: 500 }}
              onClick={() => setDescribe(d => ({ ...d, prompt: e, voicePending: false }))}>{e}</button>
          ))}
        </div>
      )}

      {state && (phase === 'questions' || phase === 'requirements' || phase === 'review') && (
        <div style={{ display: 'grid', gap: 7 }}>
          <span style={{ fontSize: 13, color: '#17191c', lineHeight: 1.5, fontWeight: 600 }}>{state.summary}</span>
          <span style={{ fontSize: 11.5, fontWeight: 800, color: '#6b7280', letterSpacing: '0.05em', marginTop: 6 }}>WHAT I KNOW SO FAR</span>
          {Object.entries(state.known).filter(([id]) => QUESTIONS[id]).slice(0, 12).map(([id, k]) => {
            const q = QUESTIONS[id];
            const text = describeAnswer(q, k.value, portfolios, lists);
            if (!text) return null;
            return (
              <span key={id} style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.45 }}>
                <b style={{ color: '#17191c' }}>{text}</b> <span style={{ color: '#8b93a3' }}>— {q.prompt.replace(/\?$/, '').toLowerCase()}</span>
              </span>
            );
          })}
        </div>
      )}

      {phase === 'build' && result?.projectId && bp && (bp.manual.length > 0 || bp.setup.some(s => s.by === 'you')) && (
        <div style={{ display: 'grid', gap: 7 }}>
          <span style={{ fontSize: 11.5, fontWeight: 800, color: '#6b7280', letterSpacing: '0.05em' }}>WHAT IS YOURS TO DO</span>
          {[...bp.setup.filter(s => s.by === 'you').map(s => s.label), ...bp.manual].map(t => (
            <span key={t} style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>• {t}</span>
          ))}
        </div>
      )}

      {phase === 'blueprint' && bp && (
        <EditPanel log={log} busy={editing} suggestions={suggestions} onSend={t => void edit(t)} />
      )}
    </aside>
  );

  return (
    <WizardBackdrop label="New business workspace" onClose={close}>
      <div className="wz-card np-card" data-chat={phase === 'describe' && intake.step === 'talk' ? '1' : '0'} onKeyDown={e => { if (e.key === 'Escape') close(); }}>
        <header className="np-head">
          <button type="button" onClick={close} disabled={building} style={{
            background: 'none', border: 0, padding: '4px 2px', cursor: building ? 'default' : 'pointer',
            color: building ? '#c3c9d4' : '#6b7280', fontSize: 14.5, fontFamily: 'inherit', fontWeight: 500, flexShrink: 0,
          }}>
            {result?.projectId ? 'Done' : 'Cancel'}
          </button>
          <nav className="np-phases" aria-label="Progress">
            {PHASES.map((p, i) => (
              <span key={p.label} className="np-phase" data-state={i === phaseIndex ? 'now' : i < phaseIndex ? 'done' : 'todo'}
                aria-current={i === phaseIndex ? 'step' : undefined}>
                <span className="np-phase-dot" /> <span className="np-phase-label">{p.label}</span>
              </span>
            ))}
          </nav>
          <span style={{ width: 46, flexShrink: 0 }} aria-hidden />
        </header>

        <div className="np-body">
          <main className="np-main">
            <div key={`${phase}-${screenIdx}-${leadsOpen ? 'leads' : ''}`} className="np-rise">
              {phase === 'describe' && intake.step !== 'manual' && (
                <ProtronIntake p={intake} onManual={() => intake.setStep('manual')} />
              )}
              {phase === 'describe' && intake.step === 'manual' && (
                <Describe value={describe} onChange={setDescribe} onError={m => addNotification(m, 'error')} carried={!!seedPrompt && describe.prompt.trim() === seedPrompt.slice(0, 4000).trim()} />
              )}
              {phase === 'understand' && (
                <Understanding
                  stages={stages} state={state} finished={understood} portfolios={ws.portfolios} lists={lists}
                  onCorrect={t => void correct(t)} correcting={correcting} correction={correction}
                  onToggleAddon={key => setState(s => {
                    if (!s) return s;
                    const on = s.solutionKeys.includes(key);
                    const keys = on ? s.solutionKeys.filter(k => k !== key) : [...s.solutionKeys.filter(k => k !== CUSTOM), key];
                    if (!keys.length) return s;
                    /* What the request already says about the added solution's questions is read again for it. */
                    const fresh = on ? {} : extractKnown(s.prompt, keys, ws, files, links);
                    const known = { ...fresh, ...s.known };
                    return withPreset({ ...s, solutionKeys: keys, known, strength: keys.length > 1 ? 'partial' : s.strength });
                  })}
                  openGroups={state ? [...new Set(allQuestions(state).filter(q => applies(q, state.known) && !state.known[q.id]).map(q => q.group))] : []}
                  /* Screens, not questions: the next screen counts "1 OF 12", and
                     "Next: 21 quick questions" before it read as a mistake (live
                     check, 2026-11-18). */
                  questionCount={state ? (allQuestions(state).some(q => applies(q, state.known) && !state.known[q.id]) ? screens.length : 0) : 0}
                  onChangeSolution={keys => setState(s => {
                    if (!s) return s;
                    const known = { ...extractKnown(s.prompt, keys, ws, files, links) };
                    for (const [id, k] of Object.entries(s.known)) if (!known[id]) known[id] = k;
                    return withPreset({
                      ...s, solutionKeys: keys, strength: keys[0] === CUSTOM ? 'custom' : 'strong', known,
                      summary: keys[0] === CUSTOM ? 'Built from scratch around what you described.' : `You chose ${solutionByKey(keys[0])?.label}.`,
                    });
                  })}
                />
              )}
              {phase === 'questions' && seed && screenIdx === 0 && (
                <p className="np-seed-note" style={{ margin: '0 0 16px', padding: '12px 14px', borderRadius: 14, background: '#f1effe', color: '#3b2fa8', fontSize: 13.5, lineHeight: 1.5 }}>
                  <b>Your plan from the website is here.</b> {screens.length === 1 ? 'One thing' : `${screens.length} things`} it could not ask before you had an account — then it builds.
                </p>
              )}
              {phase === 'questions' && state && leadsOpen && (
                <FirstLeads
                  trades={tradesOf(String(state.known.prospectTrades?.value ?? ''))}
                  places={placesOf(String(state.known.prospectPlaces?.value ?? ''))}
                  perDay={String(withDefaults(state).known.prospectPerDay?.value ?? '20')}
                  onCorrect={correctLeads}
                  onAdd={(what, value) => setState(s => {
                    if (!s) return s;
                    const id = what === 'place' ? 'prospectPlaces' : 'prospectTrades';
                    const sep = what === 'place' ? '; ' : ', ';
                    const cur = String(s.known[id]?.value ?? '').split(sep.trim()).map(x => x.trim()).filter(Boolean);
                    /* Appended, not swapped: the first search stays the one the finder starts with. */
                    if (cur.some(x => x.toLowerCase() === value.toLowerCase())) return s;
                    const known = { ...s.known, [id]: { value: [...cur, value].join(sep), source: 'you' as const, note: 'you added this' } };
                    return { ...s, known };
                  })} />
              )}
              {phase === 'questions' && state && screen && !leadsOpen && (
                <Questions
                  design={{
                    logo: { logo: shownLogo, website: logoSite, finding: logoFinding, error: logoError }, onFind: u => void findLogo(u), onFile: f => void logoFile(f),
                    brand: brandWords, prefer: prefersFunnel ? 'funnel' : 'website', hasSite, hasPage: designKindsOf(state).includes('page'),
                    background: { ...background, stock: stockPhoto }, onBackground: mode => setBackground(b => ({ ...b, mode, error: '' })), onBackgroundFile: f => void backgroundFile(f),
                  }}
                  screen={screen} state={state} ws={ws} files={files} answer={answer} company={company} booking={bookingProps}
                  profile={profile} onProfile={editProfile} onReadProfile={() => { setProfile(p => ({ ...p, error: '' })); void readProfileNow(); }}
                  onFiles={(atts: Attachment[]) => setDescribe(d => ({ ...d, files: [...d.files, ...atts] }))}
                  onLink={url => setDescribe(d => ({ ...d, links: [...d.links.filter(l => l.url !== url), { url, role: 'reference' }] }))}
                  index={screenIdx} total={screens.length}
                />
              )}
              {phase === 'blueprint' && bp && (
                <>
                  {planWarn && (
                    <div className="np-plan-warn" role="alert">
                      <b>Your plan’s allowance:</b> {planWarn} <a href="/billing" target="_blank" rel="noopener noreferrer">See plans</a>
                      <span style={{ display: 'block', marginTop: 4, color: '#92400e' }}>Take a workflow out by telling AI Autopilot on the right (“remove the blog”), or upgrade — nothing is built until it fits.</span>
                    </div>
                  )}
                  <BlueprintView bp={bp} onRename={name => setState(s => (s ? { ...s, name } : s))} />
                  {bp.workflows.some(w => w.key === 'finder') && (
                    <FinderReview trades={String(state?.known.prospectTrades?.value ?? '')} places={String(state?.known.prospectPlaces?.value ?? '')}
                      onAnswer={(id, v) => answer(id, v, 'you')} />
                  )}
                  {/* The booking page the emails will link to, when this project uses ours — editable here as on the question. */}
                  {bp.requirements.includes('bookingPage') && (
                    <div style={{ marginTop: 18 }}><BookingSetup business={company} website={logoSite} {...bookingProps} /></div>
                  )}
                  {(() => {
                    const said = (id: string) => String(withDefaults(state!).known[id]?.value ?? '');
                    return (
                      <div style={{ marginTop: 18 }}>
                        <ResultPreview bp={bp} brand={brandWords}
                          palette={resolveTheme(said('theme') || DEFAULT_THEME, said('brandColor'), said('designStyle'))}
                          logo={said('logo') === 'none' ? '' : shownLogo.dataUrl}
                          templateId={said('pageTemplate')} pageLayout={said('pageLayout')} audience={said('audience') || String(profileDraft?.audience ?? '')}
                          emailLayout={said('emailLayout')} booking={bp.requirements.includes('bookingPage')} />
                      </div>
                    );
                  })()}
                  <div className="np-only-narrow" style={{ marginTop: 20, padding: 16, borderRadius: 18, background: '#f7f6ff', border: '1px solid #e2ddff' }}>
                    <EditPanel log={log} busy={editing} suggestions={suggestions} onSend={t => void edit(t)} />
                  </div>
                </>
              )}
              {phase === 'requirements' && bp && (
                <Requirements ids={bp.requirements} ready={ready} mailboxPlan={String(state?.known.mailbox?.value ?? '')} finder={finderSpecOf(bp.workflows)} />
              )}
              {phase === 'review' && bp && <Review bp={bp} />}
              {phase === 'build' && <Build business={company} steps={steps} say={say} result={result} reach={(bp?.workflows ?? []).filter(w => w.sends).map(w => ({ name: w.name, nodes: w.nodes }))} flows={(bp?.workflows ?? []).map(w => ({ name: w.name, nodes: w.nodes }))} />}
              {phase === 'domains' && result?.projectId && (
                <DigitalSetupStep
                  companyName={company}
                  contactEmail={getSession()?.user?.email ?? ''}
                  projectId={result.projectId}
                  onOrder={() => { addNotification('Order placed. Watch it build.', 'success'); onCreated(result.projectId); }}
                />
              )}
            </div>
          </main>
          {side}
        </div>

        {autoDrive && (driving || driveNote) && (
          <div className="np-drive" role="status" aria-live="polite">
            <Sparkles size={14} />
            <span>{driving ? 'Protron is building your approved plan, step by step.' : driveNote}</span>
            {driving && <button type="button" className="np-back" onClick={() => { setDriving(false); setDriveNote('Stopped — carry on yourself whenever you like, or press the button to let me continue.'); pointerDone(); }}>Stop</button>}
          </div>
        )}
        <footer className="np-foot" ref={footRef}>
          {(['understand', 'questions', 'blueprint', 'requirements', 'review'].includes(phase)
            || (phase === 'describe' && intake.step !== 'name' && intake.step !== intake.first && !(intake.step === 'manual' && presetBox))) && (
            <button type="button" className="np-back" onClick={back} style={{ marginRight: 'auto' }}>
              <ArrowLeft size={15} /> <span className="np-back-label">Back</span>
            </button>
          )}
          {phase === 'build' ? (
            result ? (
              <>
                {buyDomains && (
                  <button type="button" className="np-back" onClick={() => setPhase('domains')}>
                    <Mail size={15} /> Choose domains and mailboxes
                  </button>
                )}
                {result.projectId && (
                  <WizardCta onClick={() => onCreated(result.projectId)} label="Open the business workspace" icon={<ArrowRight size={15} />} />
                )}
                {!result.projectId && <WizardCta onClick={() => { setResult(null); setPhase('review'); }} label="Back to the review" icon={<ArrowLeft size={15} />} />}
              </>
            ) : (
              <WizardCta onClick={() => undefined} disabled label="Building…" icon={<Loader size={15} className="spin" />} />
            )
          ) : phase === 'domains' ? (
            <button type="button" className="np-back" onClick={() => onCreated(result?.projectId)}>Skip for now — open the business workspace</button>
          ) : (
            <WizardCta
              onClick={pressNext}
              disabled={!!blocker}
              title={blocker || undefined}
              label={ctaLabel}
              icon={phase === 'understand' && !understood ? <Loader size={15} className="spin" />
                : phase === 'review' ? <Hammer size={15} />
                  : phase === 'describe' ? <Sparkles size={15} /> : <ArrowRight size={15} />}
            />
          )}
        </footer>
      </div>
    </WizardBackdrop>
  );
}
