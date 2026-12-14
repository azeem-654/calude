/**
 * Construction settings (Estimating → Settings): the letterhead a quote is
 * printed on, the engineer who signs designs, the reviewer of held quotes,
 * tax rates, quote defaults and the approval limits
 * (worker/src/lib/construction.ts is the schema; /api/design-jobs.php saves).
 *
 * Every number is the owner's. A box left blank stays blank — a tax rate
 * left blank stops quotes rather than assuming one, and a limit left blank
 * means a person approves every quote.
 */
import { useEffect, useState } from 'react';
import { Loader, Plus, Save, Trash2 } from 'lucide-react';
import { DEFAULT_STAGES, EMPTY_SETTINGS, milestoneTotal, type ConstructionSettings } from '../../../worker/src/lib/construction';
import { PRESETS } from '../../../worker/src/lib/estimating';
import { BAD, MUTED, OK, box, btn, call, grid, input, label, primary } from './ui';
import { useApp } from '../../context/AppContext';
import PayFastCard from './PayFastCard';
import { SNAPSHOT_PIPELINE } from '../../../worker/src/lib/quoteFollowup';

type Num = number | null | string;
/* Numbers are held as typed, so a half-typed "1." is not snapped to 1. */
type Form = Omit<ConstructionSettings, 'tax' | 'quote' | 'limits' | 'payment' | 'site' | 'followUp'> & {
  followUp: Omit<ConstructionSettings['followUp'], 'days'> & { days: string };
  payment: Omit<ConstructionSettings['payment'], 'dueDays'> & { dueDays: Num };
  site: Omit<ConstructionSettings['site'], 'stages'> & { stages: string };
  tax: { supplyPct: Num; servicePct: Num; serviceProvince: string };
  quote: Omit<ConstructionSettings['quote'], 'defaultMarginPct' | 'validityDays' | 'milestones'> & { defaultMarginPct: Num; validityDays: Num; milestones: { label: string; pct: Num }[] };
  limits: Omit<ConstructionSettings['limits'], 'minMarginPct' | 'maxDiscountPct' | 'autoSendCapPkr' | 'blockedCities'> & { minMarginPct: Num; maxDiscountPct: Num; autoSendCapPkr: Num; blockedCities: string };
};
const toForm = (s: ConstructionSettings): Form => ({ ...s, limits: { ...s.limits, blockedCities: s.limits.blockedCities.join(', ') }, site: { ...s.site, stages: s.site.stages.join('\n') }, followUp: { ...s.followUp, days: s.followUp.days.join(', ') } });
const numText = (v: Num) => (v === null || v === undefined ? '' : String(v));

export default function ConstructionSettingsPanel({ readOnly }: { readOnly: boolean }) {
  const [f, setF] = useState<Form | null>(null);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const { pipelines } = useApp();

  useEffect(() => {
    void call<{ settings: ConstructionSettings }>('design-jobs', 'settings_get').then(r => {
      if (r.success) setF(toForm(r.settings)); else { setF(toForm(EMPTY_SETTINGS)); setError({ field: '', message: r.error || 'Could not load the settings.' }); }
    });
  }, []);
  if (!f) return <div style={{ ...box, color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Loading…</div>;

  const set = <K extends keyof Form>(k: K, patch: Partial<Form[K]>) => { setF({ ...f, [k]: { ...f[k], ...patch } }); setSaved(''); };
  const save = async () => {
    setBusy(true); setError(null); setSaved('');
    const settings = { ...f, limits: { ...f.limits, blockedCities: f.limits.blockedCities.split(',').map(s => s.trim()).filter(Boolean) }, site: { ...f.site, stages: f.site.stages.split('\n').map(s => s.trim()).filter(Boolean) }, followUp: { ...f.followUp, days: f.followUp.days } };
    const r = await call<{ settings: ConstructionSettings }>('design-jobs', 'settings_save', { settings });
    setBusy(false);
    if (r.success) { setF(toForm(r.settings)); setSaved('Saved.'); } else setError({ field: r.field || '', message: r.error || 'Not saved.' });
  };
  const err = (field: string) => error?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 12, fontWeight: 600 }}>{error.message}</span> : null;
  const text = (field: string, title: string, value: string, onChange: (v: string) => void, opts: { type?: string; placeholder?: string; hint?: string } = {}) => (
    <label style={label}>{title}
      <input data-field={field} style={input} type={opts.type ?? 'text'} value={value} placeholder={opts.placeholder} disabled={readOnly}
        onChange={e => onChange(e.target.value)} aria-invalid={error?.field === field || undefined} />
      {opts.hint && <span style={{ fontWeight: 400, color: MUTED, fontSize: 11.5 }}>{opts.hint}</span>}
      {err(field)}
    </label>
  );
  const area = (field: string, title: string, value: string, onChange: (v: string) => void, rtl = false) => (
    <label style={label}>{title}
      <textarea data-field={field} style={{ ...input, minHeight: 80, resize: 'vertical' }} value={value} disabled={readOnly} dir={rtl ? 'rtl' : undefined} onChange={e => onChange(e.target.value)} />
      {err(field)}
    </label>
  );
  const total = milestoneTotal(f.quote.milestones.map(m => ({ label: m.label, pct: Number(m.pct) || 0 })));

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {error && !error.field && <div role="alert" style={{ ...box, color: BAD, fontSize: 13 }}>{error.message}</div>}

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Letterhead</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Printed at the top of every quotation.</p>
        <div style={grid(220)}>
          {text('cs.companyName', 'Company name', f.company.name, v => set('company', { name: v }))}
          {text('cs.companyPhone', 'Phone', f.company.phone, v => set('company', { phone: v }))}
          {text('cs.companyEmail', 'Email', f.company.email, v => set('company', { email: v }), { type: 'email' })}
          {text('cs.ntn', 'NTN', f.company.ntn, v => set('company', { ntn: v }))}
          {text('cs.strn', 'STRN (sales tax registration)', f.company.strn, v => set('company', { strn: v }))}
        </div>
        {area('cs.address', 'Address', f.company.address, v => set('company', { address: v }))}
      </section>

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Engineer and reviewer</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>
          Only the engineer, signed in with this email, can approve or send back a design. If they do not have a login yet, invite them to this workspace under Settings → Team &amp; Permissions.
          Held quotes go to the reviewer (or to you, if none is named).
        </p>
        <div style={grid(220)}>
          {text('cs.engineerName', 'Engineer’s name', f.engineer.name, v => set('engineer', { name: v }))}
          {text('cs.engineerPec', 'PEC registration number', f.engineer.pec, v => set('engineer', { pec: v }))}
          {text('cs.engineerEmail', 'Engineer’s login email', f.engineer.email, v => set('engineer', { email: v }), { type: 'email' })}
        </div>
        <div style={grid(220)}>
          {text('cs.reviewerName', 'Reviewer’s name', f.reviewer.name, v => set('reviewer', { name: v }))}
          {text('cs.reviewerEmail', 'Reviewer’s email', f.reviewer.email, v => set('reviewer', { email: v }), { type: 'email' })}
          {text('cs.reviewerPhone', 'Reviewer’s WhatsApp', f.reviewer.phone, v => set('reviewer', { phone: v }), { placeholder: '+92 300 1234567' })}
        </div>
      </section>

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Sales tax</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Steel, sheeting and transport are taxed as supply of goods; erection and crane hire as a service. Use the rates your tax adviser confirms — quotes stay off until both are set.</p>
        <div style={grid(200)}>
          {text('cs.supplyTax', 'Sales tax on goods (%)', numText(f.tax.supplyPct), v => set('tax', { supplyPct: v }), { type: 'number' })}
          {text('cs.serviceTax', 'Sales tax on services (%)', numText(f.tax.servicePct), v => set('tax', { servicePct: v }), { type: 'number' })}
          {text('cs.province', 'Province for services', f.tax.serviceProvince, v => set('tax', { serviceProvince: v }), { placeholder: 'Punjab' })}
        </div>
      </section>

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Quotation defaults</h2>
        <div style={grid(200)}>
          {text('cs.validity', 'Valid for (days)', numText(f.quote.validityDays), v => set('quote', { validityDays: v }), { type: 'number' })}
          {text('cs.defaultMargin', 'Default margin (% of price before tax)', numText(f.quote.defaultMarginPct), v => set('quote', { defaultMarginPct: v }), { type: 'number' })}
        </div>
        <div style={{ display: 'grid', gap: 8 }} data-field="cs.milestones">
          <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>Payment milestones <span style={{ fontWeight: 400, color: total === 100 || !f.quote.milestones.length ? MUTED : BAD }}>({total}% of 100%)</span></div>
          {f.quote.milestones.map((m, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 90px auto', gap: 8 }}>
              <input aria-label={`Milestone ${i + 1}`} style={input} value={m.label} disabled={readOnly} placeholder="Advance with order"
                onChange={e => set('quote', { milestones: f.quote.milestones.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} />
              <input aria-label={`Milestone ${i + 1} percent`} style={input} type="number" value={numText(m.pct)} disabled={readOnly}
                onChange={e => set('quote', { milestones: f.quote.milestones.map((x, j) => j === i ? { ...x, pct: e.target.value } : x) })} />
              {!readOnly && <button type="button" style={btn} aria-label={`Remove milestone ${i + 1}`} onClick={() => set('quote', { milestones: f.quote.milestones.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>}
            </div>
          ))}
          {!readOnly && <button type="button" style={{ ...btn, justifySelf: 'start' }} onClick={() => set('quote', { milestones: [...f.quote.milestones, { label: '', pct: '' }] })}><Plus size={14} /> Add a milestone</button>}
          {err('cs.milestones')}
        </div>
        {area('cs.scope', 'Scope of work (opening words of every quote)', f.quote.scope, v => set('quote', { scope: v }))}
        {area('cs.exclusions', 'Exclusions', f.quote.exclusions, v => set('quote', { exclusions: v }))}
        {area('cs.terms', 'Terms', f.quote.terms, v => set('quote', { terms: v }))}
        {area('cs.urdu', 'Urdu summary for the client’s page (your own words)', f.quote.urduSummary, v => set('quote', { urduSummary: v }), true)}
        <div style={grid(200)}>
          {text('cs.waTemplate', 'WhatsApp template for quotes', f.quote.waTemplate, v => set('quote', { waTemplate: v }), { hint: 'A Meta-approved utility template: {{1}} the client’s name, {{2}} the link. Used when they have not written in 24 hours.' })}
          {text('cs.waLanguage', 'Template language code', f.quote.waLanguage, v => set('quote', { waLanguage: v }), { placeholder: 'en' })}
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
          <input type="checkbox" data-field="cs.autoQuote" checked={f.quote.autoQuote} disabled={readOnly} onChange={e => set('quote', { autoQuote: e.target.checked })} />
          <span>When the engineer approves a design, make the quote at the default margin and send it — held for the reviewer if it breaks a limit below.</span>
        </label>
      </section>

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Approval limits</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>A quote inside every limit goes out when sent; anything outside is held for the reviewer. Until the first three are set, every quote is held.</p>
        <div style={grid(200)}>
          {text('cs.minMargin', 'Minimum margin after discount (%)', numText(f.limits.minMarginPct), v => set('limits', { minMarginPct: v }), { type: 'number' })}
          {text('cs.maxDiscount', 'Maximum discount (%)', numText(f.limits.maxDiscountPct), v => set('limits', { maxDiscountPct: v }), { type: 'number' })}
          {text('cs.cap', 'Largest total sent on its own (Rs)', numText(f.limits.autoSendCapPkr), v => set('limits', { autoSendCapPkr: v }), { type: 'number' })}
        </div>
        {text('cs.blocked', 'Cities a person must approve', f.limits.blockedCities, v => set('limits', { blockedCities: v }), { placeholder: 'Separate with commas' })}
        <div style={{ display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>Structures quoted without a person <span style={{ fontWeight: 400, color: MUTED }}>(none ticked = all)</span></div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
            {PRESETS.map(p => (
              <label key={p.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                <input type="checkbox" checked={f.limits.allowedPresets.includes(p.id)} disabled={readOnly}
                  onChange={e => set('limits', { allowedPresets: e.target.checked ? [...f.limits.allowedPresets, p.id] : f.limits.allowedPresets.filter(x => x !== p.id) })} />
                {p.label}
              </label>
            ))}
          </div>
        </div>
      </section>

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Payments</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Printed on every milestone invoice and shown on the client’s project page. An invoice is not sent until there is a bank account (with its title) or a Raast ID here. Card, wallet and bank-app payments go through your own PayFast account, below, once it is connected and checked.</p>
        <div style={grid(220)}>
          {text('cs.accountTitle', 'Account title', f.payment.accountTitle, v => set('payment', { accountTitle: v }))}
          {text('cs.bankName', 'Bank', f.payment.bankName, v => set('payment', { bankName: v }))}
          {text('cs.accountNumber', 'Account number', f.payment.accountNumber, v => set('payment', { accountNumber: v }))}
          {text('cs.iban', 'IBAN', f.payment.iban, v => set('payment', { iban: v }), { placeholder: 'PK36 MEZN 0001 2345 6789 0123' })}
          {text('cs.raastId', 'Raast ID', f.payment.raastId, v => set('payment', { raastId: v }), { hint: 'The mobile number or alias your bank registered for Raast.' })}
          {text('cs.dueDays', 'Days to pay', numText(f.payment.dueDays), v => set('payment', { dueDays: v }), { type: 'number', hint: 'Blank: due on the day the invoice is issued.' })}
        </div>
        {area('cs.payInstructions', 'Anything else the client should know about paying', f.payment.instructions, v => set('payment', { instructions: v }))}
      </section>

      <PayFastCard readOnly={readOnly} />

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Project tracker</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>A project starts when a client accepts a quote. The supervisor marks stages done and adds photos from their phone; invite their email under Settings → Team &amp; Permissions.</p>
        <div style={grid(220)}>
          {text('cs.supervisorName', 'Site supervisor', f.site.supervisorName, v => set('site', { supervisorName: v }))}
          {text('cs.supervisorEmail', 'Supervisor’s login email', f.site.supervisorEmail, v => set('site', { supervisorEmail: v }), { type: 'email' })}
        </div>
        <label style={label}>Stages, one per line
          <textarea data-field="cs.stages" style={{ ...input, minHeight: 120, resize: 'vertical' }} value={f.site.stages} disabled={readOnly} placeholder={DEFAULT_STAGES.join('\n')} onChange={e => set('site', { stages: e.target.value })} />
          <span style={{ fontWeight: 400, color: MUTED, fontSize: 11.5 }}>Blank: {DEFAULT_STAGES.join(', ')}. New projects use these; a running project keeps its own.</span>
          {err('cs.stages')}
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
          <input type="checkbox" data-field="cs.stopWhenUnpaid" checked={f.site.stopWhenUnpaid} disabled={readOnly} onChange={e => set('site', { stopWhenUnpaid: e.target.checked })} />
          <span>Hold the next stage while its milestone is unpaid. The client is told work waits for the payment.</span>
        </label>
        <div style={grid(220)}>
          {text('cs.siteTemplate', 'WhatsApp update template', f.site.waTemplate, v => set('site', { waTemplate: v }), { hint: 'A Meta-approved utility template for updates more than 24 hours after the client last wrote: {{1}} their first name, {{2}} their project page link.' })}
          {text('cs.siteTemplateLang', 'Template language code', f.site.waLanguage, v => set('site', { waLanguage: v }), { placeholder: 'en' })}
        </div>
      </section>

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Follow-ups</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>After a quote is sent, the client is reminded by email and WhatsApp on these days until they accept, decline, reply, ask a question on the quote’s page or say STOP. A reply to a mailbox the app does not read cannot be seen — press <em>Stop reminders</em> on the quote when they answer that way.</p>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
          <input type="checkbox" data-field="cs.followOn" checked={f.followUp.on} disabled={readOnly} onChange={e => set('followUp', { on: e.target.checked })} />
          <span>Send follow-up reminders</span>
        </label>
        <div style={grid(220)}>
          {text('cs.followDays', 'On these days after sending', f.followUp.days, v => set('followUp', { days: v }), { placeholder: '1, 3, 7, 14, 30', hint: 'Whole days, up to 90. Blank: 1, 3, 7, 14 and 30.' })}
          {text('cs.followTemplate', 'WhatsApp reminder template', f.followUp.waTemplate, v => set('followUp', { waTemplate: v }), { hint: 'A Meta-approved utility template for reminders more than 24 hours after the client last wrote: {{1}} their first name, {{2}} the quote’s link.' })}
          {text('cs.followTemplateLang', 'Template language code', f.followUp.waLanguage, v => set('followUp', { waLanguage: v }), { placeholder: 'en' })}
        </div>
        <div style={grid(220)}>
          <label style={label}>The client’s deal is on
            <select data-field="cs.followPipeline" style={input} value={f.followUp.pipelineId} disabled={readOnly} onChange={e => set('followUp', { pipelineId: e.target.value, sentStageId: '', wonStageId: '' })}>
              <option value="">{pipelines.some(p => p.id === SNAPSHOT_PIPELINE) ? 'Steel construction (installed)' : 'Steel construction — not installed, nothing moves'}</option>
              {pipelines.filter(p => p.id !== SNAPSHOT_PIPELINE).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {f.followUp.pipelineId && (['sentStageId', 'wonStageId'] as const).map(k => (
            <label key={k} style={label}>{k === 'sentStageId' ? 'When a quote is sent, move it to' : 'When the client accepts, move it to (and mark won)'}
              <select data-field={`cs.${k}`} style={input} value={f.followUp[k]} disabled={readOnly} onChange={e => set('followUp', { [k]: e.target.value })}>
                <option value="">Do not move it</option>
                {(pipelines.find(p => p.id === f.followUp.pipelineId)?.stages ?? []).map(st => <option key={st.id} value={st.id}>{st.name}</option>)}
              </select>
            </label>
          ))}
        </div>
        {!f.followUp.pipelineId && <span style={{ fontSize: 11.5, color: MUTED }}>With the Steel construction pipeline the deal moves to <em>Quote sent</em>, then <em>Won</em> on acceptance — forward only, never back from a later stage.</span>}
      </section>

      {!readOnly && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" style={primary} disabled={busy} onClick={() => void save()}>{busy ? <Loader size={14} className="spin" /> : <Save size={14} />} Save settings</button>
          {saved && <span role="status" style={{ color: OK, fontSize: 13, fontWeight: 600 }}>{saved}</span>}
          {error?.field && <span role="alert" style={{ color: BAD, fontSize: 13 }}>{error.message}</span>}
        </div>
      )}
    </div>
  );
}
