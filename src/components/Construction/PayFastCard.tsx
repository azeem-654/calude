/**
 * PayFast (Pakistan) for milestone invoices: the business's own merchant
 * account (worker/src/routes/payfast.ts). The Secured Key goes in and never
 * comes back — a blank box keeps the stored one — and any change needs
 * "Check with PayFast" again before clients see a Pay online button.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, Loader } from 'lucide-react';
import { BAD, MUTED, OK, WARN, box, btn, call, grid, input, label, primary } from './ui';

interface Config { merchantId: string; merchantName: string; mode: 'sandbox' | 'live'; hasKey: boolean; verifiedAt: string }

export default function PayFastCard({ readOnly }: { readOnly: boolean }) {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [form, setForm] = useState({ merchantId: '', merchantName: '', securedKey: '', mode: 'sandbox' as 'sandbox' | 'live' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const [busy, setBusy] = useState('');

  const load = async () => {
    const r = await call<{ config: Config | null }>('payfast', 'config_get');
    if (!r.success) { setMsg({ ok: false, text: r.error || 'Could not load PayFast.' }); return; }
    setCfg(r.config);
    if (r.config) setForm({ merchantId: r.config.merchantId, merchantName: r.config.merchantName, securedKey: '', mode: r.config.mode });
  };
  useEffect(() => { void load(); }, []);

  const run = async (action: string, extra: Record<string, unknown>, done: (r: { verified?: boolean; mode?: string }) => string) => {
    setBusy(action); setMsg(null);
    const r = await call<{ verified?: boolean; mode?: string }>('payfast', action, extra);
    setBusy('');
    if (!r.success) { setMsg({ ok: false, text: r.error || 'That did not work.', field: r.field }); return; }
    setMsg({ ok: true, text: done(r) });
    void load();
  };
  const bad = (f: string) => (msg && !msg.ok && msg.field === f ? { borderColor: BAD } : {});

  return (
    <section style={{ ...box, display: 'grid', gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Online payments — PayFast</h2>
      <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>
        Clients press <em>Pay online</em> on an invoice and pay on PayFast’s page by card, wallet or bank, with whatever your PayFast account offers. The money goes to your PayFast merchant account; the invoice is marked paid only when PayFast’s signed confirmation arrives. Use the sandbox first.
      </p>
      {cfg?.verifiedAt
        ? <div role="status" style={{ fontSize: 13, color: cfg.mode === 'live' ? OK : WARN, fontWeight: 600 }}><CheckCircle2 size={14} style={{ verticalAlign: -2 }} /> Checked {new Date(cfg.verifiedAt).toLocaleString()} — {cfg.mode === 'live' ? 'live: clients pay real money' : 'sandbox: test payments only, no real money'}.</div>
        : cfg ? <div role="status" style={{ fontSize: 13, color: WARN }}>Saved but not checked — clients do not see Pay online until you press Check with PayFast.</div>
        : <div style={{ fontSize: 13, color: MUTED }}>Not connected. Clients pay by bank transfer or Raast.</div>}
      <div style={grid(220)}>
        <label style={label}>Merchant ID
          <input data-field="pf.merchantId" style={{ ...input, ...bad('pf.merchantId') }} value={form.merchantId} disabled={readOnly} inputMode="numeric" onChange={e => setForm({ ...form, merchantId: e.target.value })} />
        </label>
        <label style={label}>Merchant name
          <input data-field="pf.merchantName" style={{ ...input, ...bad('pf.merchantName') }} value={form.merchantName} disabled={readOnly} onChange={e => setForm({ ...form, merchantName: e.target.value })} placeholder="As PayFast has it" />
        </label>
        <label style={label}>Secured Key
          <input data-field="pf.securedKey" type="password" autoComplete="off" style={{ ...input, ...bad('pf.securedKey') }} value={form.securedKey} disabled={readOnly} onChange={e => setForm({ ...form, securedKey: e.target.value })} placeholder={cfg?.hasKey ? 'Saved — leave blank to keep it' : 'From your PayFast merchant portal'} />
        </label>
        <label style={label}>Mode
          <select data-field="pf.mode" style={input} value={form.mode} disabled={readOnly} onChange={e => setForm({ ...form, mode: e.target.value as 'sandbox' | 'live' })}>
            <option value="sandbox">Sandbox (test payments)</option>
            <option value="live">Live (real money)</option>
          </select>
        </label>
      </div>
      {msg && <div role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 13, fontWeight: 600, color: msg.ok ? OK : BAD }}>{msg.text}</div>}
      {!readOnly && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={primary} disabled={!!busy} onClick={() => void run('config_save', form, r => (r.verified ? 'Saved.' : 'Saved. Now press Check with PayFast.'))}>{busy === 'config_save' && <Loader size={14} className="spin" />} Save</button>
          {cfg && <button type="button" style={btn} disabled={!!busy} onClick={() => void run('check', {}, r => `PayFast accepted these details (${r.mode === 'live' ? 'live' : 'sandbox'}). Clients now see Pay online on open invoices.`)}>{busy === 'check' && <Loader size={14} className="spin" />} Check with PayFast</button>}
          {cfg && <button type="button" style={{ ...btn, color: BAD }} disabled={!!busy} onClick={() => { if (window.confirm('Disconnect PayFast? Clients will no longer see Pay online.')) void run('disconnect', {}, () => 'Disconnected.'); }}>Disconnect</button>}
        </div>
      )}
    </section>
  );
}
