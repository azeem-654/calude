/**
 * What the 3D office shows, built from the real office state — the `DATA`
 * that public/office/scene.js draws (scripts/build-office-scene.mjs lists its
 * shape). Nothing here is invented: an empty desk is drawn empty, a missing
 * manager leaves the manager's chair empty.
 */
import { ROLE_COLOR, staffRole, workspaceName, type OfficeState, type Staff, type TaskStatus } from '../../services/office';

export interface SceneDesk { id: string; name: string; title: string; color: string; look: number; status: string; task: string; tasks: { title: string; status: TaskStatus }[]; waiting: number }
export interface SceneData {
  brand: string; initials: string; ownerName: string;
  stats: { atWork: number; waiting: number; workspaces: number };
  doors: { name: string; sub: string; color: string; needs: number }[];
  desks: (SceneDesk | null)[];
  /** Desk staff on this floor in all; the scene draws four at a time (`page`). */
  deskCount: number; page: number;
  manager: { id: string; name: string; look: number; team: number; waiting: number; today: string; summary: string } | null;
  reception: { id: string; name: string; look: number } | null;
  board: { col: 'todo' | 'doing' | 'needs' | 'done'; title: string }[];
  floorId: string;
}

const ON = (s: Staff) => !['interview'].includes(s.status);
const col = (st: TaskStatus): SceneData['board'][number]['col'] =>
  st === 'queued' ? 'todo' : st === 'working' ? 'doing' : st === 'waiting' ? 'needs' : 'done';
const initialsOf = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || 'PC';

/**
 * The floor has four desks; with more desk staff the owner pages through them
 * four at a time (`page`), each page drawn with its own people and screens —
 * the same desks, never a made-up fifth.
 */
export function buildSceneData(st: OfficeState, opts: { brand: string; ownerName: string; activeId: string | null; page?: number }): SceneData {
  const staff = st.staff.filter(ON);
  /* The open door is the workspace you are in when it has staff, else the busiest one. */
  const counts = new Map<string, number>();
  for (const s of staff) counts.set(s.accountId, (counts.get(s.accountId) ?? 0) + 1);
  const busiest = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const floorId = (opts.activeId && counts.has(opts.activeId) ? opts.activeId : busiest) || opts.activeId || '';
  const floor = staff.filter(s => s.accountId === floorId);

  const deskStaff = floor.filter(s => s.role !== 'manager' && s.role !== 'receptionist')
    .sort((a, b) => (a.desk < 0 ? 99 : a.desk) - (b.desk < 0 ? 99 : b.desk));
  const pages = Math.max(1, Math.ceil(deskStaff.length / 4));
  const page = Math.min(Math.max(0, opts.page ?? 0), pages - 1);
  /* Page one keeps the desks people chose; later pages seat the rest in order. */
  const firstPage: typeof deskStaff = [];
  const rest: typeof deskStaff = [];
  const taken = new Set<number>();
  for (const s of deskStaff) {
    if (s.desk >= 0 && s.desk < 4 && !taken.has(s.desk)) { taken.add(s.desk); firstPage.push(s); } else rest.push(s);
  }
  while (firstPage.length < 4 && rest.length) firstPage.push(rest.shift()!);
  const onPage = page === 0 ? firstPage : rest.slice((page - 1) * 4, page * 4);
  const desks: (SceneDesk | null)[] = [null, null, null, null];
  for (const s of onPage) {
    const want = page === 0 && s.desk >= 0 && s.desk < 4 && !desks[s.desk] ? s.desk : desks.findIndex(d => !d);
    if (want < 0) break;
    desks[want] = {
      id: s.id, name: s.name, title: staffRole(s.role)?.title ?? s.role, color: ROLE_COLOR[s.role] ?? '#5b7fd6', look: s.look, status: s.status,
      task: s.task && (s.task.status === 'working' || s.task.status === 'queued') ? s.task.title : '', tasks: s.recent ?? [], waiting: s.waiting,
    };
  }
  const m = floor.find(s => s.role === 'manager') ?? staff.find(s => s.role === 'manager');
  const team = m ? staff.filter(s => s.managerId === m.id) : [];
  const r = floor.find(s => s.role === 'receptionist') ?? staff.find(s => s.role === 'receptionist');

  const others = [...new Set([...counts.keys(), ...st.workspaces])].filter(id => id && id !== floorId);
  const doorOf = (id: string) => {
    const n = counts.get(id) ?? 0;
    return { name: workspaceName(id), sub: n ? `${n} AI staff` : 'No staff yet', color: id === floorId ? '#ec8366' : '#7cc4a1', needs: staff.filter(s => s.accountId === id).reduce((k, s) => k + s.waiting, 0) };
  };
  const doors = [others[0], floorId, others[1], others[2], others[3]].map(id => (id ? doorOf(id) : null))
    .map(d => d ?? { name: '+ New workspace', sub: 'Ask Protron to set one up', color: '#9aa3ad', needs: 0 });

  const board = staff.filter(s => s.task).map(s => ({ col: col(s.task!.status), title: `${s.name}: ${s.task!.title}` }));
  return {
    brand: opts.brand, initials: initialsOf(opts.brand), ownerName: opts.ownerName,
    stats: { atWork: staff.filter(s => s.status === 'working').length, waiting: staff.reduce((k, s) => k + s.waiting, 0), workspaces: Math.max(st.office.workspacesUsed, floorId ? 1 : 0) },
    doors, desks, deskCount: deskStaff.length, page,
    manager: m ? {
      id: m.id, name: m.name, look: m.look, team: team.length, waiting: team.reduce((k, s) => k + s.waiting, 0),
      today: team.find(s => s.task && (s.task.status === 'queued' || s.task.status === 'working'))?.task?.title ?? '', summary: '',
    } : null,
    reception: r ? { id: r.id, name: r.name, look: r.look } : null,
    board, floorId,
  };
}

/** What decides who is placed where; the scene is rebuilt when it changes, and only redrawn otherwise. */
export const sceneShape = (d: SceneData) => JSON.stringify([d.desks.map(x => x && [x.id, x.look, x.name]), d.manager && [d.manager.id, d.manager.look], d.reception && [d.reception.id, d.reception.look], d.doors.map(x => x.name), d.brand]);
