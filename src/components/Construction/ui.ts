/**
 * What the construction screens share: the look (the same as Estimating),
 * one way to call their routes, and downloads that need the session
 * (a plain link cannot carry the Authorization header).
 */
import type React from 'react';
import { API_BASE } from '../../services/apiBase';
import { sessionToken } from '../../services/auth';
import { getActiveAccountId } from '../../services/tenancy';

export const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0', WARN = '#b45309', OK = '#047857', BAD = '#b91c1c';
export const box: React.CSSProperties = { background: '#fff', borderRadius: 16, border: `1px solid ${LINE}`, padding: 'clamp(14px, 3vw, 20px)', minWidth: 0 };
export const input: React.CSSProperties = { width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '8px 10px', borderRadius: 9, border: `1px solid ${LINE}`, fontSize: 13, fontFamily: 'inherit', color: INK, background: '#fff' };
export const label: React.CSSProperties = { display: 'grid', gap: 5, fontSize: 12, fontWeight: 700, color: '#334155', minWidth: 0 };
export const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 9, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
export const primary: React.CSSProperties = { ...btn, background: '#17191c', color: '#fff', border: 'none' };
export const grid = (min: number): React.CSSProperties => ({ display: 'grid', gap: 10, gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${min}px), 1fr))` });
export const chip = (color: string): React.CSSProperties => ({ display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, color, background: `${color}14`, border: `1px solid ${color}33`, whiteSpace: 'nowrap' });

export type Answer<T> = T & { success?: boolean; error?: string; field?: string; code?: string };

export async function call<T>(route: 'design-jobs' | 'quotes' | 'estimates', action: string, extra: Record<string, unknown> = {}): Promise<Answer<T>> {
  try {
    const r = await fetch(`${API_BASE}/api/${route}.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: sessionToken(), accountId: getActiveAccountId(), action, ...extra }),
    });
    return await r.json() as Answer<T>;
  } catch {
    return { success: false, error: 'Could not reach the server. Check your connection and try again.' } as Answer<T>;
  }
}

/** Fetch a file with the session and hand it to the browser as a download. Returns an error to show, or ''. */
export async function download(path: string, filename: string): Promise<string> {
  try {
    const r = await fetch(`${API_BASE}${path}`, { headers: { Authorization: `Bearer ${sessionToken() || 'cookie'}` } });
    if (!r.ok || /json/.test(r.headers.get('Content-Type') ?? '')) {
      const j = await r.json().catch(() => ({})) as { error?: string };
      return j.error || 'The file could not be downloaded.';
    }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return '';
  } catch {
    return 'The file could not be downloaded. Check your connection and try again.';
  }
}

/** Upload one file as the raw body (no base64 — routes/designJobs.ts says why). */
export async function uploadDrawing(jobId: string, file: File, newVersion: boolean): Promise<Answer<{ id: string; version: number }>> {
  const q = new URLSearchParams({ action: 'upload', accountId: getActiveAccountId() ?? '', job: jobId, version: newVersion ? 'new' : 'current', name: file.name });
  try {
    const r = await fetch(`${API_BASE}/api/design-jobs.php?${q}`, { method: 'POST', headers: { Authorization: `Bearer ${sessionToken() || 'cookie'}` }, body: file });
    return await r.json() as Answer<{ id: string; version: number }>;
  } catch {
    return { success: false, error: 'The upload did not reach the server. Check your connection and try again.' } as Answer<{ id: string; version: number }>;
  }
}

export const accountQuery = () => encodeURIComponent(getActiveAccountId() ?? '');
export const day = (iso: string) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const tonnes = (kg: number | null | undefined) => (kg ? `${(kg / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 })} t` : '—');
