/**
 * "Talk to it in your browser": a real conversation with a voice agent on
 * Vapi, on the page (services/vapiTalk.ts). What is said appears as it is
 * said; the finished transcript comes to the call log from Vapi's own record.
 */
import { useEffect, useRef, useState } from 'react';
import { Mic, Phone, PhoneOff } from 'lucide-react';
import { phoneVapi } from '../../services/engagement';
import { VapiTalk, type TalkLine, type TalkState } from '../../services/vapiTalk';

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0';

export default function TalkToAgent({ agentId, agentName, onEnded }: { agentId: string; agentName: string; onEnded: () => void }) {
  const [state, setState] = useState<TalkState | ''>('');
  const [lines, setLines] = useState<TalkLine[]>([]);
  const [why, setWhy] = useState('');
  const [level, setLevel] = useState(0);
  /* A dead or wrong microphone looks exactly like a call where nobody spoke,
     until the agent hangs up on the silence. Room noise reads about 0.02. */
  const [quiet, setQuiet] = useState(false);
  const heardAt = useRef(0);
  const talk = useRef<VapiTalk | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => () => talk.current?.end(), []);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [lines]);

  const start = async () => {
    setLines([]); setWhy(''); setState('connecting');
    const t = new VapiTalk({
      onState: (s, w) => {
        if (talk.current !== t) return;
        setState(s); setWhy(w ?? ''); setLevel(0); setQuiet(false); heardAt.current = Date.now();
        /* Vapi writes its report a few seconds after the call. */
        if (s === 'ended' || s === 'error') { talk.current = null; setTimeout(onEnded, 6_000); }
      },
      onLine: l => { setLines(x => [...x, l]); if (heardAt.current !== Infinity) heardAt.current = Date.now(); },
      onLevel: v => {
        setLevel(v);
        if (v > 0.06) heardAt.current = Infinity; // heard once: it works, and pauses are only pauses
        setQuiet(Date.now() - heardAt.current > 12_000);
      },
    });
    talk.current = t;
    if (!await t.openMic()) return;
    const r = await phoneVapi('web_test', agentId);
    if (talk.current !== t) return;
    if (!r.success || !r.url) { t.end(); setState('error'); setWhy(String(r.error ?? 'The call did not start.')); return; }
    t.connect(String(r.url));
  };

  const on = state === 'connecting' || state === 'live';
  const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 9, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', justifySelf: 'start' };
  return (
    <div style={{ display: 'grid', gap: 10, minWidth: 0 }}>
      {on
        ? <button type="button" style={{ ...btn, color: '#b42318' }} onClick={() => talk.current?.end()}><PhoneOff size={13} /> End the call</button>
        : <button type="button" style={btn} onClick={() => void start()}><Phone size={13} /> Talk to it in your browser</button>}
      {state && (
        <div style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: 12, display: 'grid', gap: 8, minWidth: 0 }}>
          <span role="status" style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: state === 'live' ? '#0f7b3d' : state === 'error' ? '#b42318' : MUTED }}>
            <Mic size={13} style={{ opacity: state === 'live' ? 0.4 + Math.min(0.6, level) : 0.5 }} />
            {state === 'connecting' ? 'Connecting. Allow the microphone if your browser asks.' : state === 'live' ? `On a call with ${agentName}. Speak normally.` : state === 'error' ? why : 'The call has ended. Its transcript will appear in the call log below.'}
          </span>
          {state === 'live' && quiet && <span role="alert" style={{ fontSize: 12.5, color: '#b45309', lineHeight: 1.5 }}>Nothing is coming from your microphone. Check it is not muted, or choose another one from the icon beside the web address.</span>}
          {lines.length > 0 && (
            <div ref={box} style={{ maxHeight: 260, overflowY: 'auto', display: 'grid', gap: 6, fontSize: 13.5, lineHeight: 1.55, color: INK }}>
              {lines.map((l, i) => <div key={i} style={{ overflowWrap: 'anywhere' }}><strong style={{ color: l.who === 'you' ? MUTED : '#5b46e5' }}>{l.who === 'you' ? 'You' : agentName}: </strong>{l.text}</div>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
