/**
 * The supplier of business people behind the client finder: who has the job at
 * a company, and their own work address. Without it, campaigns name only the
 * people a company names on its own website.
 *
 * Owner-only on the server; the key is encrypted and never shown again.
 */
import { useEffect, useState } from 'react';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import { peopleFinder, type PeopleCosts, type PeopleFinderState } from '../../services/peopleFinder';
import { askConfirm } from '../shared/ConfirmDialog';

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0';

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;
/** Cents as money. Under ten cents, to a tenth of a cent: that is the size of these prices. */
const money = (c: number) => (c > 0 && c < 10 ? `${(Math.round(c * 10) / 10).toLocaleString()}¢` : `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** What people cost the owner this month, by our own count. */
function Costs({ c, name }: { c: PeopleCosts; name: string }) {
  const cell = (label: string, value: string, small: string) => (
    <div style={{ flex: '1 1 130px', minWidth: 0 }}>
      <div style={{ fontSize: 11.5, color: MUTED }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700 }}>{value}</div>
      <div style={{ fontSize: 11.5, color: MUTED }}>{small}</div>
    </div>
  );
  return (
    <div>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>This month, for all customers</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {cell('Paid for', many(c.found, 'address', 'addresses'), `${many(c.credits, 'credit')}, with ${many(c.rows, 'name')} looked up`)}
        {cell('Cost', money(c.cents), c.typed ? `at your ${money(c.per1000)} for 1,000` : `at ${name}’s list price, ${money(c.per1000)} for 1,000`)}
        {cell('Used again, free', many(c.saved, 'address', 'addresses'), c.saved ? `${money(c.spared)} not spent` : 'none yet')}
        {cell('For each person reached', c.found + c.saved ? money(c.each) : 'None yet', `a customer pays ${money(c.sells)} an email`)}
      </div>
      <div style={{ color: MUTED, marginTop: 8 }}>
        {c.eachMail === null ? 'No first email has gone out this month, so there is no cost for each email yet.' : `${many(c.mailed, 'first email')} sent this month: ${money(c.eachMail)} of this cost for each.`}
        {' '}Kept for next time: {many(c.stored.people, 'person', 'people')}, {c.stored.addresses.toLocaleString()} with an address. AI and mailboxes are not in these figures. This is our own count; {name}’s is the one that is billed.
      </div>
      {c.customers.length > 1 && (
        <div style={{ marginTop: 8 }}>
          {c.customers.map(x => (
            <div key={x.owner} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{x.owner}</span><span style={{ whiteSpace: 'nowrap' }}>{x.found} paid, {x.saved} free, {money(x.cents)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PeopleFinderPanel() {
  const [st, setSt] = useState<PeopleFinderState | null>(null);
  const [key, setKey] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void peopleFinder('status').then(r => { if (alive && r.success) setSt(r); });
    return () => { alive = false; };
  }, []);
  if (!st) return null;
  const name = st.name ?? '';
  const run = async (what: 'save' | 'test' | 'remove' | 'price') => {
    setBusy(what); setMsg(null);
    const r = await peopleFinder(what, what === 'save' ? key.trim() : what === 'price' ? price.trim() : '');
    setBusy('');
    if (!r.success) { setMsg({ ok: false, text: r.error ?? 'That did not work.' }); return; }
    setSt(r);
    if (what === 'save') setKey('');
    if (what === 'price') { setPrice(''); setMsg({ ok: true, text: 'Saved. The costs above use it now.' }); return; }
    setMsg(what === 'remove' ? { ok: true, text: 'Disconnected. Campaigns use the names on each company’s own website.' }
      : r.tested?.ok ? { ok: true, text: `${what === 'save' ? 'Saved, encrypted, and ' : ''}${name} accepted it.` }
      : { ok: false, text: `${what === 'save' ? 'Saved, but it did not work. ' : ''}${r.tested?.error ?? 'No answer.'}` });
  };
  const b: React.CSSProperties = { padding: '9px 14px', borderRadius: 10, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
  const p: React.CSSProperties = { fontSize: 13, color: MUTED, margin: '0 0 12px', lineHeight: 1.6 };
  const pill = (bg: string, fg: string, text: React.ReactNode) =>
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: bg, color: fg }}>{text}</span>;

  return (
    <div style={{ background: '#fff', borderRadius: 18, border: `1px solid ${LINE}`, padding: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 4, flexWrap: 'wrap' }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: INK, margin: 0 }}>People finder ({name})</h3>
        {!st.set ? pill('#f1f5f9', MUTED, 'Not set') : st.status === 'ok' ? pill('#e8f6ee', '#0f7b3d', <><ShieldCheck size={10} /> Working</>)
          : st.status === 'error' ? pill('#fef2f2', '#b42318', 'Not working') : pill('#f1f5f9', MUTED, 'Saved, not tested')}
      </div>
      <p style={p}>
        Campaigns look for the person who decides at each company. They read the company’s own website first, which is free. When it
        names nobody, it looks among the people {name} told us about before, and only then is {name} asked who has that job there now, and for their work address. Without a key, those companies get the
        email at their shared address, like info@.
      </p>
      <p style={{ ...p, fontSize: 12.5 }}>
        Your {name} credits serve every customer, so each customer account is limited to {st.budget?.day ?? 0} found addresses a day and {(st.budget?.month ?? 0).toLocaleString()} a
        month, and an ended trial stops it. Its terms ask that the first email says the contact details came from {name}. We add that line.
        {' '}Get a key in your account at <a href="https://app.icypeas.com" target="_blank" rel="noopener noreferrer" style={{ color: INK, fontWeight: 600 }}>{name} <ExternalLink size={10} style={{ display: 'inline', verticalAlign: 'middle' }} /></a>.
      </p>
      {st.set && (
        <div style={{ fontSize: 12.5, color: INK, background: '#f8fafc', borderRadius: 10, padding: '10px 12px', marginBottom: 12, lineHeight: 1.6 }}>
          {st.costs && <Costs c={st.costs} name={name} />}
          {st.status === 'error' && st.lastError && <div style={{ color: '#b42318', marginTop: 4 }}>{st.lastError}</div>}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="password" autoComplete="off" value={key} aria-label={`${name} API key`} data-field="people.key" onChange={e => setKey(e.target.value)}
          placeholder={st.set ? 'Paste a new key to replace it' : `${name} API key`}
          style={{ flex: '1 1 240px', minWidth: 0, padding: '10px 12px', border: `1px solid ${LINE}`, borderRadius: 10, fontSize: 13, boxSizing: 'border-box', fontFamily: 'inherit', background: '#fff' }} />
        <button type="button" style={{ ...b, background: INK, color: '#fff', borderColor: INK }} disabled={!!busy || !key.trim()} onClick={() => void run('save')}>{busy === 'save' ? 'Checking…' : 'Save key'}</button>
        {st.set && <button type="button" style={b} disabled={!!busy} onClick={() => void run('test')}>{busy === 'test' ? 'Testing…' : 'Test connection'}</button>}
        {st.set && <button type="button" style={{ ...b, color: '#b42318' }} disabled={!!busy} onClick={async () => {
          if (await askConfirm({ title: 'Disconnect the people finder?', message: 'Campaigns go on with the names on each company’s own website.', confirmLabel: 'Disconnect', danger: true })) void run('remove');
        }}>Disconnect</button>}
      </div>
      {st.set && st.costs && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
          <label htmlFor="people-price" style={{ fontSize: 12.5, color: MUTED }}>What you pay for 1,000 credits, in US dollars</label>
          <input id="people-price" inputMode="decimal" value={price} data-field="people.price" onChange={e => setPrice(e.target.value)} placeholder={(st.costs.per1000 / 100).toFixed(2)}
            style={{ width: 90, padding: '9px 12px', border: `1px solid ${LINE}`, borderRadius: 10, fontSize: 13, boxSizing: 'border-box', fontFamily: 'inherit', background: '#fff' }} />
          <button type="button" style={b} disabled={!!busy || !price.trim()} onClick={() => void run('price')}>{busy === 'price' ? 'Saving…' : 'Save price'}</button>
        </div>
      )}
      {msg && <div role="status" style={{ marginTop: 10, fontSize: 12.5, fontWeight: 600, color: msg.ok ? '#0f7b3d' : '#b42318' }}>{msg.text}</div>}
    </div>
  );
}
