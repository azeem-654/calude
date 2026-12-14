/**
 * Settings → Integrations → Protron for Chrome (docs/claude/extension.md).
 *
 * Connect this browser, see the browsers connected (and disconnect one), and
 * see what Protron did in them — each step by name, site and button, never
 * what was typed. Behind `protron-chrome` (the incubator) until the
 * extension is in the Chrome Web Store.
 */
import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, PanelRight, Loader, Unplug } from 'lucide-react';
import {
  disconnectBrowser, listBrowsers, listRuns, offerCodeToExtension, startPairing, tellExtensionWorkspace,
  type BrowserRun, type PairedBrowser,
} from '../../services/protronChrome';

const CARD: React.CSSProperties = { backgroundColor: 'white', borderRadius: '18px', border: '1px solid #e6e9f0', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', padding: '24px', minWidth: 0 };
const BTN: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 10, border: '1px solid #e2e8f0', background: 'white', color: '#0f172a', fontSize: 13, fontWeight: 600, cursor: 'pointer' };
const PRIMARY: React.CSSProperties = { ...BTN, background: 'linear-gradient(135deg, #7c3aed, #4f46e5 55%, #0ea5e9)', color: 'white', border: 0 };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
const ACTION_WORDS: Record<string, string> = {
  read_page: 'Read the page', open_tab: 'Opened a tab', switch_tab: 'Switched tab', navigate: 'Went to a page', scroll: 'Scrolled',
  fill_form: 'Filled boxes', press: 'Pressed', press_after_ok: 'Pressed, with your OK', sheet_write: 'Wrote into a sheet',
  attach_file: 'Attached a file, with your OK', save_file: 'Saved a document in Protron\'s folder', done: 'Finished',
};

export default function ProtronChrome() {
  const [browsers, setBrowsers] = useState<PairedBrowser[] | null>(null);
  const [runs, setRuns] = useState<BrowserRun[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [state, setState] = useState<'idle' | 'working' | 'handed' | 'type'>('idle');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [b, r] = await Promise.all([listBrowsers(), listRuns()]);
    if (b.success) setBrowsers((b.devices as PairedBrowser[]) ?? []); else { setBrowsers([]); setError(String(b.error ?? 'Could not load your browsers.')); }
    if (r.success) setRuns((r.runs as BrowserRun[]) ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);
  /* A connected extension learns this workspace's name for its header (it lives only in this browser). */
  useEffect(() => { void tellExtensionWorkspace(); }, []);

  /*
   * `typeIt`: show the code instead of handing it over — for connecting
   * another browser or computer, or when this browser's extension would not
   * take it (local test A, 2026-12-14: with the extension installed the card
   * never showed a code, so typing one could not be tried from here).
   */
  const connect = async (typeIt = false) => {
    setError('');
    setState('working');
    const r = await startPairing();
    if (!r.success) { setState('idle'); setError(String(r.error ?? 'Could not make a code.')); return; }
    const c = { code: String(r.code), expiresAt: String(r.expiresAt) };
    setCode(c);
    if (typeIt) { setState('type'); return; }
    /* Installed here: the extension takes the code itself and connects. */
    const handed = await offerCodeToExtension(c.code);
    if (handed.ok) { setState('handed'); setCode(null); void load(); return; }
    setState('type');
    if (handed.error) setError(`This browser's Protron for Chrome could not connect: ${handed.error} Type the code below into its side panel instead.`);
  };

  const disconnect = async (id: string) => {
    const r = await disconnectBrowser(id);
    if (!r.success) setError(String(r.error ?? 'Could not disconnect it.'));
    /* The green "Connected" note was about the connection just ended (local test A, 2026-12-14). */
    setState('idle');
    setCode(null);
    void load();
  };

  return (
    <div style={CARD} data-testid="protron-chrome">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
        <span style={{ width: 44, height: 44, borderRadius: 12, background: '#1e1b4b', color: '#c7d2fe', display: 'grid', placeItems: 'center', flexShrink: 0 }}><PanelRight size={22} /></span>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', margin: 0 }}>Protron for Chrome</h3>
          <p style={{ fontSize: 13, color: '#64748b', margin: '4px 0 0', lineHeight: 1.5 }}>
            Protron in Chrome&rsquo;s side panel, working in your own tabs — web forms, Google Sheets, job applications. Just talk; it fills and clicks while you watch. Anything that sends, submits or applies waits for your yes, and it stays away from banks, payments, sign-in and government sites.
          </p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
          <button type="button" style={PRIMARY} onClick={() => void connect()} disabled={state === 'working'} data-testid="protron-chrome-connect">
            {state === 'working' ? <Loader size={15} className="spin" /> : <PanelRight size={15} />} Connect this browser
          </button>
          <button type="button" onClick={() => void connect(true)} disabled={state === 'working'} data-testid="protron-chrome-show-code"
            style={{ all: 'unset', cursor: 'pointer', fontSize: 12, color: '#6d28d9', textDecoration: 'underline' }}>
            Show a code to type instead
          </button>
        </div>
      </div>

      {state === 'handed' && (
        <p role="status" style={{ margin: '14px 0 0', padding: '10px 12px', borderRadius: 10, background: '#f0fdf4', color: '#166534', fontSize: 13 }}>
          <Check size={14} style={{ verticalAlign: '-2px' }} /> Connected — open Protron from the puzzle-piece menu in Chrome&rsquo;s toolbar (pin it to keep it handy).
        </p>
      )}
      {state === 'type' && code && (
        <div role="status" style={{ margin: '14px 0 0', padding: '14px', borderRadius: 12, background: '#f5f3ff', border: '1px solid #ddd6fe' }}>
          <p style={{ margin: 0, fontSize: 13, color: '#4c1d95' }}>Open Protron for Chrome in this browser&rsquo;s side panel and enter this code (it works once, for 10 minutes):</p>
          <p style={{ margin: '8px 0 0', fontSize: 28, fontWeight: 800, letterSpacing: '.12em', color: '#1e1b4b', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }} data-testid="protron-chrome-code">{code.code}</p>
          <p style={{ margin: '6px 0 0', fontSize: 12, color: '#6d28d9' }}>
            Not installed yet? It is not in the Chrome Web Store yet: until it is, your team loads it in Chrome → Extensions → Developer mode → Load unpacked.
          </p>
        </div>
      )}
      {error && <p role="alert" style={{ margin: '12px 0 0', color: '#b91c1c', fontSize: 13 }}>{error}</p>}

      <h4 style={{ fontSize: 13, fontWeight: 700, color: '#334155', margin: '20px 0 8px' }}>Connected browsers</h4>
      {browsers === null ? <p style={{ fontSize: 13, color: '#94a3b8', margin: 0 }}>Loading…</p>
        : !browsers.length ? <p style={{ fontSize: 13, color: '#94a3b8', margin: 0 }}>None yet.</p>
          : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
              {browsers.map(b => (
                <li key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 10 }}>
                  <span style={{ flex: '1 1 200px', minWidth: 0 }}>
                    <b style={{ fontSize: 13, color: '#0f172a' }}>{b.name}</b>
                    <span style={{ display: 'block', fontSize: 12, color: '#64748b' }}>Connected {when(b.createdAt)} · last used {when(b.lastSeenAt)}</span>
                  </span>
                  <button type="button" style={BTN} onClick={() => void disconnect(b.id)}><Unplug size={14} /> Disconnect</button>
                </li>
              ))}
            </ul>
          )}

      <h4 style={{ fontSize: 13, fontWeight: 700, color: '#334155', margin: '20px 0 8px' }}>What Protron did in your browser</h4>
      {!runs.length ? <p style={{ fontSize: 13, color: '#94a3b8', margin: 0 }}>Nothing yet. Each request and every step it took shows here for 30 days.</p> : (
        /* minmax(0, 1fr) and minWidth 0: a grid item is as wide as its longest unbroken line by default,
           so a long request pushed the row out of the card and the page scrolled sideways (Duet, 1440 px docked). */
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6, minWidth: 0 }}>
          {runs.map(r => (
            <li key={r.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, minWidth: 0 }}>
              <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}
                style={{ all: 'unset', boxSizing: 'border-box', width: '100%', display: 'flex', gap: 8, alignItems: 'center', padding: '10px 12px', cursor: 'pointer' }}>
                {open === r.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.goal || 'A request'}</span>
                <span style={{ fontSize: 12, color: r.status === 'done' ? '#166534' : r.status === 'running' ? '#6d28d9' : '#92400e', flexShrink: 0 }}>
                  {r.status === 'done' ? 'Done' : r.status === 'running' ? 'Working' : r.status === 'stopped' ? 'Stopped' : 'Did not finish'} · {r.steps} step{r.steps === 1 ? '' : 's'}
                </span>
              </button>
              {open === r.id && (
                <div style={{ padding: '0 12px 12px 34px', fontSize: 12, color: '#475569', overflowWrap: 'anywhere', minWidth: 0 }}>
                  {r.summary && <p style={{ margin: '0 0 6px' }}>{r.summary}</p>}
                  <p style={{ margin: '0 0 6px', color: '#94a3b8' }}>Started {when(r.startedAt)}</p>
                  <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 3 }}>
                    {r.items.map((st, i) => (
                      <li key={i}>
                        {ACTION_WORDS[st.action] ?? st.action}{st.label ? ` “${st.label}”` : ''}{st.host ? ` on ${st.host}` : ''} — {st.outcome === 'done' ? 'done' : st.outcome === 'refused' ? 'not allowed' : st.outcome === 'cancelled' ? 'cancelled' : 'did not work'}
                        {st.approvedBy ? ` (you said yes${st.approvedBy === 'voice' ? ' out loud' : ''})` : ''}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
