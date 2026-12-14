/**
 * The side panel: Connect, the chat, the mic, the site's policy chip — and
 * the agent loop (docs/claude/extension.md, "The agent loop").
 *
 * The server plans; this file carries out. Every action the server hands
 * over is checked again here with `checkBrowserCall`, against the tab that
 * is in front of the customer at that moment and the policy for its host —
 * the tab may have changed since the server planned, and the server's check
 * is not something a compromised reply can be trusted to have done.
 *
 * A yes is only ever the customer's: the Approve button, or their own words
 * (typed here or transcribed from their microphone) judged by `spokenAnswer`.
 * Nothing the model writes and nothing on a page can approve a card.
 */
import {
  MAX_ACTIONS_PER_REPLY, MAX_TURNS_PER_REQUEST, checkBlankTabCall, checkBrowserCall, hostOf, policyAllows, policyFor,
  type BrowserArgs, type BrowserChecked, type SitePolicy,
} from '../../src/services/protron/browserAgent';
import { spokenAnswer } from '../../src/services/protron/approval';
import { APP_HOSTS, ApiError, allowedOrigin, clearAuth, isLocalOrigin, loadAuth, pairFinish, post, type Auth } from './api';
import {
  attachFile, currentTab, fillBox, pressControl, readPage, screenshot, scrollPage, settled, tabById, wantsScreenshot, windowTabs, type TabInfo,
} from './browser';
import { chooseFolder, folderNames, folderState, listFiles, readForAttach, saveDocument, setBusinessWorkspaces } from './files';
import type { Outcome, PageReading } from './page';
import { sheetWrite } from './sheets';
import { askForMic, micAllowed, playPcm, record, speakWithBrowser, stopSpeaking, type Recording } from './voice';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/* ── State ── */

type Role = 'user' | 'protron' | 'app';
interface ServerAction { name: string; args: BrowserArgs; tier: 'now' | 'yes'; confirmText?: string }
interface TurnRes { runId: string | null; reply?: string; actions?: ServerAction[]; refused?: { name: string; error: string }[]; policy?: SitePolicy; stepsLeft?: number }

let auth: Auth | null = null;
let policies: Record<string, SitePolicy> = {};
let conversation: { role: Role; text: string }[] = [];
let runId: string | null = null;
let goal = '';
let working = false;
let stopRequested = false;
let abort: AbortController | null = null;
let voiceOn = true;
let recording: Recording | null = null;
let waiting: { resolve: (a: { answer: 'yes' | 'no' | 'superseded'; by?: 'voice' | 'button' }) => void } | null = null;
let queued: { text: string; spoken: boolean } | null = null;

const remember = (role: Role, text: string) => {
  conversation.push({ role, text: text.slice(0, 2000) });
  if (conversation.length > 30) conversation = conversation.slice(-30);
};

/* ── Talking to the server ── */

async function api<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}, cancellable = false): Promise<T> {
  if (!auth) throw new ApiError('Not connected.', 'unauthorised');
  try {
    return await post<T>(auth.apiBase, auth.token, action, body, cancellable ? abort?.signal : undefined);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'unauthorised') void disconnected(e.message);
    throw e;
  }
}

async function disconnected(message: string): Promise<void> {
  await clearAuth();
  auth = null;
  showConnect(message);
}

/* ── Connect ── */

const unpacked = !chrome.runtime.getManifest().update_url;

function showConnect(note = ''): void {
  stopEverything(false);
  $('chat').hidden = true;
  $('connect').hidden = false;
  const n = $('connect-note');
  n.hidden = !note;
  n.textContent = note;
}

function setupConnect(): void {
  const sel = $<HTMLSelectElement>('host');
  sel.innerHTML = '';
  for (const h of APP_HOSTS) sel.add(new Option(`${h.name} (${new URL(h.origin).host})`, h.origin));
  /* A developer's own Worker, only in an unpacked (not Web Store) install. */
  if (unpacked) sel.add(new Option('This computer (developers)', 'local'));
  const local = $<HTMLInputElement>('local-origin');
  sel.addEventListener('change', () => { local.hidden = sel.value !== 'local'; });
  const origin = () => sel.value === 'local' ? allowedOrigin(local.value.trim()) : sel.value;

  $('open-app').addEventListener('click', () => {
    const o = origin() || APP_HOSTS[0].origin;
    void chrome.tabs.create({ url: `${o}/settings?tab=integrations`, active: true });
  });

  $('pair-form').addEventListener('submit', async e => {
    e.preventDefault();
    const codeErr = $('code-err'), pairErr = $('pair-err');
    codeErr.hidden = pairErr.hidden = true;
    const o = origin();
    if (!o || (sel.value === 'local' && !isLocalOrigin(o))) { pairErr.textContent = 'Type an address like http://localhost:8787.'; pairErr.hidden = false; return; }
    const btn = $<HTMLButtonElement>('pair');
    btn.disabled = true; btn.textContent = 'Connecting…';
    try {
      auth = await pairFinish(o, $<HTMLInputElement>('code').value);
      $<HTMLInputElement>('code').value = '';
      await startChat();
    } catch (err) {
      const ae = err instanceof ApiError ? err : new ApiError('Connecting failed. Try again.', 'failed');
      /* A refusal about the code box is shown under it (the server's `field: 'code'`). */
      const box = ae.field === 'code' || ae.code === 'bad_code' ? codeErr : pairErr;
      box.textContent = ae.message; box.hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = 'Connect';
    }
  });
}

/* ── Chat: the log ── */

const log = () => $('log');
function scrollLog(): void { const l = log(); l.scrollTop = l.scrollHeight; }

function say(kind: 'user' | 'protron' | 'note' | 'error', text: string): HTMLElement {
  log().querySelector('.empty')?.remove();
  const d = document.createElement('div');
  d.className = `msg ${kind}`;
  d.textContent = text;
  log().appendChild(d);
  scrollLog();
  return d;
}

function showEmpty(): void {
  const l = log();
  l.innerHTML = '';
  const e = document.createElement('div');
  e.className = 'empty';
  e.innerHTML = '<b>What shall we do in this tab?</b>Press the mic and say it, or type below.<ul></ul>';
  const ul = e.querySelector('ul')!;
  for (const ex of ['Fill in this form from what I tell you', 'Read this page and tell me what it asks for', 'Put these numbers into my Google Sheet']) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = ex;
    b.addEventListener('click', () => { const t = $<HTMLInputElement>('text'); t.value = ex; t.focus(); });
    li.appendChild(b); ul.appendChild(li);
  }
  l.appendChild(e);
}

/** What a step is, in a few words for its card. */
function describe(a: { name: string; args: BrowserArgs }): string {
  const g = a.args;
  switch (a.name) {
    case 'read_page': return 'Read the page';
    case 'open_tab': return `Open ${hostOf(String(g.url)) || 'a new tab'}`;
    case 'switch_tab': return 'Switch to another tab';
    case 'navigate': return `Go to ${hostOf(String(g.url)) || 'an address'}`;
    case 'scroll': return `Scroll ${String(g.to)}`;
    case 'fill_form': { const n = Object.keys((g.fields ?? {}) as object).length; return `Fill in ${n} box${n === 1 ? '' : 'es'}`; }
    case 'press': return `Press “${String(g.label)}”`;
    case 'press_after_ok': return `Press “${String(g.label)}” — after your yes`;
    case 'sheet_write': { const rows = (g.rows ?? []) as string[][]; return `Write ${rows.reduce((n, r) => n + r.length, 0)} cells from ${String(g.range)}, then read them back`; }
    case 'attach_file': return `Attach “${String(g.file).split('/').pop()}” to the form`;
    case 'save_file': return `Save “${String(g.name)}” in Protron's folder (${String(g.folder)})`;
    case 'done': return 'Finish';
    default: return a.name;
  }
}

interface Card { setStep(i: number, s: string, why?: string): void; ask(text: string): Promise<{ answer: 'yes' | 'no' | 'superseded'; by?: 'voice' | 'button' }> }

function actionCard(actions: ServerAction[]): Card {
  log().querySelector('.empty')?.remove();
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = '<h3>Steps</h3><ol></ol>';
  const ol = card.querySelector('ol')!;
  const items = actions.map(a => {
    const li = document.createElement('li');
    li.dataset.s = 'pending';
    const t = document.createElement('span');
    t.textContent = describe(a);
    li.appendChild(t);
    ol.appendChild(li);
    return li;
  });
  log().appendChild(card);
  scrollLog();
  return {
    setStep(i, s, why) {
      const li = items[i];
      if (!li) return;
      li.dataset.s = s;
      li.querySelector('.why')?.remove();
      if (why) { const w = document.createElement('span'); w.className = 'why'; w.textContent = why; li.firstElementChild!.appendChild(w); }
      scrollLog();
    },
    ask(text) {
      const box = document.createElement('div');
      box.className = 'ask';
      const p = document.createElement('p'); p.textContent = text;
      const row = document.createElement('div'); row.className = 'row';
      const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'btn approve'; yes.textContent = 'Approve';
      const no = document.createElement('button'); no.type = 'button'; no.className = 'btn'; no.textContent = 'Cancel';
      row.append(yes, no); box.append(p, row); card.appendChild(box);
      scrollLog();
      return new Promise(resolve => {
        const finish = (a: { answer: 'yes' | 'no' | 'superseded'; by?: 'voice' | 'button' }) => {
          waiting = null;
          box.remove();
          resolve(a);
        };
        waiting = { resolve: finish };
        yes.addEventListener('click', () => finish({ answer: 'yes', by: 'button' }));
        no.addEventListener('click', () => finish({ answer: 'no' }));
        yes.focus();
      });
    },
  };
}

/* ── Chat: the header ── */

let stepsLeftNow: number | null = null;
function showSteps(n: number | undefined): void {
  if (typeof n === 'number') stepsLeftNow = n;
  const el = $('steps-left');
  el.textContent = stepsLeftNow === null ? '' : stepsLeftNow < 0 ? 'Browser steps: unlimited on your plan' : `${stepsLeftNow} browser step${stepsLeftNow === 1 ? '' : 's'} left on your plan`;
}

async function showSite(): Promise<void> {
  const tab = await currentTab();
  const host = tab?.host ?? '';
  $('site-host').textContent = host || (tab?.url.startsWith('chrome') ? 'A Chrome page — Protron works on websites' : 'No website in this tab');
  $('site-host').title = host;
  const p = policyFor(host, policies);
  const sel = $<HTMLSelectElement>('policy');
  sel.value = p;
  sel.disabled = !host;
  $('policy-chip').dataset.policy = p;
}

async function setPolicy(policy: SitePolicy): Promise<void> {
  const tab = await currentTab();
  if (!tab?.host) return;
  try {
    const r = await api<{ policies?: Record<string, SitePolicy> }>('policy_set', { host: tab.host, policy });
    if (r.policies) policies = r.policies;
    say('note', `On ${tab.host}: ${({ never: 'Protron stays away.', read: 'Protron may only read.', fill: 'Protron may fill in, but not send.', submit: 'Protron may fill in and send — each send waits for your yes.' } as const)[policy]}`);
  } catch (e) {
    say('error', e instanceof Error ? e.message : 'That did not save.');
  }
  await showSite();
}

/* ── Protron's folder (files.ts) ── */

/** The folder button's look: a dot when Protron has no folder, or Chrome wants the customer's OK again. */
async function showFolder(): Promise<void> {
  const st = await folderState();
  const b = $('folder');
  b.dataset.state = st.state;
  b.title = st.state === 'ready' ? `Protron's folder: ${st.name} — one folder per business workspace (${folderNames().join(', ')})`
    : st.state === 'locked' ? `Protron's folder (${st.name}) needs your OK again — press to allow`
    : 'Choose a folder on this computer for Protron\'s documents';
}

/** Straight from the click, so Chrome may show its picker or its permission prompt. */
async function onFolder(): Promise<void> {
  const st = await folderState();
  const choose = st.state === 'ready' && confirm(`Protron's folder is “${st.name}”, with a folder for each business workspace: ${folderNames().join(', ')}.\n\nChoose a different folder?`);
  if (st.state === 'ready' && !choose) return;
  const r = await chooseFolder(choose);
  say(r.ok ? 'note' : 'error', r.message);
  await showFolder();
}

/* ── Voice out ── */

async function speak(text: string): Promise<void> {
  if (!voiceOn || !text.trim()) return;
  try {
    const r = await api<{ audio?: string; rate?: number }>('speak', { text: text.slice(0, 600) });
    if (r.audio) await playPcm(r.audio, Number(r.rate) || 24000);
  } catch (e) {
    /* No AI voice on this account (or it failed): the browser's own voice, rather than silence. */
    if (e instanceof ApiError && e.code !== 'unauthorised') speakWithBrowser(text);
  }
}

/* ── Voice in ── */

function setMic(state: 'idle' | 'listening' | 'thinking'): void {
  const m = $('mic');
  m.dataset.state = state;
  m.setAttribute('aria-label', state === 'listening' ? 'Stop listening' : 'Talk to Protron');
  $('mic-hint').textContent = state === 'listening' ? 'Listening… I stop when you pause.' : state === 'thinking' ? 'Writing down what you said…'
    : 'Just talk — I do the clicking and typing. Nothing is sent until you say yes.';
}

async function onMic(): Promise<void> {
  if (recording) { recording.stop(); return; }
  if (!(await micAllowed())) {
    askForMic();
    say('note', 'Allow the microphone in the tab that just opened, then press the mic again. You can type instead at any time.');
    return;
  }
  stopSpeaking();
  try {
    recording = await record(lvl => $('mic').style.setProperty('--lvl', lvl.toFixed(2)));
  } catch {
    say('error', 'I could not use the microphone. Check that one is plugged in and allowed for Protron for Chrome, or type instead.');
    return;
  }
  setMic('listening');
  const got = await recording.done;
  recording = null;
  if (!got) { setMic('idle'); say('note', 'I did not hear anything — press the mic and talk, or type it.'); return; }
  setMic('thinking');
  try {
    const r = await api<{ text?: string }>('transcribe', { mime: got.mime, audio: got.audio });
    const text = String(r.text ?? '').trim();
    setMic('idle');
    if (!text) { say('note', 'I did not catch that — try again, or type it.'); return; }
    void handleInput(text, true);
  } catch (e) {
    setMic('idle');
    if (!(e instanceof ApiError && e.code === 'unauthorised')) say('error', e instanceof Error ? e.message : 'I could not write down what you said.');
  }
}

/* ── The customer says something ── */

async function handleInput(text: string, spoken: boolean): Promise<void> {
  const t = text.trim();
  if (!t) return;
  say('user', t);
  if (waiting) {
    /* A card is waiting: a plain yes approves it, a no cancels it; anything else is a new instruction and the card is dropped. */
    const a = spokenAnswer(t);
    if (a === 'yes') { remember('user', t); waiting.resolve({ answer: 'yes', by: spoken ? 'voice' : 'button' }); return; }
    if (a === 'no') { remember('user', t); waiting.resolve({ answer: 'no' }); return; }
    queued = { text: t, spoken };
    waiting.resolve({ answer: 'superseded' });
    return;
  }
  if (working) {
    /* Mid-run: the words join the conversation and the next turn reads them. */
    remember('user', t);
    return;
  }
  void runRequest(t);
}

/* ── The agent loop ── */

const EMPTY_SHAPE = { headings: [], fields: [], buttons: [], messages: [] };

/** A site at `never`, or a Chrome page: only its address's origin goes, nothing from the page. */
const privateUrl = (t: TabInfo) => t.host ? `${new URL(t.url).origin}/` : t.url.slice(0, 40);

/** Protron's folder for the prompt: its state, folder names, file names and sizes — never contents. */
async function folderContext(): Promise<{ folder: string; folders: string[]; files: unknown[] }> {
  try {
    const l = await listFiles();
    return { folder: l.state, folders: folderNames(), files: l.files };
  } catch { return { folder: 'none', folders: folderNames(), files: [] }; }
}

async function gather(tab: TabInfo | null): Promise<{ page: Record<string, unknown>; tabs: unknown[]; screenshot?: unknown }> {
  const tabs = (await windowTabs()).slice(0, 30).map(t => policyFor(t.host, policies) === 'never'
    ? { id: t.id, title: '', url: privateUrl(t), active: t.active }
    : { id: t.id, title: t.title.slice(0, 120), url: t.url.slice(0, 500), active: t.active });
  if (!tab || policyFor(tab.host, policies) === 'never') {
    return { page: { url: tab ? privateUrl(tab) : '', title: '', shape: EMPTY_SHAPE, text: '' }, tabs };
  }
  let reading: PageReading | null = null;
  try { reading = await readPage(tab.id); } catch { /* a page Chrome keeps extensions out of (the Web Store, a PDF) */ }
  const page = reading
    ? { url: tab.url, title: reading.title || tab.title, shape: reading.shape, text: reading.text }
    : { url: tab.url, title: tab.title, shape: EMPTY_SHAPE, text: '' };
  const shot = wantsScreenshot(reading, tab.host, tab.url) ? await screenshot(tab.windowId) : null;
  return shot ? { page, tabs, screenshot: shot } : { page, tabs };
}

/** The action checked again, now, for the tab in front of the customer. */
async function checkLive(a: ServerAction, tab: TabInfo | null): Promise<BrowserChecked> {
  const host = tab?.host ?? '';
  /* A blank tab or a Chrome page may open or switch tabs (browserAgent.ts BLANK_TAB_ACTIONS), as on the server. */
  const c = host ? checkBrowserCall({ name: a.name, args: a.args }, host, policyFor(host, policies)) : checkBlankTabCall({ name: a.name, args: a.args });
  if (!c.ok) return c;
  if (c.name === 'open_tab' || c.name === 'navigate') {
    const h = hostOf(String(c.args.url));
    if (!policyAllows(policyFor(h, policies), 'read')) return { ok: false, error: `You've set ${h} so that I stay away from it.` };
  }
  if (c.name === 'switch_tab') {
    const t = await tabById(Number(c.args.tab_id));
    if (!t || t.windowId !== tab?.windowId) return { ok: false, error: 'That tab is not open in this window any more.' };
    if (policyFor(t.host, policies) === 'never') return { ok: false, error: `I don't work on ${t.host || 'that tab'}.` };
  }
  return c;
}

/** What goes in the record for a step: a button's or box's *label*, never what was typed. */
function stepLabel(c: { name: string; args: BrowserArgs }, out?: Outcome): string {
  if (out?.label) return out.label.slice(0, 80);
  const g = c.args;
  if (c.name === 'fill_form') return Object.keys((g.fields ?? {}) as object).join(', ').slice(0, 80);
  if (c.name === 'open_tab' || c.name === 'navigate') return hostOf(String(g.url));
  if (c.name === 'press' || c.name === 'press_after_ok') return String(g.label).slice(0, 80);
  if (c.name === 'sheet_write') return String(g.range);
  if (c.name === 'attach_file') return String(g.file).split('/').pop() ?? '';
  if (c.name === 'save_file') return String(g.name);
  if (c.name === 'scroll') return String(g.to);
  return '';
}

async function perform(c: Extract<BrowserChecked, { ok: true }>, tab: TabInfo): Promise<Outcome> {
  const g = c.args;
  try {
    switch (c.name) {
      case 'read_page': return { ok: true, label: '', message: 'Read the page again.' };
      case 'open_tab': {
        const t = await chrome.tabs.create({ url: String(g.url), active: true, windowId: tab.windowId });
        if (t.id != null) await settled(t.id);
        return { ok: true, label: hostOf(String(g.url)), message: `Opened ${hostOf(String(g.url))} in a new tab.` };
      }
      case 'switch_tab': {
        const t = await chrome.tabs.update(Number(g.tab_id), { active: true });
        return { ok: true, label: hostOf(t.url ?? ''), message: `Switched to “${(t.title ?? '').slice(0, 60)}”.` };
      }
      case 'navigate': {
        await chrome.tabs.update(tab.id, { url: String(g.url) });
        await settled(tab.id);
        return { ok: true, label: hostOf(String(g.url)), message: `Went to ${hostOf(String(g.url))}.` };
      }
      case 'scroll': return await scrollPage(tab.id, String(g.to));
      case 'fill_form': {
        const fields = g.fields as Record<string, string>;
        const done: string[] = [], failed: string[] = [];
        for (const [key, value] of Object.entries(fields)) {
          if (stopRequested) break;
          const r = await fillBox(tab.id, key, value);
          (r.ok ? done : failed).push(r.ok ? r.label : `${r.label}: ${r.message}`);
        }
        const all = Object.keys(fields).length;
        const msg = [done.length ? `Filled ${done.length} of ${all}: ${done.join(', ')}.` : '', failed.length ? `Not filled — ${failed.join('; ')}` : '',
          stopRequested && done.length + failed.length < all ? 'Stopped before the rest.' : ''].filter(Boolean).join(' ');
        return { ok: !failed.length && done.length === all, label: done.concat(failed.map(f => f.split(':')[0])).join(', ').slice(0, 80), message: msg || 'Nothing filled.' };
      }
      case 'press': return await pressControl(tab.id, String(g.label), false);
      case 'press_after_ok': return await pressControl(tab.id, String(g.label), true);
      case 'sheet_write': return await sheetWrite(tab.id, String(g.range), g.rows as string[][]);
      case 'attach_file': {
        const file = await readForAttach(String(g.file));
        return await attachFile(tab.id, String(g.box), file);
      }
      case 'save_file': {
        const saved = await saveDocument(String(g.folder), String(g.name), String(g.text));
        void showFolder();
        return { ok: true, label: saved, message: `Saved “${saved}” in Protron's folder, in ${String(g.folder)}.` };
      }
      default: return { ok: false, label: '', message: `${c.name} is not something I can do here.` };
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    return { ok: false, label: '', message: /cannot be scripted|Cannot access|chrome:\/\/|extensions gallery/i.test(m)
      ? 'Chrome does not let extensions work on this page.'
      : `That did not work${m ? ` (${m.slice(0, 120)})` : ''}.` };
  }
}

async function recordStep(name: string, host: string, label: string, outcome: 'done' | 'failed' | 'refused' | 'cancelled', message: string, approvedBy?: 'voice' | 'button'): Promise<void> {
  if (!runId) return;
  try {
    const r = await api<{ stepsLeft?: number }>('step', { runId, name, host, label, outcome, message: message.slice(0, 240), ...(approvedBy ? { approvedBy } : {}) });
    showSteps(r.stepsLeft);
  } catch { /* the record is best effort; the work itself happened (or did not) either way */ }
}

type RoundEnd = 'next' | 'finished' | 'halt';

/** One reply's actions, in order. 'next' reads the page and asks again; 'finished' is done; 'halt' waits for the customer. */
async function runActions(actions: ServerAction[]): Promise<{ end: RoundEnd; summary?: string }> {
  /* A reply that only finishes needs no card: its summary is said instead. */
  if (actions.length === 1 && actions[0].name === 'done') {
    const c = await checkLive(actions[0], await currentTab());
    return { end: 'finished', summary: c.ok ? String(c.args.summary ?? '') : '' };
  }
  const card = actionCard(actions);
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    if (stopRequested) { for (let j = i; j < actions.length; j++) card.setStep(j, 'cancelled'); return { end: 'halt' }; }
    let tab = await currentTab();
    let c = await checkLive(a, tab);
    if (!c.ok) {
      card.setStep(i, 'refused', c.error);
      remember('app', `Refused ${a.name}: ${c.error}`);
      await recordStep(a.name, tab?.host ?? '', stepLabel(a), 'refused', c.error);
      for (let j = i + 1; j < actions.length; j++) card.setStep(j, 'cancelled');
      return { end: 'next' };
    }
    if (c.name === 'done') {
      card.setStep(i, 'done');
      return { end: 'finished', summary: String(c.args.summary ?? '') };
    }
    let approvedBy: 'voice' | 'button' | undefined;
    /* The stricter of the two checks decides: a yes-card if either says so. */
    if (c.tier === 'yes' || a.tier === 'yes') {
      card.setStep(i, 'waiting');
      const text = c.confirmText || a.confirmText || `${describe(c)}?`;
      if (voiceOn) void speak(text.split('\n').slice(0, 2).join(' '));
      const ans = await card.ask(text);
      if (ans.answer !== 'yes') {
        const why = ans.answer === 'no' ? 'You said no.' : 'Dropped for your new instruction.';
        card.setStep(i, 'cancelled', why);
        for (let j = i + 1; j < actions.length; j++) card.setStep(j, 'cancelled');
        remember('app', `The customer did not approve ${describe(c)}.`);
        await recordStep(c.name, tab?.host ?? '', stepLabel(c), 'cancelled', why);
        return { end: 'halt' };
      }
      approvedBy = ans.by;
      /* The tab may have changed while the card waited: judged again for what is in front now. */
      tab = await currentTab();
      c = await checkLive(a, tab);
      if (!c.ok) {
        card.setStep(i, 'refused', c.error);
        remember('app', `Refused ${a.name} after the yes: ${c.error}`);
        await recordStep(a.name, tab?.host ?? '', stepLabel(a), 'refused', c.error, approvedBy);
        return { end: 'next' };
      }
    }
    if (!tab) { card.setStep(i, 'failed', 'There is no tab to work in.'); return { end: 'halt' }; }
    card.setStep(i, 'running');
    const out = await perform(c, tab);
    card.setStep(i, out.ok ? 'done' : 'failed', out.ok && c.name !== 'fill_form' ? undefined : out.message);
    remember('app', `${c.name}${out.label ? ` (${out.label})` : ''}: ${out.message}`);
    await recordStep(c.name, tab.host, stepLabel(c, out), out.ok ? 'done' : 'failed', out.message, approvedBy);
    if (!out.ok) {
      for (let j = i + 1; j < actions.length; j++) card.setStep(j, 'cancelled');
      return { end: 'next' };
    }
  }
  return { end: 'next' };
}

function setWorking(on: boolean): void {
  working = on;
  $('stop').hidden = !on;
  $('mic').dataset.busy = on ? '1' : '';
}

async function endRun(status: 'done' | 'stopped' | 'failed', summary = ''): Promise<void> {
  const id = runId;
  runId = null;
  goal = '';
  if (!id) return;
  try { await api('end_run', { runId: id, status, ...(summary ? { summary: summary.slice(0, 400) } : {}) }); } catch { /* best effort */ }
}

async function runRequest(text: string): Promise<void> {
  setWorking(true);
  stopRequested = false;
  remember('user', text);
  if (!runId) goal = text.slice(0, 300);
  try {
    for (let turnNo = 0; ; turnNo++) {
      if (stopRequested) return;
      if (turnNo >= MAX_TURNS_PER_REQUEST) {
        const m = `I've taken ${MAX_TURNS_PER_REQUEST} rounds on this, so I'm pausing here — the steps above show where I got to. Shall I carry on?`;
        say('protron', m); remember('protron', m); void speak(m);
        return;
      }
      const tab = await currentTab();
      const ctx = { ...(await gather(tab)), ...(await folderContext()) };
      if (stopRequested) return;
      abort = new AbortController();
      const res = await api<TurnRes>('turn', { ...(runId ? { runId } : { goal }), conversation, ...ctx }, true);
      abort = null;
      if (stopRequested) return;
      runId = res.runId ?? null;
      showSteps(res.stepsLeft);
      if (res.reply) { say('protron', res.reply); remember('protron', res.reply); void speak(res.reply); }
      for (const r of res.refused ?? []) {
        say('note', `I won't ${r.name.replace(/_/g, ' ')}: ${r.error}`);
        remember('app', `Refused ${r.name}: ${r.error}`);
      }
      const actions = (res.actions ?? []).slice(0, MAX_ACTIONS_PER_REPLY);
      /* No actions: a question for the customer, or an answer. The run stays open for their reply. */
      if (!actions.length) return;
      const round = await runActions(actions);
      if (round.end === 'finished') {
        if (round.summary && round.summary !== res.reply) { say('protron', round.summary); remember('protron', round.summary); void speak(round.summary); }
        await endRun('done', round.summary);
        return;
      }
      if (round.end === 'halt') return;
    }
  } catch (e) {
    abort = null;
    if (stopRequested || (e instanceof ApiError && (e.code === 'aborted' || e.code === 'unauthorised'))) return;
    /* The server's own words, as they are (no_ai, phi, ai_budget, no_steps, rate_limited, ai_failed…). */
    say('error', e instanceof Error ? e.message : 'Something went wrong.');
    await endRun('failed', e instanceof Error ? e.message : '');
  } finally {
    /* Ended here rather than in Stop itself, so a card Stop cancelled is recorded as cancelled under the run first. */
    if (stopRequested) await endRun('stopped');
    setWorking(false);
    const next = queued;
    queued = null;
    if (next && auth) void runRequest(next.text);
  }
}

/** Stop: the loop ends at once, a waiting card is cancelled, the run is recorded as stopped. */
function stopEverything(tell = true): void {
  if (!working && !waiting && !recording) { stopSpeaking(); return; }
  stopRequested = true;
  queued = null;
  abort?.abort();
  waiting?.resolve({ answer: 'no' });
  recording?.stop();
  stopSpeaking();
  if (tell) say('note', 'Stopped. Nothing more happens until you ask.');
  if (!working) void endRun('stopped');
}

/* ── Start ── */

async function startChat(): Promise<void> {
  if (!auth) { showConnect(); return; }
  $('connect').hidden = true;
  $('chat').hidden = false;
  $('workspace').textContent = [auth.workspace.label || auth.workspace.name, auth.user.name || auth.user.email].filter(Boolean).join(' · ');
  if (!log().children.length) showEmpty();
  await showSite();
  try {
    const h = await api<{ user?: Auth['user']; workspace?: Auth['workspace']; stepsLeft?: number; policies?: Record<string, SitePolicy>; businessWorkspaces?: { name?: string }[] }>('hello');
    policies = h.policies ?? {};
    /* An older server sends no list: everything goes in "General". */
    setBusinessWorkspaces((h.businessWorkspaces ?? []).map(b => String(b.name ?? '')).filter(Boolean));
    await showFolder();
    /* The app's own name for the workspace first (background.ts nameWorkspace); the server's business name when the app never said one. */
    const label = (await loadAuth())?.workspace.label || h.workspace?.name || auth?.workspace.name;
    $('workspace').textContent = [label || 'Workspace', h.user?.name || auth?.user.name || h.user?.email || auth?.user.email].filter(Boolean).join(' · ');
    showSteps(h.stepsLeft);
    await showSite();
  } catch (e) {
    if (!(e instanceof ApiError && e.code === 'unauthorised')) say('error', e instanceof Error ? e.message : 'I could not reach Protected Central.');
  }
}

async function init(): Promise<void> {
  setupConnect();
  try { voiceOn = (await chrome.storage.local.get('voiceOn')).voiceOn !== false; } catch { /* default on */ }
  $('voice-toggle').setAttribute('aria-pressed', String(voiceOn));
  $('voice-toggle').addEventListener('click', () => {
    voiceOn = !voiceOn;
    $('voice-toggle').setAttribute('aria-pressed', String(voiceOn));
    if (!voiceOn) stopSpeaking();
    void chrome.storage.local.set({ voiceOn });
  });
  $('mic').addEventListener('click', () => { void onMic(); });
  $('stop').addEventListener('click', () => stopEverything());
  $('folder').addEventListener('click', () => { void onFolder(); });
  $('say').addEventListener('submit', e => {
    e.preventDefault();
    const t = $<HTMLInputElement>('text');
    const v = t.value;
    t.value = '';
    void handleInput(v, false);
  });
  $('policy').addEventListener('change', () => { void setPolicy($<HTMLSelectElement>('policy').value as SitePolicy); });
  $('new-chat').addEventListener('click', () => {
    stopEverything(false);
    /* A run left open for the customer's answer ends with the old conversation. */
    if (!working) void endRun('stopped');
    conversation = [];
    showEmpty();
  });
  $('disconnect').addEventListener('click', async () => {
    if (!confirm('Disconnect this browser from Protected Central? You can connect it again from Settings → Integrations.')) return;
    await disconnected('Disconnected. To remove this browser for good, revoke it in Settings → Integrations → Protron for Chrome.');
  });
  chrome.tabs.onActivated.addListener(() => { void showSite(); });
  chrome.tabs.onUpdated.addListener((_id, ch, t) => { if (t.active && (ch.url || ch.status === 'complete')) void showSite(); });
  /* Pairing from the app's page lands in storage (background.ts): the panel follows. */
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !('auth' in ch)) return;
    void loadAuth().then(a => {
      if (a && (!auth || a.token !== auth.token)) { auth = a; void startChat(); return; }
      /* Same connection, the app said the workspace's name: the header follows. */
      if (a && auth && a.workspace.label && a.workspace.label !== auth.workspace.label) {
        auth = a;
        $('workspace').textContent = [a.workspace.label, a.user.name || a.user.email].filter(Boolean).join(' · ');
      }
    });
  });
  auth = await loadAuth();
  if (auth) await startChat(); else showConnect();
}

void init();
