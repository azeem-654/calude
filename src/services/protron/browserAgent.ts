/**
 * Protron for Chrome — what it may do on another website, and where. Pure.
 *
 * ── Why this file exists ──
 *
 * The owner's 2026-12-10 brief, Phase 2 (docs/PROTRON-ROADMAP.md): Protron
 * in Chrome's side panel, working in the customer's own tabs — Google
 * Sheets, job applications, any web form. A page Protron reads is written by
 * strangers, so what the model proposes is checked twice against this one
 * list: by the server before the plan leaves it (routes/extension.ts), and by
 * the extension before anything runs (extension/src). Both import this file,
 * so the two checks cannot drift apart.
 *
 * ── The rules ──
 *
 * - An action not named here does not exist.
 * - Every site has a policy the customer can change from the side panel:
 *   never (Protron does nothing there, not even read), read, fill (type into
 *   boxes and press buttons that only open or move), submit (fill, and press
 *   a send / submit / apply button after the customer's yes). New sites start
 *   at `submit` — every such press still waits for a yes — except the ones
 *   `NEVER_BY_DEFAULT` names: banks, payments, password managers, sign-in
 *   pages, government and tax. Those start at `never`; the customer can lift
 *   it for a site, knowingly.
 * - `press_after_ok` and a big `sheet_write` wait for the customer's yes
 *   (their own words or the Approve button — approval.ts), never the model's.
 * - Nothing here solves a CAPTCHA, types a password or a card number, or
 *   accepts terms on the customer's behalf; the system prompt says so and the
 *   content script refuses password and card boxes as screen.ts does.
 */
import { approvedPressSafety, pressSafety } from './pressRules';

export type SitePolicy = 'never' | 'read' | 'fill' | 'submit';
export const SITE_POLICIES: SitePolicy[] = ['never', 'read', 'fill', 'submit'];
const RANK: Record<SitePolicy, number> = { never: 0, read: 1, fill: 2, submit: 3 };

/** What happens before an action runs: at once, or after the customer's yes. */
export type BrowserTier = 'now' | 'yes';

export interface BrowserActionDef {
  name: string;
  /** The least a site's policy must allow. */
  needs: SitePolicy;
  tier: BrowserTier;
  /** What the model is told. */
  description: string;
  params: Record<string, { required?: boolean; max: number; desc: string; kind: 'text' | 'doc' | 'url' | 'int' | 'map' | 'rows' | 'enum'; values?: string[] }>;
}

/*
 * ── Protron's folder (owner's request, 2026-12-13, test F) ──
 *
 * A folder on the customer's computer that they choose once from the side
 * panel (the File System Access picker — Chrome never lets an extension pick
 * a place on the disk by itself). Inside it, one folder per business
 * workspace of the paired workspace (its projects; its portfolios when it has
 * no project yet), named as the server lists them. Protron lists what is there,
 * writes plain documents it was asked to make (a cover letter, a CV from what
 * the customer told it) with save_file, and puts a file into a form's file
 * box with attach_file — which waits for a yes, because the website gets a
 * copy of the file the moment it is attached.
 */
/** What save_file may write: plain documents only, never anything that runs. */
export const SAVE_FILE_TYPES = ['txt', 'md', 'csv', 'html', 'rtf'];
export const SAVE_FILE_MAX = 20000;
const FILE_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_ .,()&'-]{0,90}$/u;
const FOLDER_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_ .,()&'-]{0,59}$/u;

/** A file or folder name that cannot climb out of Protron's folder or hide: no slashes, no "..", no leading dot. */
export function safeName(name: string, kind: 'file' | 'folder'): boolean {
  if (!name || name.includes('..') || /[\\/:*?"<>|]/.test(name) || /[. ]$/.test(name)) return false;
  return (kind === 'file' ? FILE_NAME : FOLDER_NAME).test(name);
}

/** A business workspace's name as a folder name on disk (Windows' forbidden characters out, trimmed). */
export function folderNameFor(name: string): string {
  const f = name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\.{2,}/g, '.').replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '').slice(0, 60).trim();
  return f && safeName(f, 'folder') ? f : 'General';
}

/** A sheet write bigger than this many cells waits for a yes. */
export const SHEET_CELLS_WITHOUT_YES = 20;
export const SHEET_CELLS_MAX = 400;
/** Actions in one reply, and model turns per request before Protron stops and asks. */
export const MAX_ACTIONS_PER_REPLY = 6;
export const MAX_TURNS_PER_REQUEST = 15;

export const BROWSER_ACTIONS: BrowserActionDef[] = [
  { name: 'read_page', needs: 'read', tier: 'now', params: {},
    description: 'Read the current tab again (its headings, form boxes, buttons, messages and visible text). Use after anything changed.' },
  { name: 'open_tab', needs: 'read', tier: 'now', params: { url: { kind: 'url', required: true, max: 2000, desc: 'an https:// address' } },
    description: 'Open a new tab at an address and make it the current one.' },
  { name: 'switch_tab', needs: 'read', tier: 'now', params: { tab_id: { kind: 'int', required: true, max: 12, desc: 'a tab id from TABS' } },
    description: 'Make one of the customer\'s open tabs (TABS) the current one.' },
  { name: 'navigate', needs: 'read', tier: 'now', params: { url: { kind: 'url', required: true, max: 2000, desc: 'an https:// address' } },
    description: 'Go to an address in the current tab.' },
  { name: 'scroll', needs: 'read', tier: 'now', params: { to: { kind: 'enum', required: true, max: 6, desc: 'where to', values: ['down', 'up', 'top', 'bottom'] } },
    description: 'Scroll the current page.' },
  { name: 'fill_form', needs: 'fill', tier: 'now', params: { fields: { kind: 'map', required: true, max: 4000, desc: 'box key → text, keys from PAGE' } },
    description: 'Type into boxes on the current page, visibly, one at a time. Keys are the box keys listed under PAGE. Never passwords, card numbers or one-time codes.' },
  { name: 'press', needs: 'fill', tier: 'now', params: { label: { kind: 'text', required: true, max: 80, desc: 'the button name as listed under PAGE' } },
    description: 'Press a tab, a link, or a button that only opens, shows or moves (Next, Back, Show more, Edit). A button that sends, submits, applies or saves is press_after_ok.' },
  { name: 'press_after_ok', needs: 'submit', tier: 'yes', params: {
    label: { kind: 'text', required: true, max: 80, desc: 'the button name as listed under PAGE' },
    what: { kind: 'text', required: true, max: 240, desc: 'what pressing it will do, in plain words' },
  }, description: 'Press a button that sends, submits, applies, posts, saves or creates — only after the customer says yes. Never for paying, deleting, signing in or out, or accepting terms.' },
  { name: 'sheet_write', needs: 'fill', tier: 'now', params: {
    range: { kind: 'text', required: true, max: 12, desc: 'the top-left cell, like A1 or B7' },
    rows: { kind: 'rows', required: true, max: SHEET_CELLS_MAX, desc: 'rows of cell text, top to bottom' },
  }, description: `Google Sheets only: write rows of values starting at a cell (the whole block at once, then read back from the sheet — the result says what really landed; report that, never more). More than ${SHEET_CELLS_WITHOUT_YES} cells waits for the customer's yes.` },
  { name: 'attach_file', needs: 'fill', tier: 'yes', params: {
    box: { kind: 'text', required: true, max: 80, desc: 'the key of a file box (kind "file") from PAGE' },
    file: { kind: 'text', required: true, max: 160, desc: 'a file from FILES, as "Folder/name.ext"' },
  }, description: 'Put a file from Protron\'s folder (FILES) into a file box on the page (an Attach / Upload button). The website receives a copy at once, so it waits for the customer\'s yes.' },
  { name: 'save_file', needs: 'read', tier: 'now', params: {
    folder: { kind: 'text', required: true, max: 60, desc: 'one of the folders under FILES (a business workspace\'s folder)' },
    name: { kind: 'text', required: true, max: 90, desc: `a file name ending in .${SAVE_FILE_TYPES.join(', .')}` },
    text: { kind: 'doc', required: true, max: SAVE_FILE_MAX, desc: 'the whole document, plain text (new lines allowed)' },
  }, description: 'Write a document into Protron\'s folder on this computer (a cover letter, a CV, notes) — only from facts in the conversation and the chosen business workspace under BUSINESS WORKSPACES, never invented. An existing file is never overwritten; a new name is used. Attach it afterwards with attach_file.' },
  { name: 'done', needs: 'read', tier: 'now', params: { summary: { kind: 'text', required: true, max: 400, desc: 'what was done, truthfully, and what is left' } },
    description: 'Finish: say what was done — partly done is said as partly done — and what is left for the customer.' },
];

export const browserAction = (name: string): BrowserActionDef | undefined => BROWSER_ACTIONS.find(a => a.name === name);

/* ── Sites ── */

/**
 * Hosts that start at `never`. "bank" anywhere in the name ("mybank.co.uk",
 * "online.bankofamerica.com" — and, harmlessly, "bankrate.com", which the
 * customer can lift); the other words as a whole label or a hyphenated part,
 * so "taxjar.com" or "authors.example" are not caught by "tax" or "auth".
 */
const BANKISH = /bank/i;
const NEVER_WORDS = /(^|[.-])(bank|banking|paypal|stripe|wise|revolut|venmo|cashapp|coinbase|binance|kraken|crypto|wallet|1password|lastpass|bitwarden|dashlane|keeper|accounts|login|signin|auth|sso|okta|irs|hmrc|ssa|tax|gov|gouv|gob|mil)([.-]|$)/i;
const NEVER_HOSTS = new Set(['accounts.google.com', 'myaccount.google.com', 'pay.google.com', 'login.microsoftonline.com', 'account.microsoft.com', 'appleid.apple.com', 'id.apple.com', 'secure.chase.com', 'www.chase.com', 'www.wellsfargo.com']);

/** The host of an address Protron may work on, or '' when it is not an ordinary web page. */
export function hostOf(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.hostname.toLowerCase();
  } catch { return ''; }
}

export function defaultPolicy(host: string): SitePolicy {
  if (!host) return 'never';
  if (NEVER_HOSTS.has(host) || BANKISH.test(host) || NEVER_WORDS.test(host) || /\.gov(\.[a-z]{2})?$/.test(host)) return 'never';
  return 'submit';
}

/** The customer's own choice for a site wins; otherwise the default. */
export function policyFor(host: string, chosen?: Record<string, SitePolicy>): SitePolicy {
  if (!host) return 'never';
  const c = chosen?.[host];
  return c && SITE_POLICIES.includes(c) ? c : defaultPolicy(host);
}

export const policyAllows = (policy: SitePolicy, needs: SitePolicy): boolean => RANK[policy] >= RANK[needs] && policy !== 'never';

/**
 * A new tab or a Chrome page has no host. It is not `never`: from it Protron
 * may go somewhere, and nothing else. The server offers only these, and the
 * extension's live check must judge such a tab the same way — it used
 * policyFor('') = 'never' and refused open_tab from a blank tab (found in the
 * local test, 2026-12-14). One list, used by both.
 */
export const BLANK_TAB_ACTIONS = ['open_tab', 'navigate', 'switch_tab', 'done'];

/** The check for a tab with no web page: as `read`, and only the actions that go somewhere. Pure — tested. */
export function checkBlankTabCall(call: unknown): BrowserChecked {
  const c = checkBrowserCall(call, '', 'read');
  if (c.ok && !BLANK_TAB_ACTIONS.includes(c.name)) return { ok: false, error: 'This tab has no web page yet — open one first.' };
  return c;
}

/* ── Checking a proposed action ── */

export type BrowserArgs = Record<string, string | number | Record<string, string> | string[][]>;
export type BrowserChecked =
  | { ok: true; name: string; args: BrowserArgs; tier: BrowserTier; confirmText?: string }
  | { ok: false; error: string };

const clean = (x: unknown, max: number): string => String(x ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, max + 1);

/**
 * One action from the model, checked for the site it would run on.
 * `host` is the current tab's (for open_tab/navigate, the target's too).
 * `buttons` (optional): the button names on the page now, for press checks.
 */
export function checkBrowserCall(call: unknown, host: string, policy: SitePolicy): BrowserChecked {
  if (!call || typeof call !== 'object') return { ok: false, error: 'That was not an action.' };
  const { name, args } = call as { name?: unknown; args?: unknown };
  const def = typeof name === 'string' ? browserAction(name) : undefined;
  if (!def) return { ok: false, error: `“${String(name).slice(0, 40)}” is not something I can do in the browser.` };
  if (def.name !== 'done' && !policyAllows(policy, def.needs)) {
    return { ok: false, error: policy === 'never'
      ? `I don't work on ${host || 'this page'} — it is a site I stay away from unless you change that for it.`
      : `On ${host} you've let me ${policy === 'read' ? 'only read' : 'fill in but not send'}. Change it in the side panel if you want more.` };
  }
  const raw = (args && typeof args === 'object' && !Array.isArray(args) ? args : {}) as Record<string, unknown>;
  for (const k of Object.keys(raw)) if (!def.params[k]) return { ok: false, error: `${def.name}: “${k.slice(0, 30)}” is not one of its settings.` };
  const out: BrowserArgs = {};
  for (const [k, spec] of Object.entries(def.params)) {
    const v = raw[k];
    if (v === undefined || v === null || v === '') {
      if (spec.required) return { ok: false, error: `${def.name} needs ${spec.desc}.` };
      continue;
    }
    switch (spec.kind) {
      case 'text': {
        const s = clean(v, spec.max);
        if (s.length > spec.max) return { ok: false, error: `${def.name}: ${spec.desc} is too long.` };
        out[k] = s;
        break;
      }
      case 'doc': {
        /* A document keeps its lines and tabs; every other control character goes. */
        if (typeof v !== 'string') return { ok: false, error: `${def.name}: ${spec.desc} must be text.` };
        const t = v.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '');
        if (t.length > spec.max) return { ok: false, error: `${def.name}: ${spec.desc} is too long (at most ${spec.max} characters).` };
        if (!t.trim()) return { ok: false, error: `${def.name} needs ${spec.desc}.` };
        out[k] = t;
        break;
      }
      case 'url': {
        const s = clean(v, spec.max);
        const h = hostOf(s);
        if (!h || !/^https:\/\//i.test(s)) return { ok: false, error: `${def.name}: only https:// addresses.` };
        if (defaultPolicy(h) === 'never') return { ok: false, error: `I don't open ${h} — banks, payments, sign-in and government sites are yours.` };
        out[k] = s;
        break;
      }
      case 'int': {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > 2 ** 31) return { ok: false, error: `${def.name}: ${spec.desc} must be a number.` };
        out[k] = n;
        break;
      }
      case 'enum': {
        if (!spec.values?.includes(String(v))) return { ok: false, error: `${def.name}: “${String(v).slice(0, 20)}” is not one of ${spec.values?.join(', ')}.` };
        out[k] = String(v);
        break;
      }
      case 'map': {
        if (typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: `${def.name}: ${spec.desc} must be boxes and values.` };
        const entries = Object.entries(v as Record<string, unknown>);
        if (!entries.length || entries.length > 30) return { ok: false, error: `${def.name}: between 1 and 30 boxes at a time.` };
        const m: Record<string, string> = {};
        for (const [bk, bv] of entries) {
          if (!/^[\w.:-]{1,80}$/.test(bk)) return { ok: false, error: `${def.name}: “${bk.slice(0, 30)}” is not a box on this page.` };
          if (typeof bv !== 'string' && typeof bv !== 'number' && typeof bv !== 'boolean') return { ok: false, error: `${def.name}: the value for “${bk.slice(0, 30)}” must be text.` };
          const t = String(bv).replace(/[^\P{Cc}\n\t]/gu, '');
          if (t.length > spec.max) return { ok: false, error: `${def.name}: the value for “${bk.slice(0, 30)}” is too long.` };
          m[bk] = t;
        }
        out[k] = m;
        break;
      }
      case 'rows': {
        if (!Array.isArray(v) || !v.every(r => Array.isArray(r))) return { ok: false, error: `${def.name}: ${spec.desc} must be a list of rows.` };
        const rows = (v as unknown[][]).map(r => r.map(c => String(c ?? '').replace(/[^\P{Cc}\t]/gu, ' ').slice(0, 2000)));
        const cells = rows.reduce((n, r) => n + r.length, 0);
        if (!cells || cells > spec.max || rows.some(r => r.length > 26)) return { ok: false, error: `${def.name}: between 1 and ${spec.max} cells, at most 26 columns.` };
        out[k] = rows;
        break;
      }
    }
  }
  if (def.name === 'sheet_write') {
    if (!/^docs\.google\.com$/.test(host)) return { ok: false, error: 'sheet_write works only on a Google Sheets tab.' };
    if (!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(String(out.range).toUpperCase())) return { ok: false, error: 'sheet_write: the cell must look like A1.' };
    out.range = String(out.range).toUpperCase();
  }
  if (def.name === 'attach_file') {
    if (!/^[\w.:-]{1,80}$/.test(String(out.box))) return { ok: false, error: `attach_file: “${String(out.box).slice(0, 30)}” is not a box on this page.` };
    const parts = String(out.file).split('/');
    if (parts.length !== 2 || !safeName(parts[0], 'folder') || !safeName(parts[1], 'file')) return { ok: false, error: 'attach_file: the file must be one listed under FILES, as "Folder/name.ext".' };
  }
  if (def.name === 'save_file') {
    if (!safeName(String(out.folder), 'folder')) return { ok: false, error: 'save_file: the folder must be one of the folders under FILES.' };
    const ext = (/\.([a-z0-9]{1,5})$/i.exec(String(out.name))?.[1] ?? '').toLowerCase();
    if (!safeName(String(out.name), 'file') || !SAVE_FILE_TYPES.includes(ext)) return { ok: false, error: `save_file: the name must be a plain file name ending in .${SAVE_FILE_TYPES.join(', .')}.` };
  }
  if (def.name === 'press') {
    const why = pressSafety(String(out.label), 'button');
    if (why) return { ok: false, error: why };
  }
  if (def.name === 'press_after_ok') {
    const why = approvedPressSafety(String(out.label));
    if (why) return { ok: false, error: why };
  }
  let tier: BrowserTier = def.tier;
  let confirmText: string | undefined;
  if (def.name === 'press_after_ok') {
    confirmText = `Press “${String(out.label)}” on ${host}?\n${String(out.what)}\nThis really happens once pressed — say “yes, go ahead” or press Approve.`;
  }
  if (def.name === 'attach_file') {
    confirmText = `Attach “${String(out.file).split('/')[1]}” from Protron's folder to this form on ${host}?\nThe website gets a copy of the file as soon as it is attached — say “yes” or press Approve.`;
  }
  if (def.name === 'sheet_write') {
    const rows = out.rows as string[][];
    const cells = rows.reduce((n, r) => n + r.length, 0);
    if (cells > SHEET_CELLS_WITHOUT_YES) {
      tier = 'yes';
      confirmText = `Write ${cells} cells (${rows.length} rows) into this sheet starting at ${String(out.range)}? Anything already in those cells is replaced — say “yes” or press Approve.`;
    }
  }
  return { ok: true, name: def.name, args: out, tier, confirmText };
}

/** The registry as the model reads it, for this site's policy. */
export function describeBrowserActions(policy: SitePolicy): string {
  return BROWSER_ACTIONS.filter(a => a.name === 'done' || policyAllows(policy, a.needs)).map(a => {
    const ps = Object.entries(a.params).map(([k, p]) => `${k}${p.required ? '' : '?'}: ${p.kind === 'enum' ? `one of ${JSON.stringify(p.values)}` : p.kind === 'rows' ? 'list of rows (lists of text)' : p.kind === 'map' ? 'object of box key → text' : p.kind === 'int' ? 'number' : p.kind === 'doc' ? 'text (new lines allowed)' : 'text'} — ${p.desc}`);
    return `- ${a.name}(${ps.join('; ')}): ${a.description}${a.tier === 'yes' ? ' [waits for the customer’s yes]' : ''}`;
  }).join('\n');
}
