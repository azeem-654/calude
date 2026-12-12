/**
 * Reply box for a WhatsApp thread in the Inbox (worker/src/routes/whatsapp.ts).
 *
 * Free text inside the 24 hours after the customer last wrote; after that the
 * server refuses it and the box offers the workspace's approved templates
 * instead. The server appends what was sent to the thread, so the page pulls
 * the synced inbox afterwards rather than adding a message it cannot prove
 * was sent.
 */
import { useState } from 'react';
import { Loader, Send } from 'lucide-react';
import { waApi } from '../Settings/WhatsAppCard';
import { refreshFromCloud } from '../../services/serverData';

interface Template { name: string; language: string; category: string; status: string; body: string; params: number }

export default function WhatsAppReply({ phone }: { phone: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [pick, setPick] = useState('');
  const [params, setParams] = useState<string[]>([]);
  const chosen = templates?.find(t => `${t.name}:${t.language}` === pick);

  const after = async (r: { success?: boolean; error?: string; code?: string }) => {
    setBusy(false);
    if (!r.success) {
      setMsg({ ok: false, text: r.error || 'Not sent.' });
      if (r.code === 'outside_window' && !templates) {
        const t = await waApi<{ templates: Template[] }>('templates');
        setTemplates(t.success ? t.templates.filter(x => x.status === 'APPROVED') : []);
      }
      return;
    }
    setText(''); setPick(''); setParams([]);
    setMsg({ ok: true, text: 'Sent on WhatsApp.' });
    void refreshFromCloud();
  };

  const sendText = async () => {
    if (!text.trim()) return;
    setBusy(true); setMsg(null);
    await after(await waApi<{ code?: string }>('send', { to: phone, text }));
  };
  const sendTemplate = async () => {
    if (!chosen) return;
    setBusy(true); setMsg(null);
    await after(await waApi<{ code?: string }>('send_template', { to: phone, name: chosen.name, language: chosen.language, params }));
  };

  const box: React.CSSProperties = { width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '9px 11px', borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 13, fontFamily: 'inherit', background: '#fff', color: '#17191c' };
  return (
    <div data-testid="wa-reply" style={{ padding: '12px 22px', borderTop: '1px solid #f2f3f5', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <textarea data-field="wa.text" rows={2} value={text} onChange={e => setText(e.target.value)} placeholder="Reply on WhatsApp…" aria-label="Reply on WhatsApp" style={{ ...box, resize: 'vertical' }} />
        <button type="button" onClick={() => void sendText()} disabled={busy || !text.trim()} aria-label="Send on WhatsApp"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 12px', borderRadius: 10, border: 'none', background: '#16a34a', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer', flexShrink: 0 }}>
          {busy ? <Loader size={14} className="spin" /> : <Send size={14} />}
        </button>
      </div>
      {templates && (
        templates.length === 0
          ? <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>No approved templates yet. Create one in WhatsApp Manager, then press Sync templates in Settings → Integrations.</p>
          : (
            <div style={{ display: 'grid', gap: 6 }}>
              <select data-field="wa.template" value={pick} onChange={e => { setPick(e.target.value); setParams([]); }} style={box} aria-label="Approved template">
                <option value="">Choose an approved template</option>
                {templates.map(t => <option key={`${t.name}:${t.language}`} value={`${t.name}:${t.language}`}>{t.name} ({t.language}, {t.category.toLowerCase()})</option>)}
              </select>
              {chosen && <p style={{ margin: 0, fontSize: 12, color: '#64748b', overflowWrap: 'anywhere' }}>{chosen.body}</p>}
              {chosen && Array.from({ length: chosen.params }, (_, i) => (
                <input key={i} data-field="wa.params" value={params[i] ?? ''} placeholder={`Value for {{${i + 1}}}`} style={box}
                  onChange={e => setParams(p => { const n = [...p]; n[i] = e.target.value; return n; })} />
              ))}
              {chosen && <button type="button" onClick={() => void sendTemplate()} disabled={busy} style={{ justifySelf: 'start', padding: '8px 12px', borderRadius: 10, border: 'none', background: '#16a34a', color: '#fff', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}>Send template</button>}
            </div>
          )
      )}
      {msg && <div role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 12.5, fontWeight: 600, color: msg.ok ? '#15803d' : '#b91c1c' }}>{msg.text}</div>}
    </div>
  );
}
