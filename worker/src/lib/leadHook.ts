/**
 * Incoming webhooks: turning whatever another tool posts into a contact (and,
 * if asked, a deal) in one business workspace. routes/leadWebhook.ts receives
 * the request; routes/hooks.ts is the screen's side; this file is the part
 * that decides what a record means, kept pure so `npm run test:hooks` can
 * check it without a Worker.
 *
 * ── Why a mapping, with guesses ──
 *
 * Every sender names its fields differently — AnyChat's `phone_number`, a
 * Google Sheet's "WhatsApp", a form's `e-mail`. Asking somebody to write a
 * payload in our shape is the developer integration they came here to avoid.
 * So every field we know is guessed from the sender's own names, and the
 * screen shows what arrived last so a wrong guess can be corrected by
 * picking from a list. Fields nobody mapped are kept as custom fields, so
 * nothing the sender sent is lost.
 *
 * ── Why it writes the contact list itself ──
 *
 * Public captures (forms, chat) wait in crm_engage_people for a browser to
 * merge them, which is right for a visitor typing into a page the owner
 * built. A webhook is the owner's own system telling us about a lead, often
 * at 3am, and the reviewer this was built for wanted it in the pipeline then
 * — not when somebody next opened the app. The list is written with
 * `dataUpdate` (compare-and-swap) and the browser three-way merges a save
 * made against an older copy (services/mergeDoc.ts), the same way the
 * cron's contact changes reach it (automationEngine.ts).
 */

/** What a record can be mapped onto. Order is the order the screen shows. */
export const HOOK_TARGETS = [
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Phone' },
  { id: 'name', label: 'Full name' },
  { id: 'firstName', label: 'First name' },
  { id: 'lastName', label: 'Last name' },
  { id: 'company', label: 'Company' },
  { id: 'jobTitle', label: 'Job title' },
  { id: 'website', label: 'Website' },
  { id: 'address', label: 'Address' },
  { id: 'tags', label: 'Tags (comma separated)' },
  { id: 'notes', label: 'Message / note' },
  { id: 'dealTitle', label: 'Deal title' },
  { id: 'dealValue', label: 'Deal value' },
] as const;
export type HookTarget = typeof HOOK_TARGETS[number]['id'];
const TARGET_IDS = new Set<string>(HOOK_TARGETS.map(t => t.id));

/** target → the sender's field (a dot path into the record, e.g. `contact.phone`). */
export type HookMapping = Partial<Record<HookTarget, string>>;

export interface HookSettings {
  /** Added to every contact this address creates or updates. */
  tags: string[];
  /** Put a deal on this pipeline's stage for each new lead. Empty: no deal. */
  pipelineId: string;
  stageId: string;
  /** Unmapped fields become custom fields (on by default). */
  keepOthers: boolean;
}

export const DEFAULT_SETTINGS: HookSettings = { tags: [], pipelineId: '', stageId: '', keepOthers: true };

/* Caps: a record is a lead, not a document, and the contact list is one
   synced blob every browser downloads. */
const MAX_KEYS = 80;
const MAX_VALUE = 1000;
const MAX_CUSTOM = 30;
export const MAX_RECORDS = 100;

const clip = (s: unknown, n = MAX_VALUE) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

/**
 * A record flattened to `path → text`. Nested objects become dot paths
 * (`contact.phone`), lists of plain values are joined, lists of objects are
 * read by position (`items.0.name`). Deep or huge payloads are cut, not
 * refused — the lead is in the first few fields.
 */
export function flatten(v: unknown, prefix = '', out: Record<string, string> = {}, depth = 0): Record<string, string> {
  if (Object.keys(out).length >= MAX_KEYS || depth > 4) return out;
  if (v === null || v === undefined) return out;
  if (Array.isArray(v)) {
    if (v.every(x => x === null || typeof x !== 'object')) {
      const text = v.filter(x => x !== null && x !== undefined && x !== '').map(String).join(', ');
      if (prefix && text) out[prefix] = clip(text);
      return out;
    }
    v.slice(0, 10).forEach((x, i) => flatten(x, prefix ? `${prefix}.${i}` : String(i), out, depth + 1));
    return out;
  }
  if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const key = clip(k, 80);
      if (!key) continue;
      flatten(x, prefix ? `${prefix}.${key}` : key, out, depth + 1);
      if (Object.keys(out).length >= MAX_KEYS) break;
    }
    return out;
  }
  const text = clip(v);
  if (prefix && text) out[prefix] = text;
  return out;
}

/* Guesses, on the field's own name with case, spaces and punctuation gone and
   only the last part of a dot path read ("contact.Phone Number" → phonenumber).
   English, Spanish and Portuguese, because the first customer to ask runs a
   Latin American agency. Exact names are tried before "contains". */
const GUESS: [HookTarget, RegExp, RegExp?][] = [
  ['email', /^(e?mail|emailaddress|mailaddress|correo|correoelectronico|customeremail|contactemail|useremail)$/, /e?mail|correo/],
  ['phone', /^(phone|phonenumber|mobile|mobilenumber|cell|cellphone|tel|telephone|whatsapp|whatsappnumber|telefono|celular|movil|wa|wanumber|number)$/, /phone|mobile|whatsapp|telefono|celular|movil/],
  ['firstName', /^(first|firstname|fname|givenname|primernombre|primeironome)$/],
  ['lastName', /^(last|lastname|lname|surname|familyname|apellido|apellidos|sobrenome)$/],
  ['name', /^(name|fullname|contactname|customername|clientname|leadname|displayname|nombre|nombrecompleto|nome|nomecompleto|username|profilename)$/, /fullname|contactname|customername/],
  ['company', /^(company|companyname|business|businessname|organization|organisation|org|empresa|negocio)$/, /company|empresa/],
  ['jobTitle', /^(title|jobtitle|position|role|cargo|puesto)$/],
  ['website', /^(website|site|url|web|homepage|sitioweb)$/],
  ['address', /^(address|streetaddress|direccion|endereco|city|ciudad)$/],
  ['tags', /^(tags|tag|labels|label|etiquetas)$/],
  ['notes', /^(message|notes|note|comment|comments|lastmessage|mensaje|mensagem|comentario|inquiry|enquiry|question)$/, /message|mensaje/],
  ['dealValue', /^(value|amount|dealvalue|budget|price|monto|valor|presupuesto)$/],
  ['dealTitle', /^(dealtitle|dealname|opportunity|opportunityname|subject|service|product|servicio|producto)$/],
];

const norm = (path: string) => (path.split('.').pop() ?? path).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

/** A target for each sender field the names make obvious. First match wins, exact names first. */
export function guessMapping(keys: string[]): HookMapping {
  const out: HookMapping = {};
  const taken = new Set<string>();
  for (const pass of [0, 1] as const) {
    for (const [target, exact, loose] of GUESS) {
      if (out[target]) continue;
      const re = pass === 0 ? exact : loose;
      if (!re) continue;
      const hit = keys.find(k => !taken.has(k) && re.test(norm(k)));
      if (hit) { out[target] = hit; taken.add(hit); }
    }
  }
  return out;
}

/** Only known targets, only paths that look like paths. */
export function cleanMapping(v: unknown): HookMapping {
  const a = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out: HookMapping = {};
  for (const [k, x] of Object.entries(a)) {
    if (!TARGET_IDS.has(k)) continue;
    const path = clip(x, 200);
    if (path) out[k as HookTarget] = path;
  }
  return out;
}

export function cleanSettings(v: unknown): HookSettings {
  const a = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const tags = (Array.isArray(a.tags) ? a.tags : String(a.tags ?? '').split(','))
    .map(t => clip(t, 40)).filter(Boolean).slice(0, 10);
  const id = (x: unknown) => { const s = clip(x, 80); return /^[\w.\-:]*$/.test(s) ? s : ''; };
  return {
    tags: [...new Set(tags)],
    pipelineId: id(a.pipelineId),
    stageId: a.pipelineId ? id(a.stageId) : '',
    keepOthers: a.keepOthers === undefined ? true : !!a.keepOthers,
  };
}

/** One record read through the mapping: what it says, in our terms. */
export interface Lead {
  email: string;
  phone: string;
  name: string;
  firstName: string;
  lastName: string;
  company: string;
  jobTitle: string;
  website: string;
  address: string;
  tags: string[];
  notes: string;
  dealTitle: string;
  dealValue: number;
  custom: Record<string, string>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Read one record. An explicit mapping wins; any target it leaves out is
 * guessed. Returns the reason instead when there is nothing to find the
 * contact by — a lead with neither an email nor a phone cannot be matched
 * the next time it arrives, and would be a new duplicate every time.
 */
export function readLead(record: unknown, mapping: HookMapping, settings: HookSettings): Lead | { problem: string } {
  const flat = flatten(record);
  const keys = Object.keys(flat);
  if (!keys.length) return { problem: 'The record was empty.' };
  const map: HookMapping = { ...guessMapping(keys), ...mapping };
  const used = new Set(Object.values(map).filter(Boolean) as string[]);
  const get = (t: HookTarget) => { const p = map[t]; return p ? (flat[p] ?? '') : ''; };

  let email = get('email').toLowerCase();
  if (email && !EMAIL_RE.test(email)) email = '';
  /* Phone kept as sent (people recognise their own format), but it must hold
     enough digits to be a number. */
  let phone = get('phone').slice(0, 40);
  if (phone.replace(/\D/g, '').length < 6) phone = '';
  if (!email && !phone) {
    return { problem: `No email or phone in this record (fields received: ${keys.slice(0, 12).join(', ')}${keys.length > 12 ? '…' : ''}). Map one of them to Email or Phone.` };
  }
  const firstName = get('firstName').slice(0, 80);
  const lastName = get('lastName').slice(0, 80);
  const name = (get('name') || [firstName, lastName].filter(Boolean).join(' ')).slice(0, 160);
  const value = Number(get('dealValue').replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.'));

  const custom: Record<string, string> = {};
  if (settings.keepOthers) {
    for (const k of keys) {
      if (used.has(k) || Object.keys(custom).length >= MAX_CUSTOM) continue;
      if (k.startsWith('_')) continue; /* the Sheets script's own `_sheet`, `_row` */
      custom[k.slice(0, 60)] = flat[k].slice(0, 500);
    }
  }
  const tags = [...settings.tags, ...get('tags').split(',').map(t => clip(t, 40)).filter(Boolean)];
  return {
    email, phone, name, firstName, lastName,
    company: get('company').slice(0, 160),
    jobTitle: get('jobTitle').slice(0, 120),
    website: get('website').slice(0, 300),
    address: get('address').slice(0, 300),
    tags: [...new Set(tags)].slice(0, 20),
    notes: get('notes').slice(0, 2000),
    dealTitle: get('dealTitle').slice(0, 160),
    dealValue: Number.isFinite(value) && value > 0 ? Math.min(Math.round(value * 100) / 100, 1e9) : 0,
    custom,
  };
}

const digits = (p: string) => p.replace(/\D/g, '').replace(/^00/, '');
/** Same number, allowing for one side having the country code and the other not. */
export function samePhone(a: string, b: string): boolean {
  const x = digits(a), y = digits(b);
  if (x.length < 6 || y.length < 6) return false;
  if (x === y) return true;
  return x.length >= 9 && y.length >= 9 && x.slice(-9) === y.slice(-9);
}

type Rec = Record<string, unknown>;
export interface Applied { status: 'created' | 'updated'; contactId: string; name: string; isNew: boolean; lead: Lead }

/**
 * Put leads into a contact list (the synced `crm_contacts` JSON), newest
 * first. Matched by email, then by phone; a match is updated — what arrived
 * replaces what was there, tags and custom fields are added to — so sending
 * the same row twice changes nothing the second time.
 */
export function upsertContacts(current: string | null, leads: Lead[], hookName: string, now: string, newId: () => string): { next: string; applied: Applied[] } | null {
  let list: Rec[];
  try { list = JSON.parse(current || '[]') as Rec[]; } catch { return null; }
  if (!Array.isArray(list)) return null;
  const applied: Applied[] = [];
  const source = `Webhook: ${hookName}`.slice(0, 120);
  for (const lead of leads) {
    const found = list.find(c => (lead.email && String(c.email ?? '').toLowerCase() === lead.email)
      || (lead.phone && samePhone(String(c.phone ?? ''), lead.phone)));
    const activity = { id: newId(), type: 'form_submitted', description: `Came in through the "${hookName}" webhook`, timestamp: now };
    const note = lead.notes ? [{ id: newId(), content: lead.notes, createdAt: now }] : [];
    if (found) {
      const set = (k: string, v: string) => { if (v) found[k] = v; };
      set('email', lead.email); set('phone', lead.phone); set('firstName', lead.firstName); set('lastName', lead.lastName);
      set('company', lead.company); set('jobTitle', lead.jobTitle); set('website', lead.website); set('address', lead.address);
      if (lead.name) found.name = lead.name;
      const tags = Array.isArray(found.tags) ? (found.tags as unknown[]).map(String) : [];
      found.tags = [...tags, ...lead.tags.filter(t => !tags.some(x => x.toLowerCase() === t.toLowerCase()))];
      if (Object.keys(lead.custom).length) found.customFields = { ...(found.customFields as Rec ?? {}), ...lead.custom };
      if (note.length) found.notes = [...note, ...(Array.isArray(found.notes) ? found.notes as Rec[] : [])].slice(0, 200);
      found.activities = [activity, ...(Array.isArray(found.activities) ? found.activities as Rec[] : [])].slice(0, 200);
      found.lastActivity = now;
      found.updatedAt = now;
      applied.push({ status: 'updated', contactId: String(found.id), name: String(found.name ?? ''), isNew: false, lead });
    } else {
      const id = newId();
      const contact: Rec = {
        id, name: lead.name || lead.email || lead.phone, email: lead.email, phone: lead.phone,
        status: 'lead', tags: lead.tags, source, createdAt: now, lastActivity: now, updatedAt: now, value: lead.dealValue,
        ...(lead.firstName ? { firstName: lead.firstName } : {}), ...(lead.lastName ? { lastName: lead.lastName } : {}),
        ...(lead.company ? { company: lead.company } : {}), ...(lead.jobTitle ? { jobTitle: lead.jobTitle } : {}),
        ...(lead.website ? { website: lead.website } : {}), ...(lead.address ? { address: lead.address } : {}),
        ...(Object.keys(lead.custom).length ? { customFields: lead.custom } : {}),
        notes: note, activities: [activity],
      };
      list.unshift(contact);
      applied.push({ status: 'created', contactId: id, name: String(contact.name), isNew: true, lead });
    }
  }
  return { next: JSON.stringify(list), applied };
}

/**
 * A deal for each lead on the chosen stage, unless that contact already has
 * an open deal on the pipeline — a returning lead is the same opportunity,
 * not a new one. Null when nothing changed or the pipeline is gone.
 */
export function addDeals(current: string | null, applied: Applied[], settings: HookSettings, hookName: string, now: string, newId: () => string): { next: string; added: number; missing?: string } | null {
  if (!settings.pipelineId || !settings.stageId || !applied.length) return null;
  let pipes: Rec[];
  try { pipes = JSON.parse(current || '[]') as Rec[]; } catch { return null; }
  if (!Array.isArray(pipes)) return null;
  const pipe = pipes.find(p => String(p.id) === settings.pipelineId);
  const stages = pipe && Array.isArray(pipe.stages) ? pipe.stages as Rec[] : [];
  const stage = stages.find(s => String(s.id) === settings.stageId);
  if (!pipe || !stage) return { next: current ?? '[]', added: 0, missing: 'The pipeline or stage this webhook adds deals to no longer exists. Choose another in Settings → Webhooks & Sheets.' };
  let added = 0;
  for (const a of applied) {
    const open = stages.some(s => (Array.isArray(s.deals) ? s.deals as Rec[] : [])
      .some(d => String(d.contactId) === a.contactId && (d.status ?? 'active') === 'active'));
    if (open) continue;
    const deals = Array.isArray(stage.deals) ? stage.deals as Rec[] : [];
    const playbook = Array.isArray(stage.playbook) ? stage.playbook as { text?: string }[] : [];
    stage.deals = [{
      id: newId(), title: a.lead.dealTitle || `${a.name || 'New lead'} — ${hookName}`.slice(0, 160),
      contactId: a.contactId, contactName: a.name, value: a.lead.dealValue, stage: String(stage.id),
      probability: 10, expectedClose: '', assignedTo: '', createdAt: now, status: 'active',
      source: `Webhook: ${hookName}`.slice(0, 120), lastStageChangedAt: now,
      ...(a.lead.email ? { contactEmail: a.lead.email } : {}), ...(a.lead.phone ? { contactPhone: a.lead.phone } : {}),
      checklist: playbook.filter(p => p.text).map(p => ({ id: newId(), text: String(p.text), done: false })),
    }, ...deals];
    added++;
  }
  return added ? { next: JSON.stringify(pipes), added } : null;
}
