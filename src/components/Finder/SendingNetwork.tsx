/**
 * The owner's sending network (worker/src/lib/sendNetwork.ts): the mail server
 * emails leave by, the domains they come from, and how far each mailbox's
 * warm-up is. One page for all customers: none of them sees it.
 */
import { useCallback, useEffect, useState } from 'react';
import { Check, CircleAlert, Loader, Plus, RefreshCw, X } from 'lucide-react';
import { network, networkZones, type NetworkReply, type NetworkView } from '../../services/clientSending';
import { Refusal, Sure, type Question, type Wrong } from './parts';
import { many, when } from './words';
import './finder.css';

type Domain = NetworkView['domains'][number];
type Box = Domain['boxes'][number];

export default function SendingNetwork() {
  const [v, setV] = useState<NetworkView | null>(null);
  const [no, setNo] = useState('');
  const [error, setError] = useState<Wrong | null>(null);
  const [busy, setBusy] = useState('');
  const [ask, setAsk] = useState<Question | null>(null);
  const take = useCallback((r: NetworkReply) => { if (r.success) { setV(r.network); setNo(''); } return !!r.success; }, []);
  useEffect(() => { void network('get').then(r => { if (!take(r)) setNo(r.error || 'The sending network could not be read.'); }); }, [take]);
  const act = useCallback(async (name: string, go: () => Promise<NetworkReply>): Promise<boolean> => {
    setBusy(name); setError(null);
    const r = await go();
    setBusy('');
    if (take(r)) return true;
    setError({ field: r.field ?? '', text: r.error || 'That did not work. Try again.' });
    return false;
  }, [take]);
  if (!v) return no ? <div className="fd fd-page"><div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden /><div><b>{no}</b></div></div></div> : <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Reading the network…</div>;
  const all = v.domains.flatMap(d => d.boxes);
  return (
    <div className="fd fd-page fd-mid" data-testid="fd-network">
      <header className="fd-head"><div><h1>Sending network</h1><p>Your own domains and their mailboxes. They write the emails of every customer, and customers never see this page.</p></div></header>
      <dl className="fd-tiles">
        <div><dt>People a day, now</dt><dd>{v.road.cap.toLocaleString()}</dd><dd className="fd-sub">{v.road.state === 'open' ? 'all customers together' : v.road.from ? `opens about ${when(v.road.from, true)}` : 'nothing can go yet'}</dd></div>
        <div><dt>Mailboxes</dt><dd>{all.filter(b => b.state !== 'off').length}</dd><dd className="fd-sub">{all.filter(b => b.state === 'warming').length} warming up</dd></div>
        <div><dt>Sent in 7 days</dt><dd>{all.reduce((n, b) => n + b.sentWeek, 0).toLocaleString()}</dd><dd className="fd-sub">{many(all.reduce((n, b) => n + b.badWeek, 0), 'came back', 'came back')}</dd></div>
      </dl>
      <Refusal error={error} field="" />
      <Server v={v} act={act} busy={busy} error={error} />
      <AddDomain v={v} act={act} busy={busy} error={error} />
      {v.domains.map(d => <DomainCard key={d.id} d={d} act={act} busy={busy} error={error} setAsk={setAsk} />)}
      <section className="fd-card" aria-labelledby="fn-how"><h2 id="fn-how">How the warm-up works</h2>
        <ul className="fd-dotted">
          <li>For 14 days a new mailbox writes only to your other mailboxes and to your own inboxes elsewhere. About half are answered. This proves that emails arrive and pass the sender check.</li>
          <li>Then it may write to 5 people a day, and to a few more each day until 25, three weeks later. This slow rise is what teaches Gmail and Outlook to trust it. Nothing makes it faster.</li>
          <li>When more than 1 in 20 emails come back, the whole domain rests for 7 days and starts again from 5.</li>
          <li>Use at least two domains, and never the one your business lives on.</li>
        </ul></section>
      {!!v.unplaced.length && (
        <section className="fd-card" aria-labelledby="fn-lost"><h2 id="fn-lost">Messages that belong to no campaign</h2><p className="fd-help">They came to one of these mailboxes, and do not answer an email we can find. Kept for 60 days.</p>
          <ul className="fd-mails">{v.unplaced.map(m => <li key={m.id} className="fd-mail-item"><details><summary><span className="fd-mail-top"><span><b>{m.name || m.email}</b><small>{m.subject || 'No subject'}</small></span><small>{when(m.at)}</small></span></summary><p className="fd-help">{m.email}</p><div className="fd-mail-body">{m.body}</div></details></li>)}</ul></section>
      )}
      {ask && <Sure q={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}
interface Part { v: NetworkView; act: (name: string, go: () => Promise<NetworkReply>) => Promise<boolean>; busy: string; error: Wrong | null }

function Server({ v, act, busy, error }: Part) {
  const o = v.server;
  const [open, setOpen] = useState(!o);
  const [f, setF] = useState({ host: o?.host ?? '', port: String(o?.port ?? 587), username: o?.username ?? '', password: '', spf: o?.spf ?? '', seeds: (o?.seeds ?? []).join(', '), allowed: o?.allowed ?? false });
  const box = (k: 'host' | 'username' | 'password' | 'spf' | 'seeds', label: string, hint: string, more: Record<string, unknown> = {}) => (
    <label className="fd-field"><span>{label} {hint && <small>{hint}</small>}</span>
      <input type="text" autoComplete="off" spellCheck={false} maxLength={400} data-field={`network.${k}`} aria-invalid={error?.field === `network.${k}`} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} {...more} /><Refusal error={error} field={`network.${k}`} /></label>);
  return (
    <section className="fd-card fd-stack" aria-labelledby="fn-server">
      <div className="fd-people-top"><div><h2 id="fn-server">Outgoing mail server</h2><p className="fd-help">{o ? `${o.host}, as ${o.username}` : 'Not connected yet'}</p></div>{o && <button type="button" className="fd-btn" aria-expanded={open} onClick={() => setOpen(x => !x)}>{open ? 'Close' : 'Change it'}</button>}</div>
      {!o && <p className="fd-send-note"><CircleAlert size={16} aria-hidden /> Cloudflare takes in the mail of your domains, but does not send emails like these: its rules allow only sign-in codes and receipts. Choose an email service whose terms allow first emails to businesses, and put its SMTP details here.</p>}
      {open && (
        <form className="fd-stack" onSubmit={async e => { e.preventDefault(); if (await act('server', () => network('server', { server: { ...f, port: Number(f.port) } }))) { setF(x => ({ ...x, password: '' })); setOpen(false); } }}>
          <div className="fd-two">
            {box('host', 'Server', '', { placeholder: 'smtp.example.com' })}
            <label className="fd-field"><span>Port</span><select data-field="network.port" value={f.port} onChange={e => setF({ ...f, port: e.target.value })}>{['587', '465', '2525', ...(['587', '465', '2525'].includes(f.port) ? [] : [f.port])].map(p => <option key={p}>{p}</option>)}</select><Refusal error={error} field="network.port" /></label>
            {box('username', 'User name', '')}
            {box('password', 'Password or key', o?.hasPassword ? 'leave empty to keep the one saved' : '', { type: 'password', autoComplete: 'new-password' })}
            {box('spf', 'SPF part', 'on the service’s set-up page', { placeholder: 'include:spf.example.com' })}
            {box('seeds', 'Your own inboxes elsewhere', 'Gmail or Outlook, with commas; optional', { placeholder: 'you@gmail.com' })}
          </div>
          <label className="fd-tick"><input type="checkbox" data-field="network.allowed" checked={f.allowed} onChange={e => setF({ ...f, allowed: e.target.checked })} /><span>I read this service’s terms. They allow first emails to businesses that did not ask for them.</span></label><Refusal error={error} field="network.allowed" />
          <div className="fd-actions"><button type="submit" className="fd-btn fd-btn-main" disabled={!!busy}>{busy === 'server' && <Loader size={15} className="spin" aria-hidden />} Try it and save</button></div>
        </form>
      )}
    </section>
  );
}

function AddDomain({ v, act, busy, error }: Part) {
  const [zones, setZones] = useState<{ domain: string; status: string; why: string }[] | null>(null);
  const [bad, setBad] = useState('');
  const [pick, setPick] = useState('');
  const look = async () => { setBad(''); const r = await networkZones(); if (r.success) setZones(r.zones); else setBad(r.error || 'Your domains could not be read.'); };
  const free = zones?.filter(z => !z.why) ?? [], taken = zones?.filter(z => z.why) ?? [];
  return (
    <section className="fd-card fd-stack" aria-labelledby="fn-add">
      <div className="fd-people-top"><div><h2 id="fn-add">Add a domain</h2><p className="fd-help">{v.cloudflare ? 'From your Cloudflare account. Use one you bought for this: a harmed name cannot be repaired.' : 'Cloudflare is not connected. Put its token under Platform services, Email on customers’ domains.'}</p></div>
        {!zones && v.cloudflare && <button type="button" className="fd-btn" onClick={() => void look()}><Plus size={15} aria-hidden /> Show my domains</button>}</div>
      {bad && <p className="fd-error" role="alert">{bad}</p>}
      {zones && (free.length ? (
        <form className="fd-adder" onSubmit={async e => { e.preventDefault(); if (await act('domain', () => network('domain', { domain: pick }))) { setPick(''); setZones(null); } }}>
          <select data-field="network.domain" aria-label="Domain" value={pick} onChange={e => setPick(e.target.value)}><option value="">Choose a domain</option>{free.map(z => <option key={z.domain} value={z.domain}>{z.domain}{z.status === 'active' ? '' : ' (not active yet)'}</option>)}</select>
          <button type="submit" className="fd-btn fd-btn-main" disabled={!pick || !!busy}>{busy === 'domain' && <Loader size={15} className="spin" aria-hidden />} Add it</button></form>
      ) : <p className="fd-none">No other domain on the account can join.</p>)}
      <Refusal error={error} field="network.domain" />
      {!!taken.length && <details className="fd-more"><summary>{many(taken.length, 'domain', 'domains')} left out, and why</summary><ul>{taken.map(z => <li key={z.domain}>{z.domain}: {z.why}</li>)}</ul></details>}
    </section>
  );
}

const STATE: Record<Box['state'], [string, string]> = { setup: ['Waiting for its domain', 'idle'], warming: ['Warming up', 'warn'], rising: ['Rising', 'good'], sending: ['Sending', 'good'], resting: ['Resting', 'warn'], off: ['Off', 'idle'] };
function DomainCard({ d, act, busy, error, setAsk }: Omit<Part, 'v'> & { d: Domain; setAsk: (q: Question) => void }) {
  const [names, setNames] = useState('');
  const [here, setHere] = useState(false);
  return (
    <section className="fd-card fd-stack" aria-label={d.domain}>
      <div className="fd-people-top"><div><h2>{d.domain}</h2><p className="fd-help">{d.restUntil ? `Resting until ${when(d.restUntil, true)}. ${d.restWhy}` : d.ready ? 'Ready' : 'Not ready yet'}{d.checkedAt ? `. Looked at ${when(d.checkedAt)}` : ''}</p></div>
        <div className="fd-lead-b"><button type="button" className="fd-btn" disabled={!!busy} onClick={() => void act(`c-${d.id}`, () => network('check', { id: d.id }))}>{busy === `c-${d.id}` ? <Loader size={15} className="spin" aria-hidden /> : <RefreshCw size={15} aria-hidden />} Check again</button>
          <button type="button" className="fd-text" disabled={!!busy} onClick={() => setAsk({ title: `Take ${d.domain} out?`, bad: true, yes: 'Take it out', text: <p>Its mailboxes stop sending and their warm-up is lost. Its records in Cloudflare stay as they are.</p>, onYes: async () => { await act(`r-${d.id}`, () => network('remove', { id: d.id })); } })}>Take out</button></div></div>
      <ul className="fd-checks">{d.checks.map(x => <li key={x.key} data-ok={x.ok ? '1' : undefined}>{x.ok ? <Check size={14} aria-label="Done" /> : <X size={14} aria-label="Missing" />}<span>{CHECK[x.key]}<small>{x.text}</small></span></li>)}</ul>
      {!!d.boxes.length && (
        <table className="fd-table fd-boxes"><thead><tr><th scope="col">Mailbox</th><th scope="col">Today</th><th scope="col">To people, 7 days</th><th scope="col"><span className="fd-sr">Switch</span></th></tr></thead>
          <tbody>{d.boxes.map(b => (
            <tr key={b.id}>
              <th scope="row"><span>{b.address}</span><span className="fd-pill" data-tone={STATE[b.state][1]}>{STATE[b.state][0]}{b.state === 'warming' && b.day < 14 ? `, day ${b.day + 1} of 14` : ''}</span>
                {(b.problem || b.why) && <small>{b.problem || b.why}</small>}{b.state === 'warming' && <small>{many(b.arrived, 'check has', 'checks have')} arrived{!b.problem && !b.why && b.opens ? `. First people about ${when(b.opens, true)}` : ''}</small>}</th>
              <td data-label="Today">{b.cap ? `${b.sentToday} of ${b.cap}` : `${b.warmToday} of ${b.warm} checks`}</td>
              <td data-label="7 days">{b.sentWeek ? `${b.sentWeek}, ${b.badWeek} back` : 'None'}</td>
              <td data-label=""><button type="button" className="fd-text" disabled={!!busy} onClick={() => void act(`s-${b.id}`, () => network('switch', { id: b.id, off: b.state !== 'off' }))}>{b.state === 'off' ? 'Switch on' : 'Switch off'}</button></td>
            </tr>))}</tbody></table>
      )}
      {d.boxes.length < 5 && (
        <form className="fd-adder" onSubmit={async e => { e.preventDefault(); setHere(true); if (await act(`b-${d.id}`, () => network('boxes', { id: d.id, names }))) { setNames(''); setHere(false); } }}>
          <input type="text" data-field="network.box" aria-label={`New mailboxes on ${d.domain}`} placeholder="New mailboxes: azeem, sara" maxLength={200} value={names} onChange={e => setNames(e.target.value)} />
          <button type="submit" className="fd-btn" disabled={!names.trim() || !!busy}><Plus size={15} aria-hidden /> Add</button></form>)}
      {here && <Refusal error={error} field="network.box" />}
    </section>
  );
}
const CHECK: Record<Domain['checks'][number]['key'], string> = { zone: 'Domain', receive: 'Receiving', spf: 'SPF record', dkim: 'DKIM signature', dmarc: 'DMARC record', server: 'Mail server' };
