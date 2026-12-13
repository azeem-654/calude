/**
 * Protron's folder on the customer's computer (owner's request, 2026-12-13).
 *
 * The customer chooses the folder once, from the side panel (File System
 * Access: Chrome lets an extension write only to a folder the person picked
 * themselves, and never shows it the rest of the disk). Inside it, one folder
 * per business workspace, named from the server's list (`hello`) with
 * `folderNameFor`, so FILES in the prompt and the folders on disk match.
 *
 * The folder's handle is kept in IndexedDB (chrome.storage cannot hold one).
 * After Chrome restarts, Chrome may want the customer's OK again: that needs a
 * click, so the state is then 'locked' and the folder button asks again.
 *
 * Only names and sizes go to the server, never what is in a file. A file's
 * bytes leave this computer only through attach_file, after a yes.
 */
import { SAVE_FILE_MAX, SAVE_FILE_TYPES, folderNameFor, safeName } from '../../src/services/protron/browserAgent';
import { toBase64 } from './browser';

type Perm = 'granted' | 'denied' | 'prompt';
interface Dir {
  kind: 'directory'; name: string;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<Dir>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileH>;
  values(): AsyncIterable<Dir | FileH>;
  queryPermission(o: { mode: 'readwrite' }): Promise<Perm>;
  requestPermission(o: { mode: 'readwrite' }): Promise<Perm>;
}
interface FileH {
  kind: 'file'; name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(d: string | Blob): Promise<void>; close(): Promise<void> }>;
}
declare global { interface Window { showDirectoryPicker?: (o?: { id?: string; mode?: 'readwrite'; startIn?: string }) => Promise<Dir> } }

export type FolderState = 'ready' | 'locked' | 'none';
export interface FileEntry { folder: string; name: string; size: number }

/** Biggest file Protron will put into a form (what most job sites take is far less). */
export const ATTACH_MAX = 10 * 1024 * 1024;
const MIME: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', html: 'text/html', rtf: 'application/rtf',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', odt: 'application/vnd.oasis.opendocument.text',
};

/* ── The handle, kept between visits ── */

const DB = 'protron-files', STORE = 'handles', KEY = 'root';
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function kept(): Promise<Dir | null> {
  const db = await idb();
  return new Promise(resolve => {
    const g = db.transaction(STORE).objectStore(STORE).get(KEY);
    g.onsuccess = () => resolve((g.result as Dir | undefined) ?? null);
    g.onerror = () => resolve(null);
  });
}
async function keep(h: Dir): Promise<void> {
  const db = await idb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put(h, KEY);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

/* ── State ── */

let folders: string[] = ['General'];

/** The folder names for these business workspaces (at least "General"), de-duplicated. */
export function setBusinessWorkspaces(names: string[]): string[] {
  const out: string[] = [];
  for (const n of names) { const f = folderNameFor(n); if (!out.some(o => o.toLowerCase() === f.toLowerCase())) out.push(f); }
  folders = out.length ? out.slice(0, 20) : ['General'];
  return folders;
}
export const folderNames = () => folders.slice();

export async function folderState(): Promise<{ state: FolderState; name: string }> {
  try {
    const h = await kept();
    if (!h) return { state: 'none', name: '' };
    return { state: (await h.queryPermission({ mode: 'readwrite' })) === 'granted' ? 'ready' : 'locked', name: h.name };
  } catch { return { state: 'none', name: '' }; }
}

/** The root, only when Chrome already allows it (no prompt: this runs without a click). */
async function root(): Promise<Dir | null> {
  const h = await kept().catch(() => null);
  if (!h) return null;
  return (await h.queryPermission({ mode: 'readwrite' })) === 'granted' ? h : null;
}

async function makeFolders(h: Dir): Promise<void> {
  for (const f of folders) await h.getDirectoryHandle(f, { create: true });
}

/**
 * The folder button: allows the kept folder again, or (first time, or
 * `choose`) opens Chrome's picker. Must run straight from the click.
 */
export async function chooseFolder(choose = false): Promise<{ ok: boolean; message: string }> {
  try {
    const have = choose ? null : await kept().catch(() => null);
    if (have && (await have.requestPermission({ mode: 'readwrite' })) === 'granted') {
      await makeFolders(have);
      return { ok: true, message: `Protron's folder is “${have.name}”, with a folder for each business workspace: ${folders.join(', ')}.` };
    }
    if (!window.showDirectoryPicker) return { ok: false, message: 'This version of Chrome cannot give Protron a folder. Update Chrome and try again.' };
    const h = await window.showDirectoryPicker({ id: 'protron', mode: 'readwrite', startIn: 'documents' });
    await keep(h);
    await makeFolders(h);
    return { ok: true, message: `Protron's folder is now “${h.name}”. Inside it I made a folder for each business workspace: ${folders.join(', ')}. Put files there (a CV, a brochure) and I can attach them to forms.` };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return { ok: false, message: 'No folder chosen.' };
    return { ok: false, message: `I could not use that folder (${e instanceof Error ? e.message.slice(0, 100) : 'Chrome said no'}). Choose another, like one inside Documents.` };
  }
}

/** Names and sizes in each business workspace's folder, for the prompt. Never contents. */
export async function listFiles(): Promise<{ state: FolderState; files: FileEntry[] }> {
  const st = await folderState();
  if (st.state !== 'ready') return { state: st.state, files: [] };
  const h = await root();
  if (!h) return { state: 'locked', files: [] };
  const files: FileEntry[] = [];
  for (const f of folders) {
    let d: Dir;
    try { d = await h.getDirectoryHandle(f, { create: true }); } catch { continue; }
    let n = 0;
    for await (const e of d.values()) {
      if (e.kind !== 'file' || !safeName(e.name, 'file') || ++n > 40) continue;
      try { files.push({ folder: f, name: e.name, size: (await e.getFile()).size }); } catch { /* gone since listed */ }
    }
  }
  return { state: 'ready', files };
}

async function folderFor(folder: string): Promise<Dir> {
  if (!safeName(folder, 'folder') || !folders.includes(folder)) throw new Error(`“${folder.slice(0, 40)}” is not one of Protron's folders (${folders.join(', ')}).`);
  const h = await root();
  if (!h) throw new Error('Protron\'s folder needs your OK again — press the folder button at the top of the panel.');
  return h.getDirectoryHandle(folder, { create: true });
}

/** A file for attach_file: its bytes as base64, after the size and name checks. */
export async function readForAttach(path: string): Promise<{ name: string; type: string; b64: string }> {
  const [folder, name] = path.split('/');
  if (!name || !safeName(name, 'file')) throw new Error('That is not a file in Protron\'s folder.');
  const d = await folderFor(folder);
  let file: File;
  try { file = await (await d.getFileHandle(name)).getFile(); } catch { throw new Error(`There is no “${name}” in ${folder}.`); }
  if (file.size > ATTACH_MAX) throw new Error(`“${name}” is over 10 MB, too big to attach.`);
  if (!file.size) throw new Error(`“${name}” is empty.`);
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  return { name, type: file.type || MIME[ext] || 'application/octet-stream', b64: await toBase64(file) };
}

/** save_file: writes a new document; an existing name gets " (2)", " (3)"… — nothing is overwritten. */
export async function saveDocument(folder: string, name: string, text: string): Promise<string> {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (!safeName(name, 'file') || !SAVE_FILE_TYPES.includes(ext)) throw new Error('That is not a plain document name.');
  if (text.length > SAVE_FILE_MAX) throw new Error('That document is too long.');
  const d = await folderFor(folder);
  const stem = name.slice(0, -(ext.length + 1));
  let final = name;
  for (let i = 2; i < 50; i++) {
    try { await d.getFileHandle(final); final = `${stem} (${i}).${ext}`; } catch { break; }
  }
  const fh = await d.getFileHandle(final, { create: true });
  const w = await fh.createWritable();
  /* Windows Notepad and Word read UTF-8 with a BOM correctly; RTF is plain ASCII anyway. */
  await w.write(new Blob([ext === 'rtf' ? '' : '﻿', text.replace(/\n/g, '\r\n')], { type: MIME[ext] || 'text/plain' }));
  await w.close();
  return final;
}
