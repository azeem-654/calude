/**
 * Which business workspace the client finder is showing: the left menu's
 * switcher sets it, the dashboard and the Campaigns link read it.
 *
 * Kept per browser and per account, not on the server: two people in one
 * account look at two businesses at the same time. An id that is no longer on
 * the board (deleted, or another account's) falls back to the first one.
 */
import { useEffect, useState } from 'react';
import { getActiveAccountId } from './tenancy';
import type { Project } from './projects';

const EVENT = 'pc-current-project';
const key = () => `pc_finder_project_${getActiveAccountId() ?? ''}`;
const read = () => { try { return window.localStorage.getItem(key()) ?? ''; } catch { return ''; } };

export function setCurrentProject(id: string): void {
  try { window.localStorage.setItem(key(), id); } catch { /* storage off: the first one is shown */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useCurrentProject(projects: Project[]): Project | null {
  const [id, setId] = useState(read);
  useEffect(() => {
    const on = () => setId(read());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return projects.find(p => p.id === id) ?? projects[0] ?? null;
}
