/**
 * A new campaign (docs/CLIENT-FINDER-PLAN.md §7 step 3): a name and a place, and
 * the rest is filled in on the campaign's own page, where it can be read and
 * corrected. Or a list the customer already has, as a CSV file, which is
 * checked but never added to by a search.
 */
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, FileUp, Loader, Search } from 'lucide-react';
import { createCampaign, importCampaign, type Imported, type ImportRow } from '../../services/clientCampaign';
import { autoMapHeaders, parseCsv } from '../../services/csvImport';
import { NoBusiness, Refusal, type Wrong } from './parts';
import { useBusiness } from './useBusiness';
import { many } from './words';
import './finder.css';

export default function NewCampaign() {
  const { project, state } = useBusiness();
  const [own, setOwn] = useState(false);
  if (state === 'loading') return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Loading…</div>;
  if (!project) return <NoBusiness />;
  return (
    <div className="fd fd-page fd-narrow" data-testid="fd-new-campaign">
      <Link to="/campaigns" className="fd-text fd-setup-back"><ArrowLeft size={16} aria-hidden /> Campaigns</Link>
      <header className="fd-head"><div><h1>{own ? 'Use a list you have' : 'Who do you want as a customer?'}</h1><p>For {project.name}.</p></div></header>
      <div className="fd-segs" role="group" aria-label="Where the people come from">
        <button type="button" className="fd-seg" aria-pressed={!own} onClick={() => setOwn(false)}><Search size={15} aria-hidden /> Find new businesses</button>
        <button type="button" className="fd-seg" aria-pressed={own} onClick={() => setOwn(true)}><FileUp size={15} aria-hidden /> Use my own list</button>
      </div>
      {own ? <Own projectId={project.id} /> : <Find projectId={project.id} />}
    </div>
  );
}

function Find({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const [name, setName] = useState(''); const [place, setPlace] = useState('');
  const [error, setError] = useState<Wrong | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setError(null);
    const r = await createCampaign(projectId, name.trim(), place.trim());
    if (r.success) { navigate(`/campaigns/${encodeURIComponent(r.campaign.id)}`); return; }
    setBusy(false); setError({ field: r.field ?? '', text: r.error || 'That did not work. Try again.' });
  };
  return (
    <form className="fd-stack" onSubmit={e => { e.preventDefault(); void go(); }}>
      <label className="fd-field"><span>Who is it for?</span>
        <input type="text" data-field="campaign.name" autoFocus maxLength={80} value={name} onChange={e => { setName(e.target.value); setError(null); }} placeholder="Hotels in Dallas" aria-invalid={error?.field === 'campaign.name'} /></label>
      <Refusal error={error} field="campaign.name" />
      <label className="fd-field"><span>Where? <small>Leave it empty if the name says so.</small></span>
        <input type="text" data-field="campaign.place" maxLength={120} value={place} onChange={e => setPlace(e.target.value)} placeholder="A town, a state or a country" /></label>
      <Refusal error={error} field="" />
      <p className="fd-help">We fill in the rest from what your business sells, and show it to you. You can change all of it.</p>
      <div><button type="submit" className="fd-btn fd-btn-main fd-btn-big" disabled={busy}>{busy ? <Loader size={16} className="spin" aria-hidden /> : null} Find them <ArrowRight size={16} aria-hidden /></button></div>
    </form>
  );
}

type Col = 'email' | 'company' | 'person' | 'role' | 'website' | 'phone';
const MOST = 5_000;
/** Excel in much of the world writes semicolons, and calls the file CSV all the same. */
const sepOf = (text: string) => { const l = text.slice(0, 4_000).split(/\r?\n/)[0] ?? ''; return [',', ';', '\t'].map(s => [s, l.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0]; };

function Own({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: string[][] } | null>(null);
  const [cols, setCols] = useState<Record<Col, number>>({ email: -1, company: -1, person: -1, role: -1, website: -1, phone: -1 });
  const [last, setLast] = useState(-1);
  const [error, setError] = useState<Wrong | null>(null);
  const [busy, setBusy] = useState(''); const [done, setDone] = useState<Imported | null>(null);

  const read = async (f: File | undefined) => {
    setError(null); setDone(null);
    if (!f) return;
    const no = (text: string) => { setFile(null); setError({ field: 'campaign.file', text }); };
    if (/\.(xlsx?|numbers|ods)$/i.test(f.name)) return no('That is a spreadsheet file. Open it, choose “Save as” or “Download”, pick CSV, and bring that one.');
    if (f.size > 8_000_000) return no('That file is too big. Split it into files of 5,000 people or fewer.');
    const text = await f.text();
    const { headers, rows } = parseCsv(text, sepOf(text));
    if (!rows.length) return no('There are no people in that file. The first line should name the columns, and each line under it is one person.');
    const map = autoMapHeaders(headers);
    const at = (id: string) => map.indexOf(id as never);
    /* No column is called "email": the one that holds addresses is. */
    const mail = at('email') >= 0 ? at('email') : headers.findIndex((_, i) => rows.slice(0, 20).filter(r => /@.+\./.test(r[i] ?? '')).length > Math.min(20, rows.length) / 2);
    setCols({ email: mail, company: at('company'), person: at('name') >= 0 ? at('name') : at('firstName'), role: at('jobTitle'), website: at('website'), phone: at('phone') });
    setLast(at('name') >= 0 ? -1 : at('lastName'));
    setFile({ name: f.name, headers, rows });
    setName(n => n || f.name.replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' ').slice(0, 80));
  };
  const people: ImportRow[] = file ? file.rows.slice(0, MOST).map(r => {
    const of = (c: Col) => (cols[c] >= 0 ? (r[cols[c]] ?? '').trim() : '');
    return { email: of('email'), company: of('company'), person: [of('person'), last >= 0 ? (r[last] ?? '').trim() : ''].filter(Boolean).join(' '), role: of('role'), website: of('website'), phone: of('phone') };
  }) : [];
  const ready = people.filter(p => /@.+\./.test(p.email));

  const go = async () => {
    if (name.trim().length < 3) { setError({ field: 'campaign.name', text: 'Give the list a name.' }); return; }
    if (cols.email < 0 || !ready.length) { setError({ field: 'campaign.email', text: 'Choose the column that holds the email addresses.' }); return; }
    setBusy(`Adding ${many(people.length, 'person', 'people')}…`); setError(null);
    const r = await importCampaign(projectId, name.trim(), people, n => setBusy(`Added ${n.toLocaleString()} of ${people.length.toLocaleString()}…`));
    setBusy('');
    /* Everybody counted for, or said: nothing is dropped quietly. */
    if (r.ok && r.added === people.length) { navigate(`/campaigns/${encodeURIComponent(r.id)}`); return; }
    if (!r.id) { setError({ field: r.field ?? '', text: r.error }); return; }
    setDone(r);
  };

  if (done) {
    return (
      <div className="fd-card fd-stack" role="status">
        <h2>{many(done.added, 'person was', 'people were')} added</h2>
        {!!done.same && <p>{many(done.same, 'was', 'were')} there twice, or in another campaign already.</p>}
        {!!done.bad && <p>{many(done.bad, 'line has', 'lines have')} no email address that can be written to.</p>}
        {!!done.over && <p>{many(done.over, 'person is', 'people are')} over the limit of 5,000 in one list. Put them in a second one.</p>}
        {!done.ok && <p className="fd-error">It stopped before the end: {done.error} Bring the same file again in a new campaign, and only the missing ones are added.</p>}
        <div><Link to={`/campaigns/${encodeURIComponent(done.id)}`} className="fd-btn fd-btn-main">Open the campaign <ArrowRight size={16} aria-hidden /></Link></div>
      </div>
    );
  }
  const pick = (c: Col, label: string) => (
    <label className="fd-field"><span>{label}</span>
      <select data-field={`campaign.${c}`} value={cols[c]} aria-invalid={error?.field === `campaign.${c}`} onChange={e => { setCols(x => ({ ...x, [c]: Number(e.target.value) })); if (c === 'person') setLast(-1); setError(null); }}>
        <option value={-1}>Not in the file</option>{file?.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
      </select></label>
  );
  return (
    <form className="fd-stack" onSubmit={e => { e.preventDefault(); void go(); }}>
      <p className="fd-help">A CSV file, with one person on each line and at least their email address. Only bring people you are allowed to write to.</p>
      <div>
        <input ref={input} type="file" accept=".csv,text/csv,.txt,.tsv" hidden data-testid="fd-csv" onChange={e => { void read(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" className="fd-btn" data-field="campaign.file" onClick={() => input.current?.click()}><FileUp size={16} aria-hidden /> {file ? 'Choose another file' : 'Choose a file'}</button>
        <Refusal error={error} field="campaign.file" />
      </div>
      {file && (
        <>
          <p role="status"><b>{file.name}</b>: {many(file.rows.length, 'line', 'lines')}, {ready.length.toLocaleString()} with an email address{file.rows.length > MOST ? '. Only the first 5,000 are used' : ''}.</p>
          <label className="fd-field"><span>Name of the campaign</span><input type="text" data-field="campaign.name" maxLength={80} value={name} onChange={e => { setName(e.target.value); setError(null); }} aria-invalid={error?.field === 'campaign.name'} /></label>
          <Refusal error={error} field="campaign.name" />
          <div className="fd-form">{pick('email', 'Email address')}{pick('company', 'Company')}{pick('person', last >= 0 ? 'First name (the last name is added)' : 'Person’s name')}</div>
          <Refusal error={error} field="campaign.email" />
          {!!ready.length && <ul className="fd-peek">{ready.slice(0, 3).map(p => <li key={p.email}><b>{p.company || p.person || p.email}</b><small>{[p.company && p.person, p.email].filter(Boolean).join(', ')}</small></li>)}</ul>}
          <Refusal error={error} field="" />
          <div><button type="submit" className="fd-btn fd-btn-main fd-btn-big" disabled={!!busy}>{busy ? <><Loader size={16} className="spin" aria-hidden /> {busy}</> : <>Add {many(Math.min(file.rows.length, MOST), 'person', 'people')} <ArrowRight size={16} aria-hidden /></>}</button></div>
        </>
      )}
    </form>
  );
}
