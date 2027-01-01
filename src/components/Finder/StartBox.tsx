/**
 * The one box: a website, or a name, a town and a sentence. It starts a set-up
 * on the server (services/clientSetup.ts) and hands over to its cards.
 */
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Globe, Loader, MessageSquareText, Search, Users, X } from 'lucide-react';
import { discardSetup, startSetup, type OpenSetup } from '../../services/clientSetup';

/** Two of the same business are told apart by how far they got and when. */
const STEPS = ['Your business', 'Where', 'Who buys', 'First look'];
const left = (o: OpenSetup) => `${STEPS[o.screen - 3] ?? 'Just started'}, ${new Date(o.updatedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`;

/** "example.com", "www.example.com/shop" or a full address, as a full address; '' when it is not one. */
function websiteOf(typed: string): string {
  const t = typed.trim();
  if (!t || /\s/.test(t)) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return /^[^.]+(\.[^.]+)+$/.test(u.hostname) && !/\.$/.test(u.hostname) ? u.href.replace(/\/$/, '') : '';
  } catch { return ''; }
}

const HOW: { icon: typeof Search; title: string; text: string }[] = [
  { icon: Globe, title: 'We read your website', text: 'What you sell, where, and who buys it. You correct anything we got wrong.' },
  { icon: Users, title: 'We find the people', text: 'Real businesses that fit, with the email addresses they publish.' },
  { icon: MessageSquareText, title: 'You say yes, we write', text: 'A personal email to each one. Nothing is sent without your yes.' },
];

export default function StartBox({ another, open, onChange }: { another: boolean; open: OpenSetup[]; onChange: () => void }) {
  const navigate = useNavigate();
  const form = useRef<HTMLFormElement>(null);
  const [site, setSite] = useState('');
  const [described, setDescribed] = useState(() => new URLSearchParams(window.location.search).get('describe') === '1');
  const [own, setOwn] = useState({ name: '', town: '', words: '' });
  const [error, setError] = useState<{ field: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refuse = (field: string, text: string) => {
    setError({ field, text });
    form.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus();
  };
  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const url = websiteOf(site);
    if (!described && !url) return refuse('setup.website', site.trim() ? 'That does not look like a website address. Try something like yourbusiness.com.' : 'Paste your website address first.');
    setBusy(true); setError(null);
    const r = await startSetup(described ? own : { website: url });
    setBusy(false);
    if (r.success) navigate(`/?setup=${encodeURIComponent(r.setup.id)}`);
    else refuse(r.field ?? '', r.error || 'That did not work. Try again.');
  };
  const bad = (f: string) => ({ 'data-field': f, 'aria-invalid': error?.field === f, 'aria-describedby': error?.field === f ? 'fd-start-error' : undefined });
  const go = (
    <button type="submit" className="fd-btn fd-btn-main" disabled={busy}>
      {busy ? <><Loader size={16} className="spin" aria-hidden /> Starting…</> : <>Find customers <ArrowRight size={16} aria-hidden /></>}
    </button>
  );

  return (
    <div className="fd fd-start">
      <div className="fd-start-in">
        {another && <Link to="/" className="fd-back">Back to the dashboard</Link>}
        <h1>{another ? 'Add another business' : 'Find your next customers'}</h1>
        <p className="fd-lead">
          {described
            ? 'Tell us what you sell and where. We find the businesses that need it and write to them for you.'
            : 'Paste your website. We work out who buys from you, find them, and write to them for you.'}
        </p>
        <form ref={form} onSubmit={e => void start(e)} noValidate>
          {!described ? (
            <div className="fd-box" data-bad={error ? '1' : undefined}>
              <Globe size={20} aria-hidden />
              <input {...bad('setup.website')} type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="url" autoFocus
                aria-label="Your website address" placeholder="yourbusiness.com" value={site} onChange={e => { setSite(e.target.value); setError(null); }} />
              {go}
            </div>
          ) : (
            <div className="fd-form">
              <label className="fd-field"><span>Business name</span>
                <input {...bad('setup.name')} type="text" maxLength={120} autoComplete="organization" autoFocus value={own.name} onChange={e => { setOwn({ ...own, name: e.target.value }); setError(null); }} /></label>
              <label className="fd-field"><span>Town or city</span>
                <input {...bad('setup.town')} type="text" maxLength={120} placeholder="Dallas, Texas" value={own.town} onChange={e => { setOwn({ ...own, town: e.target.value }); setError(null); }} /></label>
              <label className="fd-field fd-field-wide"><span>What do you sell, and who buys it?</span>
                <textarea {...bad('setup.words')} rows={4} maxLength={2000} placeholder="We repair commercial roofs. Our best customers are property managers." value={own.words} onChange={e => { setOwn({ ...own, words: e.target.value }); setError(null); }} /></label>
              {go}
            </div>
          )}
          {error && <p id="fd-start-error" role="alert" className="fd-error">{error.text}</p>}
        </form>
        <button type="button" className="fd-text" onClick={() => { setError(null); setDescribed(x => !x); }}>
          {described ? 'I have a website' : 'No website? Describe your business instead'}
        </button>
        {!!open.length && <Unfinished open={open} onChange={onChange} />}
        <ol className="fd-how">
          {HOW.map(h => <li key={h.title}><h.icon size={18} strokeWidth={1.8} aria-hidden /><b>{h.title}</b><span>{h.text}</span></li>)}
        </ol>
      </div>
    </div>
  );
}

function Unfinished({ open, onChange }: { open: OpenSetup[]; onChange: () => void }) {
  const [asking, setAsking] = useState('');
  const [error, setError] = useState('');
  return (
    <section className="fd-open" aria-labelledby="fd-open-h">
      <h2 id="fd-open-h">Not finished yet</h2>
      <ul>
        {open.map(o => (
          <li key={o.id}>
            <Link to={`/?setup=${encodeURIComponent(o.id)}`}><div><b>{o.title || 'A business'}</b><small>{left(o)}</small></div><span>Carry on <ArrowRight size={14} aria-hidden /></span></Link>
            {asking === o.id ? (
              <span className="fd-open-ask">Remove it?
                <button type="button" onClick={async () => { const r = await discardSetup(o.id); setAsking(''); if (r.success) onChange(); else setError(r.error || 'It could not be removed.'); }}>Remove</button>
                <button type="button" onClick={() => setAsking('')}>Keep</button>
              </span>
            ) : <button type="button" className="fd-icon" aria-label={`Remove ${o.title || 'this one'}`} onClick={() => setAsking(o.id)}><X size={16} aria-hidden /></button>}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="fd-error">{error}</p>}
    </section>
  );
}
