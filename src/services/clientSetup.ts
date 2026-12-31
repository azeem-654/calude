/**
 * Setting up a business in the client finder, from the browser's side
 * (worker/src/routes/clientSetup.ts). The work is done on the server one small
 * job at a time; this asks for the next one, so what the screen says it is
 * doing is what it is doing.
 */
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';
import { currentActor } from './contactPermissions';
import { createList, loadLists } from './contactLists';
import { saveFinder } from './finders';
import { savePortfolio, saveProject } from './projects';
import { flushNow } from './serverData';
import { getActiveAccountId } from './tenancy';
import { business, type Answers, type SetupView } from '../../worker/src/lib/clientSetupPlan';

export type { Answers, Group, Lead, PlaceChoice, SetupView } from '../../worker/src/lib/clientSetupPlan';

export interface SetupReply { success?: boolean; error?: string; field?: string; code?: string; offline?: boolean }
export interface OpenSetup { id: string; title: string; screen: number; updatedAt: string; working: boolean }

async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<T & SetupReply> {
  try {
    const r = await fetch(`${API_BASE}/api/client-setup.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token: sessionToken(), accountId: getActiveAccountId(), ...extra }),
    });
    return await r.json() as T & SetupReply;
  } catch {
    return { success: false, offline: true, error: 'Could not reach the server. Check your connection.' } as T & SetupReply;
  }
}

type One = { setup: SetupView };
export type Source = { website: string } | { name: string; town: string; words: string };
export const openSetups = () => call<{ setups: OpenSetup[] }>('list');
export const startSetup = (s: Source) => call<One>('start', s);
export const readSetup = (id: string) => call<One>('get', { id });
export const stepSetup = (id: string) => call<One>('step', { id });
export const retrySetup = (id: string) => call<One>('retry', { id });
export const saveSetup = (id: string, answers: Answers, screen: number) => call('save', { id, answers, screen });
export const goSetup = (id: string, what: 'groups' | 'group' | 'recount' | 'look' | 'write', answers: Answers, screen: number, extra: { group?: string; again?: boolean } = {}) =>
  call<One>('go', { id, what, answers, screen, ...extra });
export const findPlace = (place: string) => call<{ place: { name: string; cc: string; wider: string } }>('place', { place });
export const discardSetup = (id: string) => call('discard', { id });

/**
 * It becomes a business workspace. The ids are made from the set-up's own, so a
 * press that half worked and is pressed again finishes the same one instead of
 * making a second.
 */
export async function finishSetup(v: SetupView, answers: Answers, daily: boolean): Promise<{ ok: boolean; projectId: string; error: string }> {
  const b = business(answers, v.found);
  const tail = v.id.replace(/^cs-/, '');
  const portfolioId = `pf-${tail}`; const projectId = `pj-${tail}`;
  const no = (r: { error?: string }) => ({ ok: false, projectId: '', error: r.error || 'That could not be saved. Try again.' });
  const groups = (v.found.groups ?? []).filter(g => answers.picked?.includes(g.id));
  const places = b.places.map(p => p.name);

  const pf = await savePortfolio({
    id: portfolioId, name: b.name, source: 'website',
    profile: {
      companyName: b.name, description: b.what, offer: [b.first, ...b.services.filter(s => s !== b.first)].filter(Boolean).join(', '),
      audience: groups.map(g => g.title).join(', '), industry: b.trade, tone: '', locations: places.join('; '), website: v.found.site ?? '',
      ...(answers.logo && answers.logo !== 'none' ? { logoUrl: answers.logo } : {}),
    },
  });
  if (!pf.success) return no(pf);
  const pj = await saveProject({
    id: projectId, name: b.name, portfolioId, kind: 'leadgen',
    objective: `Find new customers for ${b.first || b.name} by email: ${groups.map(g => g.title).join(', ')} in ${places.join(', ')}.`.slice(0, 1900),
    brief: {
      version: 1, prompt: b.what,
      /* Campaigns decide what is written and sent. The old daily planner has nothing to add. */
      plannerChannels: [],
      decided: [
        { question: 'What do you sell first?', answer: b.first }, { question: 'Where are your customers?', answer: places.join('; ') },
        { question: 'Who buys from you?', answer: groups.map(g => g.title).join(', ') }, { question: 'Who should we never write to?', answer: b.rivals.join(', ') },
      ].filter(x => x.answer),
    },
  });
  if (!pj.success) return no(pj);

  let finderId = '';
  if (daily) {
    const name = `${b.name} — prospects`;
    const list = loadLists().find(l => l.name === name && l.origin === 'prospecting')
      ?? createList({ name, type: 'static', memberIds: [], createdBy: currentActor().name, kind: 'cold', origin: 'prospecting' });
    await flushNow();
    const f = await saveFinder({ projectId, trades: groups.flatMap(g => g.count?.trades ?? []).slice(0, 8), places, perDay: PER_DAY, listId: list.id, listName: list.name });
    if (!f.success) return no(f);
    finderId = f.finderId;
  }
  const done = await call<{ kept: number }>('finish', { id: v.id, projectId, finderId });
  return done.success ? { ok: true, projectId, error: '' } : no(done);
}
/** New businesses a day, when they ask for the daily search. */
export const PER_DAY = 20;
