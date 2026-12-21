/**
 * Protron at work inside one screen of a live view on the sun dashboard.
 *
 * Every open window can have Protron working in each of its screens at the same time: one of these
 * runs per screen, each with its own pointer, so the customer sees the AI Live Business Manager
 * busy in several places at once rather than one task after another.
 *
 * What it does is real and stays inside Protron's rules (docs/claude/protron.md):
 *   - It reads the screen's shape in the frame (screen.ts readScreen: labels and states, never
 *     values) and points at what it reads.
 *   - Where the screen has a form, it asks the AI (brain.ts think, through /api/ai.php: counted,
 *     capped and allowance-checked) what to change to improve this piece of work, and only a
 *     `fill_form` that passes checkCall is carried out: the boxes are typed into visibly, in the
 *     real page, and nothing is saved, sent or published.
 *   - It then points at the control that is the customer's to press (save, send, publish,
 *     approve) and says so. That press stays theirs.
 * Without the AI it says why and still reads and points; it never pretends to have changed
 * anything. One pass per screen each time Protron is handed the window: no loop that spends
 * the allowance while nobody looks.
 */
import { think } from '../../services/protron/brain';
import { checkCall, type Who } from '../../services/protron/actions';
import { controlNameOf, customerControls, describeScreen, fieldIn, fillField, readScreen, restoreFields } from '../../services/protron/screen';
import type { WorkItem, Workspace } from './types';

export interface PanePointer { x: number; y: number; label: string }

export interface PaneJob {
  frame: HTMLIFrameElement;
  workspace: Workspace;
  item: WorkItem;
  serviceName: string;
  /** The screen's title bar ("Campaign editor", "Results"). */
  tabLabel: string;
  who: Who;
  signal: AbortSignal;
  /** Protron's pointer in the frame's own CSS pixels (the view scales it), or null to hide it. */
  onPointer: (p: PanePointer | null) => void;
  /** What Protron is doing in this screen now, in one line. */
  onStatus: (s: { working: boolean; line: string }) => void;
  /** A line for "What Protron is doing". */
  onStep?: (text: string, kind: 'work' | 'done' | 'stop') => void;
}

export interface PaneResult {
  /** What was in each box before, for Undo (restoreFields in the same frame). */
  undo: { key: string; previous: string }[];
  changed: string[];
}

const WORD = { good: 'on track', watch: 'being watched', bad: 'needs work' } as const;
/* the customer's button: a short name that starts with the act (not a card whose words happen to contain "send") */
const YOURS = /^(save|update|publish|send|launch|approve|schedule|post|apply|confirm|go live|activate)\b/i;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((res, rej) => {
  const t = window.setTimeout(res, ms);
  signal.addEventListener('abort', () => { window.clearTimeout(t); rej(new DOMException('stopped', 'AbortError')); }, { once: true });
});

/** The frame's page, once it has rendered something worth reading (or null after ~12 s). */
async function pageOf(frame: HTMLIFrameElement, signal: AbortSignal): Promise<Document | null> {
  for (let i = 0; i < 48; i++) {
    let doc: Document | null;
    try { doc = frame.contentDocument; } catch { return null; /* another origin: not ours to read */ }
    if (doc && doc.readyState !== 'loading' && doc.body && doc.location.href !== 'about:blank') {
      const s = readScreen(doc);
      if (s.fields.length || s.headings.length) { await sleep(500, signal); return doc; }
    }
    await sleep(250, signal);
  }
  return null;
}

function pointAtEl(el: Element | null | undefined, label: string, job: PaneJob): void {
  if (!el) return;
  const r = el.getBoundingClientRect();
  job.onPointer({ x: r.left + Math.min(r.width - 6, 40), y: r.top + r.height * 0.6, label });
}

export async function runPaneJob(job: PaneJob): Promise<PaneResult> {
  const { frame, signal, workspace: ws, item } = job;
  const out: PaneResult = { undo: [], changed: [] };
  const say = (line: string, working = true) => job.onStatus({ working, line });
  try {
    say(`Opening ${job.tabLabel}…`);
    const doc = await pageOf(frame, signal);
    if (!doc) { say(`${job.tabLabel} did not open, so I left it alone.`, false); job.onPointer(null); return out; }

    /* reading: the pointer goes over what it reads, heading by heading */
    say(`Reading ${job.tabLabel}`);
    const heads = [...doc.querySelectorAll('main h1, main h2, main h3, [role="dialog"] h2, [role="dialog"] h3')].slice(0, 3);
    for (const h of heads) { pointAtEl(h, 'Reading', job); await sleep(700, signal); }

    const snap = readScreen(doc);
    let note = '';
    if (snap.fields.length && job.who.hands !== false) {
      say(`Working out what to change in ${job.tabLabel}`);
      job.onStep?.(`${ws.name}: working on “${item.name}” in ${job.tabLabel}`, 'work');
      const instruction = [
        `You are working inside the "${job.tabLabel}" screen of ${job.serviceName} for the business workspace "${ws.name}" (${ws.kind}).`,
        `The piece of work is "${item.name}". Its number: ${item.metric}; it is ${WORD[item.status]}.`,
        item.note ? `What the results say: ${item.note}` : '',
        'Improve it with fill_form, using only box keys listed under SCREEN, and only boxes whose wording would improve the result (subject lines, headings, descriptions, calls to action).',
        'Leave addresses, prices, dates and who it goes to as they are. Never save, send or publish. Reply with one short sentence saying what you changed.',
      ].filter(Boolean).join(' ');
      const r = await think([{ id: `pane-${Date.now()}`, role: 'user', text: instruction, at: Date.now() }], {
        who: job.who, path: frame.contentWindow?.location.pathname ?? '', pageTitle: job.tabLabel,
        business: { name: ws.name, about: ws.kind }, screen: describeScreen(snap),
      });
      if (signal.aborted) throw new DOMException('stopped', 'AbortError');
      if (r.offline || r.error) {
        note = `I can’t write here right now${r.reason ? ` — ${r.reason}` : ''}.`;
      } else {
        for (const call of r.actions) {
          if (call.name !== 'fill_form' || !checkCall(call, job.who).ok) continue;
          for (const [key, value] of Object.entries((call.args.fields ?? {}) as Record<string, unknown>)) {
            if (signal.aborted) throw new DOMException('stopped', 'AbortError');
            if (typeof value !== 'string' || !fieldIn(doc, key)) continue;
            say(`Typing into ${job.tabLabel}`);
            const res = await fillField(key, value, { doc, onPoint: (el, label) => pointAtEl(el, label, job) });
            if (res.ok) { out.undo.push({ key, previous: res.previous }); out.changed.push(res.label); }
            await sleep(350, signal);
          }
        }
        note = out.changed.length ? (r.reply || '').slice(0, 160) : 'Nothing here needed changing.';
      }
    }

    /* the customer's button: pointed at, never pressed */
    const mineToPress = customerControls(doc);
    const btn = mineToPress.find(el => { const n = controlNameOf(el); return n.length <= 28 && YOURS.test(n); }) ?? null;
    const name = btn ? controlNameOf(btn).slice(0, 30) : '';
    if (btn) pointAtEl(btn, `Yours: “${name}”`, job); else job.onPointer(null);
    const line = out.changed.length
      ? `Typed ${out.changed.length} change${out.changed.length === 1 ? '' : 's'} (${out.changed.slice(0, 3).join(', ')}). Nothing saved${name ? ` — press “${name}” if you agree` : ''}.`
      : `${note ? `${note} ` : ''}${snap.fields.length ? '' : `Read it: ${item.metric}. `}${name ? `“${name}” is yours to press.` : 'Watching it.'}`;
    say(line.trim(), false);
    job.onStep?.(`${ws.name}: ${line.trim()}`, out.changed.length ? 'done' : 'stop');
    return out;
  } catch (e) {
    if ((e as Error).name === 'AbortError') { job.onPointer(null); return out; }
    say('Something went wrong in this screen, so I stopped.', false);
    job.onPointer(null);
    return out;
  }
}

/** Puts back what Protron typed in one screen. */
export async function undoPane(frame: HTMLIFrameElement, undo: PaneResult['undo']): Promise<number> {
  const doc = frame.contentDocument;
  return doc ? restoreFields([...undo].reverse(), doc) : 0;
}
