/**
 * One editor for the five things a tenant configures.
 *
 * ── Why one component and not five ──
 *
 * A form, an AI agent, a knowledge article, a widget and a voice agent are all
 * the same interaction: a list, a draft, a save, a delete, and a switch between
 * draft and live. Five copies of that would drift within a month — one would
 * grow a confirmation on delete and the others would not, and a customer would
 * learn that this product behaves differently depending on which screen they
 * are on.
 *
 * What differs is the fields, so that is the only thing `SPECS` holds.
 */
import { askConfirm } from '../shared/ConfirmDialog';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Loader, Plus, Trash2, X, AlertTriangle, Upload } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { deleteOf, embedSnippet, listOf, saveOf, widgetAvatar, widgetAvatarUrl } from '../../services/engagement';
import { isInstallOwner } from '../../services/moderation';

const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e6e9f0';
const ACCENT = '#5b46e5';

type Kind = 'form' | 'agent' | 'article' | 'widget' | 'voice_agent';

interface FieldSpec {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'tags' | 'fields' | 'check' | 'agent' | 'person';
  hint?: string;
  options?: { id: string; label: string }[];
  rows?: number;
  /** Shown to the install owner only (moderation.ts isInstallOwner). */
  ownerOnly?: boolean;
}

const TOOL_OPTIONS = [
  { id: 'searchKnowledge', label: 'Look things up in your knowledge base' },
  { id: 'captureContact', label: 'Take their name and email' },
  { id: 'getAvailableMeetingSlots', label: 'Offer your real booking times' },
  { id: 'createTicket', label: 'Open a ticket for them' },
  { id: 'handoffToHuman', label: 'Hand over to a person' },
];

/* What a widget offers a visitor. Chat alone opens straight into the chat, as
   widgets always have; anything more puts a short menu in front of it. */
const FEATURE_OPTIONS = [
  { id: 'chat', label: 'Chat' },
  { id: 'voice', label: 'Start an online call (voice, in the browser)' },
  { id: 'screen', label: 'Share your screen' },
  { id: 'ticket', label: 'Raise and check a ticket' },
  { id: 'meeting', label: 'Book a call (needs a booking page below)' },
];

const SPECS: Record<Kind, { title: string; blurb: string; nameKey: string; fields: FieldSpec[]; note?: string }> = {
  form: {
    title: 'Forms', nameKey: 'name',
    blurb: 'A form you can put on any website. Every submission is stored whole and becomes a contact.',
    fields: [
      { key: 'name', label: 'Name it', type: 'text', hint: 'Only you see this' },
      { key: 'headline', label: 'Heading a visitor sees', type: 'text' },
      { key: 'blurb', label: 'A line under it', type: 'text' },
      { key: 'fields', label: 'The questions', type: 'fields' },
      { key: 'successMessage', label: 'What it says after sending', type: 'text' },
      { key: 'consentText', label: 'Consent wording', type: 'text', hint: 'Left blank, no tick box is shown and none is required' },
      { key: 'notifyEmails', label: 'Tell these addresses', type: 'text', hint: 'Comma separated' },
    ],
  },
  agent: {
    title: 'AI agents', nameKey: 'name',
    blurb: 'What your assistant knows, how it sounds, and what it is allowed to do.',
    note: 'An agent can only say what you describe here and what is in your published knowledge. It is told not to invent prices, policies or availability, and to hand over instead.',
    fields: [
      { key: 'name', label: 'What it is called', type: 'text' },
      { key: 'businessInfo', label: 'Describe the business', type: 'textarea', rows: 5, hint: 'The single biggest lever on whether it sounds like you. What you do, for whom, where, and anything it must never promise.' },
      { key: 'greeting', label: 'First thing it says', type: 'text' },
      { key: 'personality', label: 'How it sounds', type: 'select', options: [
        { id: 'professional', label: 'Professional' }, { id: 'friendly', label: 'Friendly' },
        { id: 'direct', label: 'Direct' }, { id: 'warm', label: 'Warm' },
      ] },
      { key: 'instructions', label: 'Anything else it should do', type: 'textarea', rows: 3 },
      { key: 'tools', label: 'What it may do', type: 'tags', hint: 'Anything not ticked, it cannot do — however it is asked' },
      { key: 'fallback', label: 'What it says when it does not know', type: 'text' },
      { key: 'hoursFrom', label: 'Open from', type: 'text' },
      { key: 'hoursTo', label: 'Open until', type: 'text' },
      { key: 'timezone', label: 'Timezone', type: 'text' },
    ],
  },
  article: {
    title: 'Knowledge', nameKey: 'title',
    blurb: 'What your assistant is allowed to answer from. Only published articles are ever used.',
    note: 'Retrieval here is by matching words, not by embeddings — so keep each article about one thing, and put the words a customer would use in the title.',
    fields: [
      { key: 'title', label: 'Title', type: 'text', hint: 'Use the words a customer would; the title is weighted three times the body' },
      { key: 'body', label: 'The answer', type: 'textarea', rows: 10 },
      { key: 'kind', label: 'Kind', type: 'select', options: [
        { id: 'article', label: 'Article' }, { id: 'faq', label: 'FAQ' },
        { id: 'policy', label: 'Policy' }, { id: 'product', label: 'Product' },
      ] },
      { key: 'tags', label: 'Tags', type: 'text' },
    ],
  },
  widget: {
    title: 'Widgets', nameKey: 'name',
    blurb: 'The chat box a visitor sees on your website. One line of HTML to install.',
    fields: [
      { key: 'name', label: 'Name it', type: 'text' },
      { key: 'title', label: 'Title in the window', type: 'text' },
      { key: 'subtitle', label: 'Subtitle', type: 'text' },
      { key: 'agentName', label: 'Your photo and name', type: 'person', hint: 'Shown at the top of the widget — “Azeem from Acme” — and beside replies from a person. The photo is cut square and shrunk to 256 pixels in your browser before it is uploaded.' },
      { key: 'welcome', label: 'Welcome message', type: 'text' },
      { key: 'launcher', label: 'Text on the button', type: 'text' },
      { key: 'accent', label: 'Colour', type: 'text' },
      { key: 'position', label: 'Corner', type: 'select', options: [
        { id: 'right', label: 'Bottom right' }, { id: 'left', label: 'Bottom left' },
      ] },
      { key: 'allowedHosts', label: 'Only on these websites', type: 'text', hint: 'Comma separated, e.g. acme.com. Left blank it works anywhere, which is fine while testing and worth tightening once you are live.' },
      { key: 'consentText', label: 'Consent wording', type: 'text' },
      { key: 'agentId', label: 'AI agent that answers the chat', type: 'agent', hint: 'With none, the chat takes their message and tells them a person will reply.' },
      { key: 'features', label: 'What it offers', type: 'tags', options: FEATURE_OPTIONS, hint: 'Calls and screen shares arrive in Live help, and a call also rings wherever you are in the app while you are signed in. A call is voice between two browsers — no phone number. Screen sharing works on computers — phones cannot share a screen from a web page.' },
      { key: 'bookingSlug', label: 'Booking page for "Book a call"', type: 'text', hint: 'The end of your booking link: for /book/intro-call, type intro-call.' },
      { key: 'inApp', label: 'Use as the help button inside Protected Central', type: 'check', ownerOnly: true, hint: 'The round button in the corner of the app, for your own customers.' },
    ],
  },
  voice_agent: {
    title: 'Voice', nameKey: 'name',
    blurb: 'An AI that answers your phone number and can ring people for you, speaking as one of your AI agents.',
    note: 'Calls go through your own Twilio account, connected in Settings → Email & SMS. Choose the number, place a test call and read the call log under Phone calls below. Only a live voice agent answers its number.',
    fields: [
      { key: 'name', label: 'Name it', type: 'text' },
      { key: 'agentId', label: 'AI agent it speaks as', type: 'agent', hint: 'Its business description, personality, hours and published knowledge are everything the phone agent knows. Calls go out only during its hours.' },
      { key: 'greeting', label: 'What it says when it answers', type: 'text' },
      { key: 'phoneNumber', label: 'Number', type: 'text', hint: 'Set by “Use this number” under Phone calls below. Typed here, use international format, e.g. +15551234567.' },
      { key: 'transferTo', label: 'Put callers through to', type: 'text', hint: 'A person’s number in international format. Left blank, the agent takes a message instead.' },
      { key: 'consentText', label: 'Notice said at the start of every call', type: 'text', hint: 'Calls are transcribed. Many places require callers to be told, e.g. “This call is answered by an AI assistant and transcribed.”' },
    ],
  },
};

const snake = (k: string) => k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);

export default function EngageBuilder({ kind, onChange, startNew = false }: { kind: Kind; onChange: () => void; startNew?: boolean }) {
  const { addNotification } = useApp();
  const spec = SPECS[kind];
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await listOf(kind);
    setItems(r.success ? (r.items ?? []) as Record<string, unknown>[] : []);
    setLoading(false);
  }, [kind]);

  /* startNew: opened from Overview's "Make my chat window" — the form, not an empty list. */
  useEffect(() => { void load(); setDraft(startNew ? {} : null); }, [load, startNew]);

  /* A widget names the agent that answers it. Without this choice on the
     screen a widget made here had no agent at all, and its chat could only
     ever say that a colleague would reply. */
  const [agents, setAgents] = useState<Record<string, unknown>[]>([]);
  useEffect(() => {
    if (kind !== 'widget' && kind !== 'voice_agent') return;
    void listOf('agent').then(r => setAgents(r.success ? (r.items ?? []) as Record<string, unknown>[] : []));
  }, [kind]);

  const val = (k: string): string => {
    const d = draft ?? {};
    return String(d[k] ?? d[snake(k)] ?? '');
  };
  const set = (k: string, v: unknown) => setDraft(x => ({ ...(x ?? {}), [k]: v }));

  const save = async (status?: string) => {
    if (!draft) return;
    setBusy('save');
    const r = await saveOf(kind, { ...draft, status: status ?? val('status') ?? 'draft' });
    setBusy('');
    if (!r.success) { addNotification(r.error ?? 'Could not save that.', 'error'); return; }
    setDraft(null);
    await load();
    onChange();
  };

  const remove = async (item: Record<string, unknown>) => {
    const label = String(item[spec.nameKey] ?? 'this');
    if (!await askConfirm({ title: `Delete “${label}”?`, message: 'Anything it has already captured is kept.', confirmLabel: 'Delete', danger: true })) return;
    setBusy(String(item.id));
    const r = await deleteOf(kind, String(item.id));
    setBusy('');
    if (!r.success) { addNotification(r.error ?? 'Could not delete that.', 'error'); return; }
    await load();
    onChange();
  };

  const card: React.CSSProperties = { background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: 20 };
  const inp: React.CSSProperties = {
    width: '100%', padding: '9px 11px', border: `1px solid ${LINE}`, borderRadius: 9,
    fontSize: 13.5, outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit', background: '#fff',
  };
  const lbl: React.CSSProperties = { display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 5 };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
          <h3 style={{ fontSize: 16, fontWeight: 800, color: INK, margin: 0, flex: 1 }}>{spec.title}</h3>
          {!draft && (
            <button onClick={() => setDraft({})} style={smallBtn}><Plus size={12} /> New</button>
          )}
        </div>
        <p style={{ fontSize: 13, color: MUTED, margin: '0 0 12px', lineHeight: 1.6, maxWidth: '72ch' }}>{spec.blurb}</p>

        {spec.note && (
          <div style={{
            display: 'flex', gap: 9, alignItems: 'flex-start', padding: '11px 12px', borderRadius: 11,
            background: '#f8fafc', border: `1px solid ${LINE}`, marginBottom: 14,
          }}>
            <AlertTriangle size={15} color="#64748b" style={{ flexShrink: 0, marginTop: 1 }} />
            <p style={{ margin: 0, fontSize: 12, color: '#475569', lineHeight: 1.6 }}>{spec.note}</p>
          </div>
        )}

        {draft && (
          <div style={{ border: `1.5px solid ${ACCENT}`, borderRadius: 14, padding: 16, marginBottom: 14, display: 'grid', gap: 12 }}>
            {/* The help button inside Protected Central is the install
                owner's alone; a customer offered the switch took the owner's
                help desk for their own (2026-12-05). The server ignores it
                from anybody else too (routes/engagement.ts). */}
            {spec.fields.filter(f => !f.ownerOnly || isInstallOwner()).map(f => {
              /* A group of buttons is not one control, so it is not wrapped in a
                 <label>: a label forwards a click on its text to its first
                 button, so pressing "The questions" added a question and
                 pressing "What it offers" switched Chat on or off. */
              const Wrap = f.type === 'fields' || f.type === 'tags' || f.type === 'person' ? 'div' : 'label';
              return (
              <Wrap key={f.key} style={{ display: 'block' }}>
                <span style={lbl}>{f.label}</span>
                {f.type === 'textarea' ? (
                  <textarea style={{ ...inp, resize: 'vertical', lineHeight: 1.6 }} rows={f.rows ?? 4}
                    value={val(f.key)} onChange={e => set(f.key, e.target.value)} />
                ) : f.type === 'select' ? (
                  <select style={inp} value={val(f.key)} onChange={e => set(f.key, e.target.value)}>
                    {(f.options ?? []).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                ) : f.type === 'agent' ? (
                  <select style={inp} value={val(f.key)} onChange={e => set(f.key, e.target.value)}>
                    <option value="">{kind === 'voice_agent' ? 'None — it can only take a message' : 'None — a person replies'}</option>
                    {agents.map(a => <option key={String(a.id)} value={String(a.id)}>
                      {String(a.name ?? 'Agent')}{a.status === 'live' || kind === 'voice_agent' ? '' : ' (draft — will not answer)'}
                    </option>)}
                  </select>
                ) : f.type === 'check' ? (
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: INK }}>
                    <input type="checkbox" checked={val(f.key) === '1' || val(f.key) === 'true'}
                      onChange={e => set(f.key, e.target.checked ? 1 : 0)} />
                    {val(f.key) === '1' || val(f.key) === 'true' ? 'Yes' : 'No'}
                  </span>
                ) : f.type === 'tags' ? (
                  <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(f.options ?? TOOL_OPTIONS).map(t => {
                      let on = false;
                      try { on = (JSON.parse(val(f.key) || '[]') as string[]).includes(t.id); } catch { on = false; }
                      return (
                        <button key={t.id} type="button" onClick={() => {
                          let list: string[];
                          try { list = JSON.parse(val(f.key) || '[]') as string[]; } catch { list = []; }
                          set(f.key, JSON.stringify(on ? list.filter(x => x !== t.id) : [...list, t.id]));
                        }} style={{
                          padding: '7px 12px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit',
                          border: `1.5px solid ${on ? ACCENT : LINE}`,
                          background: on ? 'rgba(91,70,229,0.06)' : '#fff',
                          color: on ? ACCENT : '#475569', fontSize: 12, fontWeight: 600,
                        }}>{t.label}</button>
                      );
                    })}
                  </span>
                ) : f.type === 'fields' ? (
                  <FieldEditor value={val(f.key)} onChange={v => set(f.key, v)} />
                ) : f.type === 'person' ? (
                  <PersonField name={val(f.key)} onName={v => set(f.key, v)} widgetId={val('id')}
                    avatarKey={val('agentAvatarKey')} onAvatar={k => { set('agentAvatarKey', k); void load(); }} inp={inp} />
                ) : (
                  <input style={inp} value={val(f.key)} data-field={f.key} onChange={e => set(f.key, e.target.value)} />
                )}
                {f.hint && <span style={{ display: 'block', fontSize: 11, color: MUTED, marginTop: 4, lineHeight: 1.5 }}>{f.hint}</span>}
              </Wrap>
              );
            })}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button onClick={() => void save('live')} disabled={busy === 'save'} style={{ ...smallBtn, background: ACCENT, color: '#fff', border: 'none', padding: '9px 16px', fontSize: 13 }}>
                {busy === 'save' ? <Loader size={12} className="spin" /> : <Check size={12} />} Save and make it live
              </button>
              <button onClick={() => void save('draft')} disabled={busy === 'save'} style={{ ...smallBtn, padding: '9px 14px', fontSize: 13 }}>
                Save as draft
              </button>
              <button onClick={() => setDraft(null)} style={{ ...smallBtn, padding: '9px 14px', fontSize: 13 }}>
                <X size={12} /> Cancel
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <p style={{ fontSize: 13, color: MUTED, margin: 0 }}>Loading…</p>
        ) : items.length === 0 && !draft ? (
          <p style={{ fontSize: 13, color: MUTED, margin: 0, lineHeight: 1.6 }}>
            None yet. Press <strong style={{ color: INK }}>New</strong> to make the first one.
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {items.map(it => (
              <div key={String(it.id)} style={{
                display: 'flex', gap: 11, alignItems: 'center', flexWrap: 'wrap',
                border: `1px solid ${LINE}`, borderRadius: 12, padding: '11px 13px',
                opacity: it.status === 'live' ? 1 : 0.72,
              }}>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: INK }}>{String(it[spec.nameKey] ?? '—')}</span>
                <span style={{
                  fontSize: 10, fontWeight: 800, letterSpacing: '0.05em',
                  color: it.status === 'live' ? '#0f7b3d' : MUTED,
                }}>{String(it.status ?? 'draft').toUpperCase()}</span>

                {/* The whole address, as a link: "/f/slug" on its own could not be
                    opened, checked or pasted anywhere useful. */}
                {kind === 'form' && !!it.slug && (
                  <a href={`${window.location.origin}/f/${String(it.slug)}`} target="_blank" rel="noopener noreferrer"
                    style={{ fontSize: 11.5, color: MUTED, wordBreak: 'break-all' }}>
                    {window.location.host}/f/{String(it.slug)}
                  </a>
                )}
                {kind === 'widget' && !!it.public_key && (
                  <button onClick={() => {
                    void navigator.clipboard.writeText(embedSnippet(String(it.public_key)))
                      .then(() => addNotification('Snippet copied. Paste it before </body> on your site.', 'success'))
                      .catch(() => addNotification('Could not copy — select it from the box instead.', 'error'));
                  }} style={smallBtn}><Copy size={11} /> Copy embed code</button>
                )}

                <span style={{ flex: 1 }} />
                <button onClick={() => setDraft(it)} style={smallBtn}>Edit</button>
                <button onClick={() => void remove(it)} disabled={busy === String(it.id)}
                  style={{ ...smallBtn, color: '#b42318' }} aria-label={`Delete ${String(it[spec.nameKey] ?? '')}`}>
                  {busy === String(it.id) ? <Loader size={11} className="spin" /> : <Trash2 size={11} />}
                </button>
                {/* The box the copy failure points at. It did not exist, so a
                    browser that refused the clipboard (plain http, an
                    embedded view, a denied permission) left no way to get the
                    one line the whole widget depends on. */}
                {kind === 'widget' && !!it.public_key && (
                  <input readOnly value={embedSnippet(String(it.public_key))} aria-label="Embed code"
                    onFocus={e => e.currentTarget.select()}
                    style={{
                      flexBasis: '100%', minWidth: 0, padding: '7px 9px', border: `1px solid ${LINE}`, borderRadius: 8,
                      fontSize: 11.5, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: MUTED, background: '#f8fafc',
                    }} />
                )}
                {/* Where the line goes on the three site builders customers
                    ask about most (audit E6-14). */}
                {kind === 'widget' && !!it.public_key && (
                  <details style={{ flexBasis: '100%', fontSize: 12, color: MUTED, lineHeight: 1.55 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>How to add this to WordPress, Wix or Squarespace</summary>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      <li><b>WordPress:</b> Appearance → Theme File Editor → footer.php, paste it just before &lt;/body&gt;. Or use a plugin such as “WPCode” → Footer.</li>
                      <li><b>Wix:</b> Settings → Custom code → Add custom code, paste it, choose “All pages” and “Body – end”.</li>
                      <li><b>Squarespace:</b> Settings → Advanced → Code injection → Footer, paste it and save.</li>
                    </ul>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * "Your photo and name" on a widget.
 *
 * The photo is made small here, in the browser — cut square from the middle
 * and drawn at no more than 256 pixels as a JPEG — so what is uploaded is a
 * few tens of kilobytes whatever the phone took. The server still checks the
 * bytes (lib/widgetAvatar.ts): a resized picture is what this screen sends,
 * not what the server takes on trust. It needs the widget to exist, so a new
 * widget is saved first.
 */
function PersonField({ name, onName, widgetId, avatarKey, onAvatar, inp }: {
  name: string; onName: (v: string) => void; widgetId: string; avatarKey: string;
  onAvatar: (key: string) => void; inp: React.CSSProperties;
}) {
  const { addNotification } = useApp();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async (f: File) => {
    setError('');
    if (!/^image\//.test(f.type)) { setError('Choose a picture — a PNG, JPEG or similar.'); return; }
    setBusy(true);
    try {
      const url = await squareJpeg(f, 256);
      const r = await widgetAvatar(widgetId, url);
      if (!r.success) { setError(String(r.error ?? 'The photo could not be saved.')); return; }
      onAvatar(String(r.key ?? ''));
      addNotification('Photo saved — the widget shows it from now on.', 'success');
    } catch {
      setError('That picture could not be read. Try a PNG or JPEG.');
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  const remove = async () => {
    setBusy(true);
    const r = await widgetAvatar(widgetId, '');
    setBusy(false);
    if (!r.success) { setError(String(r.error ?? 'The photo could not be removed.')); return; }
    onAvatar('');
  };

  const src = widgetAvatarUrl(avatarKey);
  return (
    <span style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
      <span aria-hidden style={{
        width: 52, height: 52, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', background: 'rgba(91,70,229,0.1)',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: ACCENT, fontWeight: 800, fontSize: 20,
      }}>
        {src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (name.trim().charAt(0).toUpperCase() || '?')}
      </span>
      <span style={{ display: 'grid', gap: 7, flex: '1 1 220px', minWidth: 0 }}>
        <input style={inp} value={name} maxLength={60} placeholder="Your first name, e.g. Azeem" aria-label="Your name in the widget"
          data-field="agentName" onChange={e => onName(e.target.value)} />
        <span style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-field="agentAvatar"
            aria-label="Upload your photo" style={{ display: 'none' }}
            onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          <button type="button" style={smallBtn} disabled={!widgetId || busy} onClick={() => file.current?.click()}>
            {busy ? <Loader size={11} className="spin" /> : <Upload size={11} />} {src ? 'Change photo' : 'Upload photo'}
          </button>
          {src && <button type="button" style={{ ...smallBtn, color: '#b42318' }} disabled={busy} onClick={() => void remove()}>Remove photo</button>}
          {!widgetId && <span style={{ fontSize: 11.5, color: MUTED }}>Save the widget once, then add a photo.</span>}
        </span>
        {error && <span style={{ fontSize: 11.5, color: '#b42318' }}>{error}</span>}
      </span>
    </span>
  );
}

/** A picture cut square from its middle and drawn at most `side` pixels, as a JPEG data URL. */
async function squareJpeg(f: File, side: number): Promise<string> {
  const bmp = await createImageBitmap(f);
  const crop = Math.min(bmp.width, bmp.height);
  const out = Math.min(side, crop);
  const c = document.createElement('canvas');
  c.width = out; c.height = out;
  const g = c.getContext('2d');
  if (!g) throw new Error('no canvas');
  /* White under a transparent PNG: a JPEG has no transparency, and black
     behind somebody's cut-out photo would not be what they uploaded. */
  g.fillStyle = '#fff';
  g.fillRect(0, 0, out, out);
  g.drawImage(bmp, (bmp.width - crop) / 2, (bmp.height - crop) / 2, crop, crop, 0, 0, out, out);
  bmp.close();
  return c.toDataURL('image/jpeg', 0.86);
}

/**
 * The questions on a form.
 *
 * Stored as JSON because nothing queries inside a field definition, and a
 * column per question would be a schema change every time somebody added one.
 */
function FieldEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  let fields: { key: string; label: string; type: string; required?: boolean }[] = [];
  try { fields = JSON.parse(value || '[]') as typeof fields; } catch { fields = []; }

  const write = (next: typeof fields) => onChange(JSON.stringify(next));
  /* A question's key is what its answer is stored under, and what the
     Submissions list shows beside it. It used to be taken from the label at
     the first keystroke and then frozen, so "Best time to call you" was
     stored as "b". A question added in this edit follows its label until
     the form is closed; a saved one keeps its key, so the answers already
     stored under it still line up. */
  const fresh = useRef(new Set<number>());
  const keyFor = (label: string, i: number) => {
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || `question_${i + 1}`;
    let k = base;
    for (let n = 2; fields.some((g, x) => x !== i && g.key === k); n++) k = `${base}_${n}`;
    return k;
  };
  const inp: React.CSSProperties = {
    padding: '7px 9px', border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 12.5,
    fontFamily: 'inherit', outline: 'none', minWidth: 0,
  };

  return (
    <span style={{ display: 'block' }}>
      <span style={{ display: 'grid', gap: 7 }}>
        {fields.map((f, i) => (
          <span key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <input style={{ ...inp, flex: '1 1 140px' }} value={f.label} placeholder="Question"
              onChange={e => { const n = [...fields]; n[i] = { ...f, label: e.target.value, key: fresh.current.has(i) || !f.key ? keyFor(e.target.value, i) : f.key }; write(n); }} />
            <select style={{ ...inp, flex: '0 0 110px' }} value={f.type}
              onChange={e => { const n = [...fields]; n[i] = { ...f, type: e.target.value }; write(n); }}>
              {['text', 'email', 'phone', 'number', 'textarea', 'select', 'checkbox', 'date'].map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: MUTED }}>
              <input type="checkbox" checked={!!f.required}
                onChange={e => { const n = [...fields]; n[i] = { ...f, required: e.target.checked }; write(n); }} /> required
            </label>
            <button type="button" onClick={() => { fresh.current = new Set([...fresh.current].filter(x => x !== i).map(x => (x > i ? x - 1 : x))); write(fields.filter((_, x) => x !== i)); }}
              style={{ ...smallBtn, color: '#b42318', padding: '5px 8px' }} aria-label={`Remove ${f.label}`}>
              <Trash2 size={11} />
            </button>
          </span>
        ))}
      </span>
      <button type="button" onClick={() => { fresh.current.add(fields.length); write([...fields, { key: '', label: '', type: 'text' }]); }}
        style={{ ...smallBtn, marginTop: 8 }}>
        <Plus size={11} /> Add a question
      </button>
      {/* Email is not merely a field type here: it is how a submission is matched
          to a contact, so a form without one captures an enquiry nobody can
          reply to. */}
      {fields.length > 0 && !fields.some(f => f.type === 'email') && (
        <span style={{ display: 'block', fontSize: 11.5, color: '#b45309', marginTop: 7, lineHeight: 1.5 }}>
          No email field. Submissions will be stored, but there will be nobody to reply to and no contact made.
        </span>
      )}
    </span>
  );
}

const smallBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px',
  border: `1px solid ${LINE}`, borderRadius: 8, background: '#fff',
  color: INK, fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
};
