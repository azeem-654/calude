/**
 * Incoming webhooks, from the screen's side (routes/hooks.ts). Leads arrive at
 * /api/lead-webhook.php and are read by worker/src/lib/leadHook.ts.
 */
import { sessionToken } from './auth';
import { getActiveAccountId } from './tenancy';
import { API_BASE } from './apiBase';
import type { HookMapping, HookSettings, Lead } from '../../worker/src/lib/leadHook';

export type { HookMapping, HookSettings, Lead };
export { HOOK_TARGETS } from '../../worker/src/lib/leadHook';

export interface Hook {
  id: string;
  name: string;
  enabled: boolean;
  mapping: HookMapping;
  settings: HookSettings;
  /** The last record received, flattened: field → value. */
  sample: Record<string, string>;
  sampleAt: string | null;
  guessed: HookMapping;
  received: number;
  lastAt: string | null;
  createdAt: string;
}

export interface HookLogLine { at: string; status: 'created' | 'updated' | 'refused' | 'failed'; contactId: string; detail: string }

interface Reply { success: boolean; error?: string; message?: string; field?: string; [k: string]: unknown }

async function call<T extends Reply>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const accountId = getActiveAccountId();
  if (!accountId) return { success: false, error: 'Open a business workspace first.' } as T;
  try {
    const r = await fetch(`${API_BASE}/api/hooks.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: sessionToken(), accountId, action, ...extra }),
    });
    return await r.json() as T;
  } catch (e) {
    return { success: false, error: `Could not reach the server: ${e instanceof Error ? e.message : String(e)}` } as T;
  }
}

export const listHooks = () => call<Reply & { hooks?: Hook[] }>('list');
export const createHook = (name: string) => call<Reply & { hook?: Hook; address?: string }>('create', { name });
export const updateHook = (id: string, patch: { name?: string; mapping?: HookMapping; settings?: HookSettings; enabled?: boolean }) =>
  call<Reply & { hook?: Hook }>('update', { id, ...patch });
export const rotateHook = (id: string) => call<Reply & { address?: string }>('rotate', { id });
export const deleteHook = (id: string) => call('delete', { id });
export const hookLog = (id: string) => call<Reply & { log?: HookLogLine[] }>('log', { id });
export const previewHook = (id: string, mapping: HookMapping, settings: HookSettings) =>
  call<Reply & { preview?: Lead | { problem: string } | null }>('preview', { id, mapping, settings });

/**
 * The Google Apps Script that sends a sheet's new rows to an address.
 *
 * A timed trigger rather than onEdit/onChange: rows written by another tool
 * through Google's API (how chat inboxes such as AnyChat fill a sheet) fire
 * neither, so a script listening for edits would never see them. Every five
 * minutes it sends rows past the last one sent, 100 at a time, with row 1 as
 * the field names. It only moves on when the server answered, so an outage
 * resends rather than skips, and resending is harmless: contacts are matched
 * by email or phone.
 */
export function sheetsScript(address: string): string {
  return `/**
 * Protected Central: send this sheet's new rows to your CRM.
 *
 * 1. In the Google Sheet: Extensions -> Apps Script. Delete what is there,
 *    paste all of this, and save.
 * 2. Choose "setup" in the function list at the top and press Run. Allow the
 *    access Google asks for (it is your own script, sending to your own CRM).
 * 3. That's it. New rows are sent every 5 minutes. Row 1 must hold the column
 *    names (Name, Email, Phone ...). A "Protected Central" menu in the sheet
 *    can send now, or send every row again.
 */
const WEBHOOK_URL = '${address}';
const SHEET_NAME = ''; // blank = the first tab; or the tab's name, e.g. 'Leads'

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendNewRows') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendNewRows').timeBased().everyMinutes(5).create();
  sendNewRows();
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Protected Central')
    .addItem('Send new rows now', 'sendNewRows')
    .addItem('Send every row again', 'sendAllRows')
    .addToUi();
}

function sendAllRows() {
  PropertiesService.getDocumentProperties().deleteProperty('pc_last_row');
  sendNewRows();
}

function sendNewRows() {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) return;
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
    if (!sheet) throw new Error('No tab called ' + SHEET_NAME);
    var props = PropertiesService.getDocumentProperties();
    var last = Number(props.getProperty('pc_last_row') || 1);
    var end = sheet.getLastRow();
    if (end <= last) return;
    var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
    for (var start = last + 1; start <= end; start += 100) {
      var n = Math.min(100, end - start + 1);
      var rows = sheet.getRange(start, 1, n, header.length).getDisplayValues();
      var records = [];
      rows.forEach(function (r, i) {
        var o = { _sheet: sheet.getName(), _row: start + i };
        var filled = 0;
        header.forEach(function (h, j) { if (h && r[j] !== '') { o[h] = r[j]; filled++; } });
        if (filled) records.push(o);
      });
      if (records.length) {
        var res = UrlFetchApp.fetch(WEBHOOK_URL, {
          method: 'post', contentType: 'application/json',
          payload: JSON.stringify(records), muteHttpExceptions: true,
        });
        var code = res.getResponseCode();
        console.log('Rows ' + start + '-' + (start + n - 1) + ': ' + code + ' ' + res.getContentText().slice(0, 300));
        // Busy, paused or a wrong address: stop and try these rows again next time.
        if (code !== 200 && code !== 400) return;
      }
      props.setProperty('pc_last_row', String(start + n - 1));
    }
  } finally {
    lock.releaseLock();
  }
}
`;
}

/** A one-line test a person can paste into a terminal. */
export const curlExample = (address: string) =>
  `curl -X POST '${address}' -H 'Content-Type: application/json' -d '{"name":"Test Lead","email":"test@example.com","phone":"+1 555 0100"}'`;
