import type { ReactNode } from 'react';
import type { Network, Status, WorkItem, Workspace } from './types';
import { SERVICES, serviceById } from './services';
import { ICONS } from './icons';

/** What the panel shows: follows the map's selection. */
export type PanelFocus =
  | { kind: 'network' }
  | { kind: 'service'; serviceId: string }
  | { kind: 'group'; workspaceId: string; serviceId: string }
  | { kind: 'item'; workspaceId: string; serviceId: string; itemId: string };

const WORD: Record<Status, string> = { good: 'On track', watch: 'Watch', bad: 'Needs work' };

export function Glyph({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name] ?? ''} />
    </svg>
  );
}

function ago(iso?: string): string {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 2) return 'Updated just now';
  if (m < 60) return `Updated ${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `Updated ${h} h ago` : `Updated ${Math.round(h / 24)} days ago`;
}

function Bars({ values, status }: { values: number[]; status: Status }) {
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  return (
    <svg className="ps-bars" viewBox={`0 0 ${values.length * 6} 48`} preserveAspectRatio="none" role="img" aria-label="Last 30 days">
      {values.map((v, i) => {
        const h = 4 + ((v - min) / (max - min || 1)) * 42;
        return <rect key={i} x={i * 6 + 1} y={48 - h} width={4} height={h} rx={1.5} className={i === values.length - 1 ? `ps-bar-last ps-${status}` : 'ps-bar'} />;
      })}
    </svg>
  );
}

function StatusBar({ good, watch, bad }: { good: number; watch: number; bad: number }) {
  const t = good + watch + bad || 1;
  return (
    <span className="ps-sbar" aria-label={`${good} on track, ${watch} to watch, ${bad} need work`}>
      <i className="ps-good" style={{ width: `${(good / t) * 100}%` }} />
      <i className="ps-watch" style={{ width: `${(watch / t) * 100}%` }} />
      <i className="ps-bad" style={{ width: `${(bad / t) * 100}%` }} />
    </span>
  );
}

const count = (w: Workspace, s?: Status) => w.groups.reduce((n, g) => n + g.items.filter(i => !s || i.status === s).length, 0);

export interface DetailPanelProps {
  net: Network;
  focus: PanelFocus;
  /** A card Protron needs answered (approval, choice) — shown on top. */
  card?: ReactNode;
  onFocus: (f: PanelFocus) => void;
  /** Asks Protron to work on something (typed into the conversation for it). */
  onAsk: (text: string) => void;
  onOpen: (path: string) => void;
}

export default function DetailPanel({ net, focus, card, onFocus, onAsk, onOpen }: DetailPanelProps) {
  return (
    <div className="ps-panel">
      {card}
      {focus.kind === 'network' && <NetworkSummary net={net} onFocus={onFocus} />}
      {focus.kind === 'service' && <ServiceDetail net={net} id={focus.serviceId} onFocus={onFocus} onOpen={onOpen} />}
      {focus.kind === 'group' && <GroupDetail net={net} f={focus} onFocus={onFocus} />}
      {focus.kind === 'item' && <ItemDetail net={net} f={focus} onAsk={onAsk} onOpen={onOpen} />}
    </div>
  );
}

function NetworkSummary({ net, onFocus }: { net: Network; onFocus: (f: PanelFocus) => void }) {
  const ws = net.workspaces;
  const items = ws.flatMap(w => w.groups.flatMap(g => g.items.map(i => ({ w, g, i }))));
  const bad = items.filter(x => x.i.status === 'bad');
  const hs = ws.map(w => w.health).filter((h): h is number => h !== null);
  const avg = hs.length ? Math.round(hs.reduce((a, b) => a + b, 0) / hs.length) : null;
  const used = SERVICES.filter(s => ws.some(w => w.groups.some(g => g.service === s.id))).length;
  return (
    <section className="ps-card">
      <p className="ps-k">Your network</p>
      <h3 className="ps-h">{ws.length} workspaces, {items.length} live operations</h3>
      <div className="ps-tiles">
        <div><b>{bad.length}</b><span>Need work</span></div>
        <div><b>{avg === null ? '–' : `${avg}%`}</b><span>Average health</span></div>
        <div><b>{used}</b><span>Services in use</span></div>
        <div><b>{ws.reduce((s, w) => s + w.pulse, 0)}</b><span>Events in the last hour</span></div>
      </div>
      {bad.length > 0 && (
        <>
          <p className="ps-sub">Protron is watching these</p>
          <ul className="ps-list">
            {bad.slice(0, 5).map(({ w, g, i }) => (
              <li key={i.id}>
                <button type="button" onClick={() => onFocus({ kind: 'item', workspaceId: w.id, serviceId: g.service, itemId: i.id })}>
                  <span className="ps-dot ps-bad" /> <span className="ps-li-main"><b>{i.name}</b><small>{w.name} · {serviceById(g.service)?.name}</small></span><em className="ps-bad-t">{i.metric}</em>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="ps-hint">Drag to move, scroll or pinch to zoom. Click a workspace to open it, or a service to see who uses it.</p>
    </section>
  );
}

function ServiceDetail({ net, id, onFocus, onOpen }: { net: Network; id: string; onFocus: (f: PanelFocus) => void; onOpen: (p: string) => void }) {
  const def = serviceById(id);
  const st = net.services.find(s => s.id === id);
  if (!def) return null;
  const users = net.workspaces.filter(w => w.groups.some(g => g.service === id));
  return (
    <section className="ps-card">
      <p className="ps-k"><Glyph name={def.icon} size={15} /> Service</p>
      <h3 className="ps-h">{def.name}{def.coming ? ' (coming)' : ''}</h3>
      {st && <StatusBar good={st.good} watch={st.watch} bad={st.bad} />}
      <div className="ps-tiles">
        <div><b>{users.length}</b><span>Workspaces using it</span></div>
        <div><b>{st?.volume ?? '–'}</b><span>{st?.volumeLabel ?? 'This week'}</span></div>
      </div>
      <ul className="ps-list">
        {users.map(w => {
          const g = w.groups.find(x => x.service === id);
          if (!g) return null;
          const worst = g.items.some(i => i.status === 'bad') ? 'bad' : g.items.some(i => i.status === 'watch') ? 'watch' : 'good';
          return (
            <li key={w.id}>
              <button type="button" onClick={() => onFocus({ kind: 'group', workspaceId: w.id, serviceId: id })}>
                <span className={`ps-dot ps-${worst}`} /> <span className="ps-li-main"><b>{w.name}</b><small>{g.items.length} in {def.name}</small></span><em>{WORD[worst]}</em>
              </button>
            </li>
          );
        })}
      </ul>
      {!def.coming && <button type="button" className="ps-btn" onClick={() => onOpen(def.path)}>Open {def.name}</button>}
    </section>
  );
}

function GroupDetail({ net, f, onFocus }: { net: Network; f: Extract<PanelFocus, { kind: 'group' }>; onFocus: (f: PanelFocus) => void }) {
  const w = net.workspaces.find(x => x.id === f.workspaceId);
  const g = w?.groups.find(x => x.service === f.serviceId);
  const def = serviceById(f.serviceId);
  if (!w || !g) return null;
  return (
    <section className="ps-card">
      <p className="ps-k">{w.kind}</p>
      <h3 className="ps-h">{w.name}</h3>
      <div className="ps-tiles">
        <div><b>{w.health === null ? '–' : `${w.health}%`}</b><span>Health</span></div>
        <div><b>{w.groups.length}</b><span>Services in use</span></div>
        <div><b>{count(w)}</b><span>Live operations</span></div>
        <div><b>{count(w, 'bad')}</b><span>Need work</span></div>
      </div>
      <p className="ps-sub"><Glyph name={def?.icon ?? ''} size={15} /> {def?.name}</p>
      <ul className="ps-list">
        {g.items.map(i => (
          <li key={i.id}>
            <button type="button" onClick={() => onFocus({ kind: 'item', workspaceId: w.id, serviceId: g.service, itemId: i.id })}>
              <span className={`ps-dot ps-${i.status}`} /> <span className="ps-li-main"><b>{i.name}</b><small>{WORD[i.status]}</small></span><em className={`ps-${i.status}-t`}>{i.metric}</em>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ItemDetail({ net, f, onAsk, onOpen }: { net: Network; f: Extract<PanelFocus, { kind: 'item' }>; onAsk: (t: string) => void; onOpen: (p: string) => void }) {
  const w = net.workspaces.find(x => x.id === f.workspaceId);
  const i: WorkItem | undefined = w?.groups.find(g => g.service === f.serviceId)?.items.find(x => x.id === f.itemId);
  const def = serviceById(f.serviceId);
  if (!w || !i || !def) return null;
  const tr = i.trend ?? [];
  const delta = tr.length > 7 ? tr[tr.length - 1] - tr[tr.length - 8] : null;
  return (
    <section className="ps-card ps-item">
      <p className="ps-k"><Glyph name={def.icon} size={15} /> {w.name} · {def.name}</p>
      <h3 className="ps-h ps-h-lg">{i.name}</h3>
      <p className="ps-meta"><span className={`ps-pill ps-${i.status}`}>{WORD[i.status]}</span> <span>{ago(i.updatedAt)}</span></p>
      <div className="ps-metric">
        <div>
          <b>{i.metric}</b>
          {delta !== null && <small className={delta >= 0 ? 'ps-good-t' : 'ps-bad-t'}>{delta >= 0 ? '+' : ''}{Math.round(delta * 10) / 10} in 7 days</small>}
        </div>
        {tr.length > 1 && <Bars values={tr} status={i.status} />}
      </div>
      {i.stats && i.stats.length > 0 && (
        <div className="ps-tiles">{i.stats.map(s => <div key={s.label}><b>{s.value}</b><span>{s.label}</span></div>)}</div>
      )}
      <div className="ps-analysis">
        <p className="ps-sub"><Glyph name="cycle" size={15} /> Protron's analysis</p>
        <p>{i.note ?? (i.status === 'good' ? 'Doing well. Protron reuses what works here in similar workspaces.' : 'Protron is watching this and will tell you if it slips further.')}</p>
        <div className="ps-row">
          {i.status !== 'good' && <button type="button" className="ps-btn ps-go" onClick={() => onAsk(`Improve "${i.name}" in ${w.name}'s ${def.name}`)}>Ask Protron to improve it</button>}
          <button type="button" className="ps-btn" onClick={() => onOpen(i.path ?? def.path)}>Open in {def.name}</button>
        </div>
        <p className="ps-hint">Nothing is sent, published or changed until you say yes.</p>
      </div>
    </section>
  );
}
