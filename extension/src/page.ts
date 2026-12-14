/**
 * Injected into the customer's tab (chrome.scripting, the extension's
 * isolated world): reads the page's shape, fills boxes, presses buttons,
 * scrolls — visibly, so the customer always sees what Protron is doing.
 *
 * Modelled on the app's own src/services/protron/screen.ts (readScreen,
 * fillField, findControl) but for any website, so it reads the whole page
 * rather than the app's <main>, keys boxes by id / name / path, and handles
 * radios and contenteditable editors (Gmail, LinkedIn) too.
 *
 * What it never touches (docs/claude/extension.md, Rules): password boxes,
 * card boxes (autocomplete cc-*), one-time codes, hidden inputs — neither
 * read nor filled, whatever the panel asks. File pickers are listed (their
 * question and the types they take) and take only a file from Protron's
 * folder, by attach(), after the customer's yes in the panel. A box's value
 * is never read either: the shape says only whether it is filled.
 *
 * A press is judged again here, on the control's words as they read now
 * (pressRules.ts, shared with the app and the server): a button that changed
 * its words since the model saw it is refused, not pressed.
 */
import { approvedPressSafety, pressSafety, type PressKind } from '../../src/services/protron/pressRules';

export interface PageField { key: string; label: string; kind: string; filled: boolean; required: boolean; options?: string[] }
export interface PageShape { headings: string[]; fields: PageField[]; buttons: string[]; messages: string[] }
export interface PageReading { shape: PageShape; text: string; url: string; title: string }
export interface Outcome { ok: boolean; label: string; message: string }

export interface PageApi {
  read(): PageReading;
  fill(key: string, value: string): Promise<Outcome>;
  press(label: string, approved: boolean): Promise<Outcome>;
  scroll(to: string): Promise<Outcome>;
  attach(key: string, file: { name: string; type: string; b64: string }): Promise<Outcome>;
}

declare global { var __protronPage: PageApi | undefined }

const TEXT_MAX = 6000;
const SECRET = /pass(word|code|wd)?\b|card ?(number|no)|cvc|cvv|csc|security code|iban|sort code|routing|ssn|social security|secret|api.?key|token|otp|2fa|one.?time|verification code/i;
const SKIP_TYPES = new Set(['password', 'hidden', 'file', 'submit', 'button', 'image', 'reset', 'range', 'color']);
const SECRET_AUTOCOMPLETE = /^(cc-|one-time-code|current-password|new-password)/;
const OURS = 'data-protron-ui';

const clean = (s: string | null | undefined, max = 60): string => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const KEY_OK = /^[\w.:-]{1,80}$/;

function visible(el: Element): boolean {
  if (el.closest(`[${OURS}]`)) return false;
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
  const r = (el as HTMLElement).getClientRects();
  if (!r.length || r[0].width <= 0 || r[0].height <= 0) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.02;
}

/** The part of the page the customer is working in: the open dialog when there is one. */
function scope(): ParentNode {
  const dialogs = [...document.querySelectorAll('[aria-modal="true"], [role="dialog"], dialog[open]')].filter(visible);
  return dialogs[dialogs.length - 1] ?? document.body;
}

function labelOf(el: HTMLElement): string {
  const aria = el.getAttribute('aria-label');
  if (clean(aria)) return clean(aria);
  const by = el.getAttribute('aria-labelledby');
  if (by) { const t = by.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' '); if (clean(t)) return clean(t); }
  if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l && clean(l.textContent)) return clean(l.textContent); }
  /* A radio's own label is one choice; the group's question is the legend. */
  if (el instanceof HTMLInputElement && el.type === 'radio') {
    const legend = el.closest('fieldset')?.querySelector('legend');
    if (legend && clean(legend.textContent)) return clean(legend.textContent);
  }
  const wrap = el.closest('label');
  if (wrap) { const t = clean([...wrap.childNodes].filter(n => n !== el && !(n instanceof HTMLInputElement)).map(n => n.textContent).join(' ')); if (t) return t; }
  let p: HTMLElement | null = el.parentElement;
  for (let i = 0; p && i < 3; i++, p = p.parentElement) {
    const l = p.querySelector(':scope > label, :scope > span, :scope > div > label, :scope > legend');
    if (l && !l.contains(el) && clean(l.textContent)) return clean(l.textContent);
  }
  return clean((el as HTMLInputElement).placeholder) || clean(el.getAttribute('title')) || clean(el.getAttribute('name')) || '';
}

const isEditable = (el: Element): boolean =>
  el instanceof HTMLElement && (el.isContentEditable && (el.getAttribute('contenteditable') !== null || el.getAttribute('role') === 'textbox'));

/** True for a box Protron may read the label of and type into. Never a secret. */
function fillable(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || isEditable(el))) return false;
  if ((el as HTMLInputElement).disabled || (el as HTMLInputElement).readOnly || el.getAttribute('aria-readonly') === 'true') return false;
  if (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type)) return false;
  if (SECRET_AUTOCOMPLETE.test((el.getAttribute('autocomplete') ?? '').toLowerCase().replace(/^section-\S+\s+/, '').replace(/^(shipping|billing)\s+/, ''))) return false;
  const words = `${labelOf(el as HTMLElement)} ${el.getAttribute('name') ?? ''} ${el.id} ${(el as HTMLInputElement).placeholder ?? ''}`;
  if (SECRET.test(words)) return false;
  return visible(el);
}

function kindOf(el: HTMLElement): string {
  if (el instanceof HTMLTextAreaElement || isEditable(el)) return 'long text';
  if (el instanceof HTMLSelectElement) return 'choice';
  const t = (el as HTMLInputElement).type || 'text';
  return t === 'checkbox' ? 'tick box' : t === 'radio' ? 'one of' : t;
}

/** A path of child positions from <body>, for a box with neither a usable id nor name. */
function pathOf(el: Element): string {
  const parts: number[] = [];
  for (let n: Element | null = el; n && n !== document.body && parts.length < 20; n = n.parentElement) {
    const p: Element | null = n.parentElement;
    parts.unshift(p ? [...p.children].indexOf(n) : 0);
  }
  return `p.${parts.join('.')}`.slice(0, 80);
}

const KEY_ATTR = 'data-protron-key';
function keyFor(el: HTMLElement, used: Set<string>): string {
  const have = el.getAttribute(KEY_ATTR);
  if (have) return have;
  const radio = el instanceof HTMLInputElement && el.type === 'radio';
  const name = el.getAttribute('name') ?? '';
  const candidates = radio ? [name && `radio:${name}`] : [el.id, name && document.getElementsByName(name).length === 1 ? name : ''];
  let key = candidates.find(c => c && KEY_OK.test(c) && !used.has(c)) || pathOf(el);
  while (used.has(key)) key = `${key}_`.slice(-80);
  if (radio && name) document.querySelectorAll<HTMLElement>(`input[type="radio"][name="${CSS.escape(name)}"]`).forEach(r => r.setAttribute(KEY_ATTR, key));
  else el.setAttribute(KEY_ATTR, key);
  return key;
}

function radioGroup(el: HTMLInputElement): HTMLInputElement[] {
  if (!el.name) return [el];
  return [...(el.form ?? document).querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(el.name)}"]`)].filter(r => !r.disabled);
}
const radioName = (r: HTMLInputElement) => clean(r.getAttribute('aria-label') || (r.id && document.querySelector(`label[for="${CSS.escape(r.id)}"]`)?.textContent) || r.closest('label')?.textContent || r.value, 40);

function controlName(el: Element): string {
  if (el instanceof HTMLInputElement) return clean(el.getAttribute('aria-label') || el.value, 60);
  return clean(el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.textContent || el.getAttribute('title'), 60);
}
const CONTROLS = 'button, [role="button"], [role="tab"], [role="link"], [role="menuitem"], a[href], input[type="submit"], input[type="button"]';

function kindOfControl(el: Element): PressKind {
  if (el.getAttribute('role') === 'tab') return 'tab';
  if (el.hasAttribute('aria-expanded')) return 'disclosure';
  if (el instanceof HTMLAnchorElement) {
    /* A link to another page of the same site, not a download and not a script. */
    try {
      const u = new URL(el.href, location.href);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && u.origin === location.origin && !el.hasAttribute('download')) return 'link';
    } catch { /* not an address */ }
    return 'button';
  }
  return 'button';
}

/* ── File boxes (Protron's folder, 2026-12-13) ──
 *
 * A file picker is usually a 1-pixel input behind an "Attach" button, and its
 * own <label> says "Attach" — useless to the model. Its question ("Resume/CV")
 * is a label-ish element a few levels up. A file box is listed with the
 * types it takes, and is filled only by attach() with a file the customer
 * approved; fill() still never touches one. */
const BUTTON_WORDS = /^(attach|upload|browse|choose( a)? file|select( a)? file|enter manually|drop|or|remove|replace)\b/i;

function fileBoxes(root: ParentNode): HTMLInputElement[] {
  return [...root.querySelectorAll<HTMLInputElement>('input[type="file"]')].filter(el => {
    if (el.disabled || el.closest(`[${OURS}]`)) return false;
    /* Hidden behind its button: judged by the nearest ancestor a person can see. */
    for (let n: Element | null = el, i = 0; n && i < 5; n = n.parentElement, i++) if (visible(n)) return true;
    return false;
  });
}

function fileLabel(el: HTMLInputElement): string {
  const own = labelOf(el);
  if (own && !BUTTON_WORDS.test(own)) return own;
  for (let p: HTMLElement | null = el.parentElement, i = 0; p && i < 6; p = p.parentElement, i++) {
    const l = [...p.querySelectorAll('label, legend, [class*="label"], [id*="label"]')]
      .filter(x => x.getAttribute('for') !== el.id && !x.contains(el))
      .map(x => clean(x.textContent)).find(t => t && !BUTTON_WORDS.test(t));
    if (l) return l;
  }
  return own || clean(el.id) || clean(el.name) || 'File';
}

const acceptOf = (el: HTMLInputElement): string[] => el.accept.split(',').map(a => a.trim().toLowerCase()).filter(Boolean).slice(0, 12);

/** True when a file of this name and type is one the box says it takes (no accept attribute: any). */
function accepts(el: HTMLInputElement, name: string, type: string): boolean {
  const list = acceptOf(el);
  if (!list.length) return true;
  const ext = `.${(name.split('.').pop() ?? '').toLowerCase()}`;
  return list.some(a => a === ext || a === type || (a.endsWith('/*') && type.startsWith(a.slice(0, -1))));
}

function read(): PageReading {
  const root = scope();
  const fields: PageField[] = [];
  const used = new Set<string>();
  const seenRadio = new Set<string>();
  for (const el of root.querySelectorAll<HTMLElement>('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"][contenteditable]')) {
    if (fields.length >= 40 || !fillable(el)) continue;
    if (el instanceof HTMLInputElement && el.type === 'radio') {
      const group = radioGroup(el);
      const gid = el.name || pathOf(el);
      if (seenRadio.has(gid)) continue;
      seenRadio.add(gid);
      const key = keyFor(el, used); used.add(key);
      fields.push({ key, label: labelOf(el) || key, kind: 'one of', filled: group.some(r => r.checked), required: group.some(r => r.required),
        options: group.map(radioName).filter(Boolean).slice(0, 15) });
      continue;
    }
    if (isEditable(el) && el.parentElement?.closest('[contenteditable="true"], [contenteditable=""]')) continue; // the outer editor is the box
    const key = keyFor(el, used); used.add(key);
    const f: PageField = {
      key, label: labelOf(el) || key, kind: kindOf(el),
      filled: el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked
        : isEditable(el) ? !!clean(el.textContent, 2) : !!(el as HTMLInputElement).value?.trim(),
      required: (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true',
    };
    if (el instanceof HTMLSelectElement) f.options = [...el.options].map(o => clean(o.textContent, 40)).filter(Boolean).slice(0, 20);
    fields.push(f);
  }
  for (const el of fileBoxes(root).slice(0, 6)) {
    const key = keyFor(el, used); used.add(key);
    const types = acceptOf(el).map(a => a.replace(/^\./, '')).join(', ');
    fields.push({ key, label: `${fileLabel(el)}${types ? ` (takes ${types})` : ''}`.slice(0, 80), kind: 'file', filled: !!el.files?.length,
      required: el.required || el.getAttribute('aria-required') === 'true' });
  }
  const headings = [...root.querySelectorAll('h1, h2, h3, [role="heading"]')].filter(visible).map(h => clean(h.textContent, 80)).filter(Boolean)
    .filter((t, i, a) => a.indexOf(t) === i).slice(0, 12);
  const messages = [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"], [aria-invalid="true"] ~ *, .error, .error-message, .invalid-feedback')]
    .filter(visible).map(a => clean(a.textContent, 160)).filter(Boolean).filter((t, i, a) => a.indexOf(t) === i).slice(0, 6);
  const buttons = [...root.querySelectorAll(CONTROLS)].filter(el => visible(el) && !(el as HTMLButtonElement).disabled)
    .map(b => clean(controlName(b), 40)).filter(t => t.length > 1)
    .filter((t, i, a) => a.indexOf(t) === i).slice(0, 30);
  const text = clean((root as HTMLElement).innerText ?? document.body.innerText, TEXT_MAX);
  return { shape: { headings, fields, buttons, messages }, text, url: location.href, title: clean(document.title, 120) };
}

function find(key: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(`[${KEY_ATTR}="${CSS.escape(key)}"]`)];
  if (!all.length) {
    /* Read in an earlier injection that the page has since re-rendered: try the id or name the key came from. */
    const byId = KEY_OK.test(key) ? document.getElementById(key) : null;
    if (byId) all.push(byId);
    else if (key.startsWith('radio:')) all.push(...document.querySelectorAll<HTMLElement>(`input[type="radio"][name="${CSS.escape(key.slice(6))}"]`));
    else all.push(...document.getElementsByName(key) as unknown as HTMLElement[]);
  }
  return all.find(el => fillable(el)) ?? null;
}

/* ── Being seen: the pointer dot, the lit box, the ripple ── */

let dot: HTMLElement | null = null;
let dotTimer = 0;
function pointer(): HTMLElement {
  if (dot?.isConnected) return dot;
  const host = document.createElement('div');
  host.setAttribute(OURS, '');
  host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  const sh = host.attachShadow({ mode: 'closed' });
  sh.innerHTML = `<style>
    .d{position:fixed;left:-40px;top:-40px;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;
       background:radial-gradient(circle at 35% 35%,#c4b5fd,#7c3aed);box-shadow:0 0 0 3px rgba(167,139,250,.35),0 4px 14px rgba(76,29,149,.45);
       transition:left .45s cubic-bezier(.3,.8,.3,1),top .45s cubic-bezier(.3,.8,.3,1),opacity .3s}
    .t{position:fixed;font:600 12px/1.2 system-ui,sans-serif;color:#f5f3ff;background:#1e1b4b;padding:5px 8px;border-radius:8px;white-space:nowrap;
       transition:left .45s cubic-bezier(.3,.8,.3,1),top .45s cubic-bezier(.3,.8,.3,1),opacity .3s;max-width:260px;overflow:hidden;text-overflow:ellipsis}
    .r{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid #a78bfa;animation:r .6s ease-out forwards}
    @keyframes r{from{transform:scale(.4);opacity:1}to{transform:scale(3.2);opacity:0}}
    @media (prefers-reduced-motion: reduce){.d,.t{transition:none}.r{animation-duration:.01s}}
  </style><div class="d"></div><div class="t"></div>`;
  document.documentElement.appendChild(host);
  dot = host;
  (host as HTMLElement & { _sh?: ShadowRoot })._sh = sh;
  return host;
}
const shadow = () => (pointer() as HTMLElement & { _sh?: ShadowRoot })._sh!;

async function pointAt(el: Element, words: string, ripple = false): Promise<void> {
  const r = el.getBoundingClientRect();
  const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + r.height / 2);
  const sh = shadow();
  const d = sh.querySelector<HTMLElement>('.d')!, t = sh.querySelector<HTMLElement>('.t')!;
  d.style.opacity = '1'; t.style.opacity = '1';
  d.style.left = `${x}px`; d.style.top = `${y}px`;
  t.textContent = words;
  t.style.left = `${Math.min(x + 14, innerWidth - 270)}px`; t.style.top = `${Math.max(4, y + 14)}px`;
  await sleep(calm() ? 0 : 480);
  if (ripple) {
    const rp = document.createElement('div'); rp.className = 'r'; rp.style.left = `${x}px`; rp.style.top = `${y}px`;
    sh.appendChild(rp); setTimeout(() => rp.remove(), 700);
    await sleep(calm() ? 0 : 220);
  }
  clearTimeout(dotTimer);
  dotTimer = window.setTimeout(() => { d.style.opacity = '0'; t.style.opacity = '0'; }, 2500);
}

function light(el: HTMLElement): () => void {
  const before = { outline: el.style.outline, offset: el.style.outlineOffset, shadow: el.style.boxShadow };
  el.style.outline = '3px solid #8b5cf6'; el.style.outlineOffset = '2px'; el.style.boxShadow = '0 0 0 6px rgba(139,92,246,.18)';
  return () => { setTimeout(() => { el.style.outline = before.outline; el.style.outlineOffset = before.offset; el.style.boxShadow = before.shadow; }, 700); };
}

async function bringIntoView(el: Element): Promise<void> {
  el.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
  await sleep(calm() ? 0 : 320);
}

/* ── Typing so frameworks see it ── */

/** React and Vue track the value through the prototype's setter; setting it there and firing input makes them notice. */
function setNative(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, v: string, data?: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, v);
  el.dispatchEvent(el instanceof HTMLSelectElement ? new Event('input', { bubbles: true }) : new InputEvent('input', { bubbles: true, inputType: 'insertText', data: data ?? null }));
}

async function fill(key: string, value: string): Promise<Outcome> {
  const el = find(key);
  if (!el) return { ok: false, label: key, message: 'That box is not on this page any more (or it is one I never fill, like a password).' };
  const label = labelOf(el) || key;
  await bringIntoView(el);
  const unlight = light(el);
  await pointAt(el, `Typing “${label.slice(0, 40)}”`);
  try {
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      const want = /^(true|yes|on|1|checked|tick|ticked|y)$/i.test(value.trim());
      if (el.checked !== want) el.click();
      return { ok: true, label, message: want ? 'Ticked.' : 'Unticked.' };
    }
    if (el instanceof HTMLInputElement && el.type === 'radio') {
      const v = value.trim().toLowerCase();
      const group = radioGroup(el);
      const pick = group.find(r => r.value.toLowerCase() === v || radioName(r).toLowerCase() === v) ?? group.find(r => radioName(r).toLowerCase().includes(v));
      if (!pick) return { ok: false, label, message: `“${value.slice(0, 40)}” is not one of its choices (${group.map(radioName).join(', ').slice(0, 120)}).` };
      await pointAt(pick, `Choosing “${radioName(pick)}”`, true);
      if (!pick.checked) pick.click();
      return { ok: true, label, message: `Chose “${radioName(pick)}”.` };
    }
    if (el instanceof HTMLSelectElement) {
      const v = value.trim().toLowerCase();
      const opt = [...el.options].find(o => o.value.toLowerCase() === v || clean(o.textContent).toLowerCase() === v)
        ?? [...el.options].find(o => clean(o.textContent).toLowerCase().includes(v));
      if (!opt) return { ok: false, label, message: `“${value.slice(0, 40)}” is not one of its choices.` };
      el.focus({ preventScroll: true });
      setNative(el, opt.value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, label, message: `Chose “${clean(opt.textContent, 40)}”.` };
    }
    if (isEditable(el)) {
      el.focus({ preventScroll: true });
      const sel = getSelection();
      sel?.selectAllChildren(el);
      /* insertText goes through the editor's own input handling (Gmail, LinkedIn, Draft.js), unlike setting textContent. */
      const lines = value.slice(0, 5000).split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (i) document.execCommand('insertParagraph');
        if (lines[i]) document.execCommand('insertText', false, lines[i]);
        await sleep(calm() ? 0 : 30);
      }
      return { ok: true, label, message: 'Typed.' };
    }
    const box = el as HTMLInputElement | HTMLTextAreaElement;
    if (box instanceof HTMLInputElement && box.type === 'number' && value.trim() && !Number.isFinite(Number(value))) {
      return { ok: false, label, message: 'That box takes a number.' };
    }
    const max = box.maxLength > 0 ? box.maxLength : 5000;
    const text = (box instanceof HTMLInputElement ? value.replace(/\s*\n\s*/g, ' ') : value).slice(0, max);
    box.focus({ preventScroll: true });
    box.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    if (calm() || ['date', 'time', 'datetime-local', 'month', 'week', 'number'].includes(box.type)) {
      setNative(box, text);
    } else {
      /* About a second and a half a box however long the text: it looks typed, and it does not take all day. */
      const steps = Math.min(text.length, 36);
      let last = 0;
      for (let i = 1; i <= steps; i++) {
        const upto = Math.ceil((text.length * i) / steps);
        setNative(box, text.slice(0, upto), text.slice(last, upto));
        last = upto;
        await sleep(40);
      }
      if (!steps) setNative(box, '');
    }
    box.dispatchEvent(new Event('change', { bubbles: true }));
    box.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    box.blur();
    return { ok: true, label, message: 'Typed.' };
  } finally {
    unlight();
  }
}

/** A file from Protron's folder, put into a file box the way a person's file picker would (the customer said yes in the panel first). */
async function attach(key: string, file: { name: string; type: string; b64: string }): Promise<Outcome> {
  const el = document.querySelector<HTMLInputElement>(`input[type="file"][${KEY_ATTR}="${CSS.escape(key)}"]`)
    ?? (KEY_OK.test(key) ? document.getElementById(key) as HTMLInputElement | null : null);
  if (!el || !(el instanceof HTMLInputElement) || el.type !== 'file' || el.disabled) {
    return { ok: false, label: key, message: 'That file box is not on this page any more, so nothing was attached.' };
  }
  const label = fileLabel(el);
  if (!accepts(el, file.name, file.type)) {
    return { ok: false, label, message: `This box takes ${acceptOf(el).join(', ')} — “${file.name}” is not one of those, so nothing was attached.` };
  }
  let seen: Element = el;
  for (let n: Element | null = el, i = 0; n && i < 5; n = n.parentElement, i++) if (visible(n)) { seen = n; break; }
  await bringIntoView(seen);
  await pointAt(seen, `Attaching “${file.name.slice(0, 40)}”`, true);
  const bin = atob(file.b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], file.name, { type: file.type || 'application/octet-stream', lastModified: Date.now() }));
  el.files = dt.files;
  /* React, Vue and plain pages all listen for change on the input; input too for the ones that watch that. */
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(calm() ? 50 : 600);
  /* Checked, not assumed: some pages read the file and clear the input — then the page's own words say whether it took. */
  const kept = el.isConnected && el.files?.[0]?.name === file.name;
  const shown = (document.body.innerText || '').includes(file.name);
  if (!kept && !shown) return { ok: false, label, message: `I put “${file.name}” into “${label}”, but the page does not show it — check the box, or attach it yourself.` };
  return { ok: true, label, message: `Attached “${file.name}” to “${label}”.` };
}

/** The control with this name: exact first, else the one name that starts with it. */
function findControl(label: string): Element | null {
  const want = label.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!want) return null;
  const all = [...scope().querySelectorAll(CONTROLS)]
    .filter(el => visible(el) && !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true');
  const exact = all.filter(el => controlName(el).toLowerCase() === want);
  if (exact.length) return exact[0];
  const starts = all.filter(el => controlName(el).toLowerCase().startsWith(want));
  return starts.length === 1 ? starts[0] : null;
}

/**
 * Does this page take payment? Card boxes (which read() never lists), or a
 * payment provider's frame. An "order" button on such a page stays the
 * customer's even with a yes (pressRules.ts, ORDER_SPEND).
 */
function takesPayment(): boolean {
  if (document.querySelector('input[autocomplete^="cc-"], input[name*="card" i][name*="num" i], input[name*="cvc" i], input[name*="cvv" i], input[id*="cardnumber" i]')) return true;
  return [...document.querySelectorAll('iframe')].some(f => /stripe\.com|braintree|adyen|paypal\.com|checkout\.com|squareup|klarna|razorpay|payoneer/i.test(f.src || ''));
}

async function press(label: string, approved: boolean): Promise<Outcome> {
  const el = findControl(label);
  if (!el) return { ok: false, label, message: `There is no “${label.slice(0, 40)}” on this page right now, so I did not press anything.` };
  const name = controlName(el);
  const why = approved ? approvedPressSafety(name, { takesPayment: takesPayment() }) : pressSafety(name, kindOfControl(el));
  await bringIntoView(el);
  if (why) {
    await pointAt(el, `Press “${name.slice(0, 30)}” yourself`);
    return { ok: false, label: name, message: why };
  }
  await pointAt(el, approved ? `Pressing “${name.slice(0, 30)}” — you said yes` : `Clicking “${name.slice(0, 30)}”`, true);
  (el as HTMLElement).click();
  await sleep(calm() ? 0 : 500);
  return { ok: true, label: name, message: approved ? `Pressed “${name}” on your OK.` : `Pressed “${name}”.` };
}

/** The element that actually scrolls: the page, or the largest scrolling panel inside an app. */
function scroller(): Element {
  const se = document.scrollingElement ?? document.documentElement;
  if (se.scrollHeight > se.clientHeight + 10) return se;
  let best: Element = se, area = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (el.scrollHeight <= el.clientHeight + 10) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== 'auto' && oy !== 'scroll') continue;
    const a = el.clientWidth * el.clientHeight;
    if (a > area) { area = a; best = el; }
  }
  return best;
}

async function scroll(to: string): Promise<Outcome> {
  const s = scroller();
  const page = s.clientHeight * 0.8;
  const top = to === 'top' ? 0 : to === 'bottom' ? s.scrollHeight : to === 'up' ? s.scrollTop - page : s.scrollTop + page;
  s.scrollTo({ top, behavior: calm() ? 'auto' : 'smooth' });
  await sleep(calm() ? 50 : 450);
  return { ok: true, label: to, message: `Scrolled ${to}.` };
}

if (!globalThis.__protronPage) globalThis.__protronPage = { read, fill, press, scroll, attach };
