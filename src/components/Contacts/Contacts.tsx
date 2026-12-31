import { askConfirm } from '../shared/ConfirmDialog';
import { useState, useMemo, useEffect, useRef } from 'react';
import AICampaignBadge from '../shared/AICampaignBadge';
import { Users, Plus, Search, Mail, Phone, Trash2, Edit2, Filter, Download, Upload, Tag, X, Eye, Merge, Activity, UserCircle2, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { usePhone } from '../../services/phone';
import { ProtronMark } from '../Protron/ProtronAvatar';
import { useNavigate, useLocation } from 'react-router-dom';
import Header from '../Layout/Header';
import { useApp } from '../../context/AppContext';
import {
  computeHealthScore, inferLifecycle, dealsForContact, appointmentsForContact,
  LIFECYCLE_META, LIFECYCLE_STAGES, type LifecycleStage,
} from '../../services/contactIntelligence';
import {
  placedDealsForContact, winProbability, summariseDeals, bulkMoveContactDeals,
} from '../../services/contactDeals';
import {
  loadLists, listMembers, addToStaticList, purgeContactFromLists, createList, updateList, deleteList, STARTER_LISTS,
  type ContactList,
} from '../../services/contactLists';
import { buildFolders, fetchProjectLinks, sourceOf, toCsv, type ProjectLink } from '../../services/leadLists';
import { fetchBoard } from '../../services/projects';
import { currentActor, can, denyReason, ownersInUse, ownerOf } from '../../services/contactPermissions';
import {
  healthFor, localCheck, verifyEmails, recordHealth, listHygiene, isSuppressed,
  HEALTH_META, type Verdict,
  hygieneHeadline, hygieneEmptyLabel, hygieneColor,
} from '../../services/deliverability';
import { ListEditor, ListHeader, ListsSidebar } from './ListsPanel';
import SendToWorkspace from './SendToWorkspace';
import MergeWizard from './MergeWizard';
import TeamFeed from './TeamFeed';
import type { Contact } from '../../types';
import ContactProfile from './ContactProfile';
import ImportWizard from './ImportWizard';
import FindProspects from './FindProspects';
import { featureComingSoon } from '../../services/features';
import { useBusinessWords } from '../../services/useBusinessWords';

const statusColors: Record<string, { bg: string; color: string }> = {
  lead: { bg: '#eff6ff', color: '#2563eb' },
  prospect: { bg: '#fef3c7', color: '#d97706' },
  customer: { bg: '#ecfdf5', color: '#16a34a' },
  churned: { bg: '#fef2f2', color: '#dc2626' },
};

function ContactModal({ onClose, onSave, initial }: { onClose: () => void; onSave: (c: Omit<Contact, 'id'>) => void; initial?: Contact }) {
  const [form, setForm] = useState({
    name: initial?.name || '',
    email: initial?.email || '',
    phone: initial?.phone || '',
    status: (initial?.status || 'lead') as Contact['status'],
    source: initial?.source || 'Added by hand',
    address: initial?.address || '',
    tags: initial?.tags.join(', ') || '',
    company: initial?.company || '',
    jobTitle: initial?.jobTitle || '',
    linkedin: initial?.linkedin || '',
    website: initial?.website || '',
    assignedTo: initial?.assignedTo || '',
  });
  /* A new contact starts with the three boxes people actually fill in; the
     owner found the eleven-box form too much for "add Jane". The same `form`
     state backs both views, so opening Advanced keeps what was typed. Editing
     always shows everything — those fields may already hold values. */
  const [advanced, setAdvanced] = useState(!!initial);
  /* A dentist adds a patient, a salon a client (businessSetup.ts
     BUSINESS_PROFILES); with no kind of business chosen it stays "customer".
     The one box that business always asks (a plumber's address, a
     consultant's company) joins the quick form. */
  const { profile, Person } = useBusinessWords();
  const addTitle = profile ? `Add ${profile.person}` : 'Add customer';
  const editTitle = profile ? `Edit ${profile.person}` : 'Edit Contact';
  const quickExtra: { label: string; key: string; placeholder: string; auto: string; type?: string; required?: boolean }[] = profile?.quickField === 'address'
    ? [{ label: 'Address (optional)', key: 'address', placeholder: 'Street, town, postcode', auto: 'street-address' }]
    : profile?.quickField === 'company'
      ? [{ label: 'Company (optional)', key: 'company', placeholder: 'Acme Inc.', auto: 'organization' }]
      : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...form,
      tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
      value: initial?.value || 0,
      createdAt: initial?.createdAt || new Date().toISOString().split('T')[0],
      lastActivity: new Date().toISOString().split('T')[0],
      notes: initial?.notes || [],
      tasks: initial?.tasks || [],
      activities: initial?.activities || [],
    });
    onClose();
  };

  const inp: React.CSSProperties = { width: '100%', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', outline: 'none', color: '#374151', backgroundColor: '#fff', boxSizing: 'border-box' };

  return (
    /* Above the corner cards (CornerHelp, z 890): the trial's welcome card sat
       over this form's Save once Advanced made it taller. aria-modal also
       hides the Report a problem pill while it is open. */
    <div style={{ position: 'fixed', inset: 0, right: 'var(--pt-dock-w, 0px)', backgroundColor: 'rgba(15,23,42,0.55)', backdropFilter: 'blur(4px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div role="dialog" aria-modal="true" aria-label={initial ? (profile ? editTitle : 'Edit contact') : addTitle} style={{ backgroundColor: 'white', borderRadius: '16px', padding: 'clamp(18px, 5vw, 28px)', width: '560px', maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 24px 48px -12px rgba(16,24,40,0.25)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em', margin: 0 }}>{initial ? editTitle : addTitle}</h2>
          <button onClick={onClose} style={{ border: 'none', background: '#f1f5f9', borderRadius: 8, padding: 6, display: 'flex', cursor: 'pointer' }}><X size={16} color="#64748b" /></button>
        </div>
        <form onSubmit={handleSubmit}>
          {!advanced && (
            <div style={{ display: 'grid', gap: '14px' }}>
              {[
                { label: 'Name *', key: 'name', placeholder: 'Jane Smith', required: true, auto: 'name' },
                { label: 'Email', key: 'email', placeholder: 'jane@example.com', type: 'email', auto: 'email' },
                { label: 'Phone (optional)', key: 'phone', placeholder: '+1 (555) 000-0000', type: 'tel', auto: 'tel' },
                ...quickExtra,
              ].map(({ label, key, placeholder, type, required, auto }, i) => (
                <div key={key}>
                  <label htmlFor={`qc-${key}`} style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{label}</label>
                  <input id={`qc-${key}`} data-field={key} required={required} type={type || 'text'} placeholder={placeholder}
                    autoComplete={auto} autoFocus={i === 0}
                    value={(form as Record<string, string>)[key] || ''}
                    onChange={e => setForm(prev => ({ ...prev, [key]: e.target.value }))} style={inp} />
                </div>
              ))}
              <button type="button" onClick={() => setAdvanced(true)} aria-expanded={false}
                style={{ justifySelf: 'start', border: 'none', background: 'none', padding: 0, color: '#2563eb', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                Advanced options (company, status, tags, source…)
              </button>
            </div>
          )}
          {advanced && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '14px' }}>
            {[
              { label: profile ? `${Person}'s name *` : 'Full Name *', key: 'name', placeholder: 'John Smith', required: true },
              { label: 'Email', key: 'email', placeholder: 'john@example.com', type: 'email' },
              { label: 'Phone', key: 'phone', placeholder: '+1 (555) 000-0000' },
              { label: 'Company', key: 'company', placeholder: 'Acme Inc.' },
              { label: 'Job Title', key: 'jobTitle', placeholder: 'CEO' },
              { label: 'Address', key: 'address', placeholder: 'Street, town, postcode' },
              { label: 'Source', key: 'source', placeholder: 'Added by hand' },
              { label: 'LinkedIn', key: 'linkedin', placeholder: 'https://linkedin.com/in/...' },
              { label: 'Website', key: 'website', placeholder: 'https://...' },
              { label: 'Assigned To', key: 'assignedTo', placeholder: 'Team member name' },
            ].map(({ label, key, placeholder, type, required }) => (
              <div key={key}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{label}</label>
                <input required={required} type={type || 'text'} placeholder={placeholder}
                  value={(form as Record<string, string>)[key] || ''}
                  onChange={e => setForm(prev => ({ ...prev, [key]: e.target.value }))} style={inp} />
              </div>
            ))}
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Status</label>
              <select value={form.status} onChange={e => setForm(prev => ({ ...prev, status: e.target.value as Contact['status'] }))} style={inp}>
                {['lead','prospect','customer','churned'].map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase()+s.slice(1)}</option>)}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Tags (comma separated)</label>
              <input placeholder="VIP, Referral" value={form.tags} onChange={e => setForm(prev => ({ ...prev, tags: e.target.value }))} style={inp} />
            </div>
          </div>
          )}
          <div style={{ display: 'flex', gap: '10px', marginTop: '24px', justifyContent: 'flex-end' }}>
            <button type="button" onClick={onClose} style={{ padding: '9px 16px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', backgroundColor: 'white', color: '#374151' }}>Cancel</button>
            <button type="submit" style={{ padding: '9px 16px', border: 'none', borderRadius: '9px', fontSize: '13px', cursor: 'pointer', backgroundColor: '#17191c', color: 'white', fontWeight: 600, boxShadow: '0 1px 2px rgba(23,25,28,0.3)' }}>{initial ? 'Save Changes' : 'Save'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Advanced Filter Builder ───────────────────────────────────────────────────
interface FilterRule {
  field: string;
  op: string;
  value: string;
}

function buildFilterFn(rules: FilterRule[]): (c: Contact) => boolean {
  if (rules.length === 0) return () => true;
  return (c) => rules.every(rule => {
    const val = ((c as unknown as Record<string, unknown>)[rule.field] ?? '');
    const strVal = Array.isArray(val) ? val.join(',') : String(val).toLowerCase();
    const ruleVal = rule.value.toLowerCase();
    switch (rule.op) {
      case 'contains': return strVal.includes(ruleVal);
      case 'equals': return strVal === ruleVal;
      case 'starts_with': return strVal.startsWith(ruleVal);
      case 'not_contains': return !strVal.includes(ruleVal);
      case 'is_empty': return !val || (Array.isArray(val) && val.length === 0);
      case 'is_not_empty': return !!val && (!Array.isArray(val) || val.length > 0);
      default: return true;
    }
  });
}

const FILTER_FIELDS = [
  { value: 'name', label: 'Name' }, { value: 'email', label: 'Email' }, { value: 'phone', label: 'Phone' },
  { value: 'company', label: 'Company' }, { value: 'jobTitle', label: 'Job Title' }, { value: 'status', label: 'Status' },
  { value: 'source', label: 'Source' }, { value: 'tags', label: 'Tags' }, { value: 'assignedTo', label: 'Assigned To' },
];
const FILTER_OPS = [
  { value: 'contains', label: 'contains' }, { value: 'equals', label: 'equals' }, { value: 'starts_with', label: 'starts with' },
  { value: 'not_contains', label: 'does not contain' }, { value: 'is_empty', label: 'is empty' }, { value: 'is_not_empty', label: 'is not empty' },
];

export default function Contacts() {
  const { contacts, addContact, updateContact, deleteContact, bulkImportContacts, addNotification, customFieldDefs, addCustomFieldDefs, pipelines, updatePipeline, appointments, updateAppointment } = useApp();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  /* `?add=1` opens the quick Add customer form — the top bar's "+" menu
     links here so adding one person is one tap from anywhere. */
  const [showModal, setShowModal] = useState(false);
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [profileContact, setProfileContact] = useState<Contact | null>(null);
  /* `?contact=<id>` opens that contact's profile — an Autopilot project's lead
     list links here from "Open contact". Read once: contacts may arrive after
     the first render (the cloud pull), so it waits for the id to be present. */
  const [wantContact, setWantContact] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('contact') ?? ''; } catch { return ''; }
  });
  useEffect(() => {
    if (!wantContact) return;
    const c = contacts.find(x => x.id === wantContact);
    if (c) { setProfileContact(c); setWantContact(''); }
  }, [wantContact, contacts]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /* `?import=1` opens the importer straight away — the New Project wizard
     links here when a project that emails people has nobody to email. */
  const [showImport, setShowImport] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('import') === '1'; } catch { return false; }
  });
  const [showFind, setShowFind] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [filterRules, setFilterRules] = useState<FilterRule[]>([]);
  const [sortField, setSortField] = useState<string>('lastActivity');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [lifecycleFilter, setLifecycleFilter] = useState<LifecycleStage | 'all'>('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [healthFilter, setHealthFilter] = useState<Verdict | 'all'>('all');
  const [verifying, setVerifying] = useState<{ done: number; total: number } | null>(null);
  const [healthVersion, setHealthVersion] = useState(0);

  /* ── Part 5: lists, merge, ownership ── */
  const actor = useMemo(() => currentActor(), []);
  const navigate = useNavigate();
  const location = useLocation();
  // An effect rather than the initial state: the "+" menu can be used while
  // Contacts is already open, which re-renders without remounting. The flag
  // is dropped from the address once read so a refresh does not reopen it.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get('add') !== '1') return;
    setShowModal(true);
    q.delete('add');
    const rest = q.toString();
    navigate(location.pathname + (rest ? `?${rest}` : ''), { replace: true });
  }, [location.search, location.pathname, navigate]);
  /* A phone gets cards, not a fourteen-column table (mobile audit 2026-12-03,
     #8/#9: 1 of 15 columns showed and the row actions were off-screen), and
     the filters and tools fold behind one button (#11). */
  const phone = usePhone();
  const words = useBusinessWords();
  const [toolsOpen, setToolsOpen] = useState(false);
  /* The toolbar folds behind "Filters & tools" when it is narrow — on a phone, and on a desktop with
     Protron docked, where eleven controls wrapped into four rows (Duet, 14 Dec). Its own width decides,
     not the window's: the dock takes a quarter of the window. */
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = toolbarRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 1100));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const folded = phone || narrow;
  const activeFilters = [statusFilter !== 'all', lifecycleFilter !== 'all', ownerFilter !== 'all', healthFilter !== 'all'].filter(Boolean).length + filterRules.length;
  const [lists, setLists] = useState<ContactList[]>(() => loadLists());
  /* `?list=<id>` opens on that list — AI Prospecting links here with the list
     it just filled, so the customer sees the people rather than being told.
     `found:<workspace>` is a business workspace's finds that are on no list. */
  const [activeList, setActiveList] = useState<string | null>(() => {
    try { return new URLSearchParams(window.location.search).get('list') || null; } catch { return null; }
  });
  /* `&send=1` opens "Send to AI Autopilot" on it straight away. */
  const [sendFor, setSendFor] = useState<'list' | 'selected' | null>(() => {
    try { return new URLSearchParams(window.location.search).get('send') === '1' ? 'list' : null; } catch { return null; }
  });
  const [listEditing, setListEditing] = useState<ContactList | 'new' | null>(null);
  const [showMerge, setShowMerge] = useState(false);
  const [showFeed, setShowFeed] = useState(false);

  /* The business workspaces and which lists each one writes to and fills —
     only the server knows the second, so a project's folder waits for it. */
  const [projects, setProjects] = useState<{ id: string; name: string; status: string }[]>([]);
  const [links, setLinks] = useState<ProjectLink[]>([]);
  const [foldersLoading, setFoldersLoading] = useState(true);
  const [foldersError, setFoldersError] = useState('');
  useEffect(() => {
    let live = true;
    void Promise.all([fetchBoard(), fetchProjectLinks()]).then(([b, l]) => {
      if (!live) return;
      setFoldersLoading(false);
      setProjects(b.projects.map(p => ({ id: p.id, name: p.name, status: p.status })));
      setLinks(l.links ?? []);
      /* Said, not hidden: without the answer a workspace's folder cannot know its lists. */
      setFoldersError(b.error || l.error ? `Your business workspaces could not all be read (${b.error || l.error}). Their lists are under "My lists" for now.` : '');
    });
    return () => { live = false; };
  }, []);

  /* Email health per contact: the stored verification verdict when we have
     one, otherwise what can be decided locally right now. */
  const emailHealth = useMemo(() => {
    const map = new Map<string, Verdict>();
    for (const c of contacts) {
      if (!c.email) { map.set(c.id, 'invalid'); continue; }
      const stored = healthFor(c.email);
      map.set(c.id, stored ? stored.verdict : (localCheck(c.email).verdict === 'valid' ? 'unknown' : localCheck(c.email).verdict));
    }
    return map;
  }, [contacts, healthVersion]);

  const hygiene = useMemo(() => listHygiene(contacts), [contacts, healthVersion]);

  const listCtx = useMemo(() => ({ pipelines, appointments }), [pipelines, appointments]);
  const folders = useMemo(() => buildFolders({
    projects, links, lists, contacts, membersOf: l => listMembers(l, contacts, listCtx),
  }), [projects, links, lists, contacts, listCtx]);
  const openView = useMemo(() => {
    if (!activeList) return null;
    for (const f of folders) for (const v of f.lists) if (v.id === activeList) return { view: v, folder: f };
    return null;
  }, [activeList, folders]);
  const openList = openView?.view.real ? lists.find(l => l.id === activeList) : undefined;
  /* A list that is not here (deleted elsewhere, or a link to another
     workspace's) filters nothing, rather than showing nobody. */
  const listMemberIds = useMemo(() => (openView ? new Set(openView.view.members.map(c => c.id)) : null), [openView]);
  const listColor = (id: string) => lists.find(l => l.id === id)?.color;

  const seedStarters = () => {
    for (const st of STARTER_LISTS) {
      if (lists.some(l => l.name === st.name)) continue;
      createList({ name: st.name, type: 'smart', rules: st.rules, match: st.match, createdBy: actor.name });
    }
    setLists(loadLists());
    addNotification(`${STARTER_LISTS.length} ready-made segments added`);
  };

  const downloadCsv = (name: string, people: Contact[]) => {
    const blob = new Blob([toCsv(people)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'contacts'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const addRule = () => setFilterRules(p => [...p, { field: 'name', op: 'contains', value: '' }]);
  const updateRule = (i: number, updates: Partial<FilterRule>) => setFilterRules(p => p.map((r, j) => j === i ? { ...r, ...updates } : r));
  const removeRule = (i: number) => setFilterRules(p => p.filter((_, j) => j !== i));

  const customFilter = buildFilterFn(filterRules);

  /* Health + lifecycle for every contact, from live pipeline/appointment data. */
  const intel = useMemo(() => {
    const map = new Map<string, {
      health: ReturnType<typeof computeHealthScore>;
      stage: LifecycleStage;
      deals: ReturnType<typeof summariseDeals>;
      dealStages: string[];
    }>();
    for (const c of contacts) {
      const d = dealsForContact(c, pipelines);
      const ap = appointmentsForContact(c, appointments);
      const health = computeHealthScore(c, d, ap);
      const placed = placedDealsForContact(c, pipelines);
      const open = placed.filter(x => (x.status ?? 'active') === 'active');
      map.set(c.id, {
        health,
        stage: c.lifecycle ?? inferLifecycle(c, d),
        deals: summariseDeals(placed, x => winProbability(x, health.total).percent),
        dealStages: [...new Set(open.map(x => x.stageName))],
      });
    }
    return map;
  }, [contacts, pipelines, appointments]);

  const filtered = contacts.filter(c => {
    const matchSearch = !search || c.name.toLowerCase().includes(search.toLowerCase()) || c.email.toLowerCase().includes(search.toLowerCase()) || (c.company || '').toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === 'all' || c.status === statusFilter;
    const matchStage = lifecycleFilter === 'all' || intel.get(c.id)?.stage === lifecycleFilter;
    const matchOwner = ownerFilter === 'all'
      || (ownerFilter === '__mine' ? ownerOf(c) === actor.email || ownerOf(c) === actor.name
        : ownerFilter === '__none' ? !ownerOf(c) : ownerOf(c) === ownerFilter);
    const matchList = !listMemberIds || listMemberIds.has(c.id);
    const matchHealth = healthFilter === 'all' || emailHealth.get(c.id) === healthFilter;
    return matchSearch && matchStatus && matchStage && matchOwner && matchList && matchHealth && customFilter(c);
  }).sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    // Derived columns aren't fields on the contact, so sort them off the intel map.
    if (sortField === 'health') return dir * ((intel.get(a.id)?.health.total ?? 0) - (intel.get(b.id)?.health.total ?? 0));
    if (sortField === 'lifecycle') {
      const rank = (c: Contact) => LIFECYCLE_STAGES.indexOf(intel.get(c.id)?.stage ?? 'Lead');
      return dir * (rank(a) - rank(b));
    }
    if (sortField === 'deals') return dir * ((intel.get(a.id)?.deals.openValue ?? 0) - (intel.get(b.id)?.deals.openValue ?? 0));
    if (sortField === 'emailHealth') {
      const rank: Record<string, number> = { invalid: 0, risky: 1, unknown: 2, valid: 3 };
      return dir * ((rank[emailHealth.get(a.id) ?? 'unknown'] ?? 2) - (rank[emailHealth.get(b.id) ?? 'unknown'] ?? 2));
    }
    if (sortField === 'dealStage') {
      const first = (c: Contact) => intel.get(c.id)?.dealStages[0] ?? '';
      return dir * first(a).localeCompare(first(b));
    }
    if (sortField === 'value') return dir * ((a.value ?? 0) - (b.value ?? 0));
    const va = String((a as unknown as Record<string, unknown>)[sortField] ?? '');
    const vb = String((b as unknown as Record<string, unknown>)[sortField] ?? '');
    return dir * va.localeCompare(vb);
  });

  const toggleSelect = (id: string) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectAll = () => setSelected(filtered.length === selected.size ? new Set() : new Set(filtered.map(c => c.id)));

  /* A Blob in the page, like the lists' export: a detached `data:` link did
     nothing on a phone (mobile audit 2026-12-03, #15), and a company name
     with a comma in it split into two columns. */
  const exportCSV = () => {
    const sel = selected.size > 0 ? contacts.filter(c => selected.has(c.id)) : filtered;
    if (sel.length === 0) { addNotification('Nothing to export: no contacts are showing', 'info'); return; }
    const headers = ['Name', 'Email', 'Phone', 'Company', 'Job Title', 'Status', 'Source', 'Tags', 'Value'];
    const rows = sel.map(c => [c.name, c.email, c.phone, c.company || '', c.jobTitle || '', c.status, sourceOf(c), c.tags.join(';'), c.value]);
    const cell = (v: unknown) => { const t = String(v ?? ''); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const csv = '\ufeff' + [headers, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'contacts.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    addNotification(`contacts.csv with ${sel.length} contact${sel.length === 1 ? '' : 's'} is downloading — it is in your Downloads`, 'success');
  };

  /* One tap on the trash deleted a contact with no question asked (mobile
     audit #10), the same as the panel's Delete Contact now asks. */
  const deleteOne = async (contact: Contact) => {
    if (!can('delete', actor, contact)) { addNotification(denyReason('delete', actor, contact), 'error'); return; }
    if (!await askConfirm({ title: `Delete ${contact.name}?`, message: 'The contact is removed from Contacts and from every list.', confirmLabel: 'Delete contact', danger: true })) return;
    deleteContact(contact.id);
    purgeContactFromLists(contact.id);
    setLists(loadLists());
  };

  const bulkDelete = async () => {
    const picked = contacts.filter(c => selected.has(c.id));
    const blocked = picked.filter(c => !can('delete', actor, c));
    if (blocked.length) {
      addNotification(denyReason('delete', actor, blocked[0]), 'error');
      return;
    }
    if (!await askConfirm({ title: `Delete ${selected.size} contact${selected.size === 1 ? '' : 's'}?`, message: 'They are removed from Contacts and from every list.', confirmLabel: 'Delete contacts', danger: true })) return;
    selected.forEach(id => { deleteContact(id); purgeContactFromLists(id); });
    setLists(loadLists());
    setSelected(new Set());
  };

  /** Assign every selected contact to an owner. */
  const bulkAssign = (owner: string) => {
    if (!owner) return;
    const picked = contacts.filter(c => selected.has(c.id));
    const blocked = picked.filter(c => !can('reassign', actor, c));
    if (blocked.length) {
      addNotification(denyReason('reassign', actor, blocked[0]), 'error');
      return;
    }
    const value = owner === '__unassign' ? '' : owner;
    picked.forEach(c => updateContact(c.id, { assignedTo: value }));
    addNotification(value
      ? `${picked.length} contact${picked.length === 1 ? '' : 's'} assigned to ${value}`
      : `${picked.length} contact${picked.length === 1 ? '' : 's'} unassigned`);
    setSelected(new Set());
  };

  /** Drop the selection into a static list. */
  const bulkAddToList = (pick: string) => {
    if (!pick) return;
    let listId = pick;
    if (pick === '__new') {
      const name = window.prompt('Name the new list:', `My list — ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`);
      if (!name?.trim()) return;
      const picked = contacts.filter(c => selected.has(c.id));
      listId = createList({ name, type: 'static', createdBy: actor.name, ...(picked.some(c => c.status === 'prospect') ? { kind: 'cold' as const } : {}) }).id;
    }
    const res = addToStaticList(listId, [...selected]);
    setLists(res.lists);
    const name = res.lists.find(l => l.id === listId)?.name ?? 'the list';
    addNotification(res.added
      ? `${res.added} contact${res.added === 1 ? '' : 's'} added to ${name}`
      : `Already in ${name}`, res.added ? 'success' : 'info');
    setSelected(new Set());
  };

  const bulkTag = () => {
    const tag = window.prompt('Tag to add:');
    if (!tag) return;
    selected.forEach(id => {
      const c = contacts.find(x => x.id === id);
      if (c && !c.tags.includes(tag)) updateContact(id, { tags: [...c.tags, tag] });
    });
    addNotification(`Tag "${tag}" added to ${selected.size} contacts`);
    setSelected(new Set());
  };

  /** Move every open deal owned by the selected contacts into one stage. */
  const bulkMoveStage = (stageId: string) => {
    if (!stageId) return;
    const picked = contacts.filter(c => selected.has(c.id));
    const res = bulkMoveContactDeals(pipelines, picked, stageId);
    if (!res.moved) {
      addNotification('No open deals in that pipeline to move.', 'error');
      return;
    }
    for (const p of res.pipelines) {
      const before = pipelines.find(x => x.id === p.id);
      if (before !== p) updatePipeline(p.id, { stages: p.stages });
    }
    const stageName = pipelines.flatMap(p => p.stages).find(s => s.id === stageId)?.name ?? 'the stage';
    addNotification(`${res.moved} deal${res.moved === 1 ? '' : 's'} moved to ${stageName}`);
    for (const note of res.automationNotes) addNotification(`Automation: ${note}`);
    setSelected(new Set());
  };

  /** Verify the addresses in view and store the verdicts as contact health. */
  const runVerification = async (targets: Contact[]) => {
    const emails = targets.map(c => c.email).filter(Boolean);
    if (!emails.length) { addNotification('No email addresses to check.', 'error'); return; }
    setVerifying({ done: 0, total: emails.length });
    const results = await verifyEmails(emails, {
      onProgress: (done, total) => setVerifying({ done, total }),
    });
    recordHealth(results);
    setVerifying(null);
    setHealthVersion(v => v + 1);
    const bad = results.filter(r => r.verdict === 'invalid').length;
    const risky = results.filter(r => r.verdict === 'risky').length;
    addNotification(
      `Checked ${results.length} address${results.length === 1 ? '' : 'es'} — ${bad} invalid, ${risky} risky`,
      bad ? 'error' : 'success',
    );
  };

  /** Remove every address that verification found unusable. */
  const oneClickClean = async () => {
    const bad = contacts.filter(c => !c.email || emailHealth.get(c.id) === 'invalid' || isSuppressed(c.email));
    if (!bad.length) { addNotification('Nothing to clean — no invalid addresses.', 'info'); return; }
    const blocked = bad.filter(c => !can('delete', actor, c));
    if (blocked.length) { addNotification(denyReason('delete', actor, blocked[0]), 'error'); return; }
    if (!await askConfirm({
      title: `Delete ${bad.length} undeliverable contact${bad.length === 1 ? '' : 's'}?`,
      message: 'These are addresses that bounced, are suppressed, are disposable, or have no mail server. ' +
        'Sending to them damages your sender reputation. This cannot be undone.',
      confirmLabel: 'Delete contacts',
      danger: true,
    })) return;
    bad.forEach(c => { deleteContact(c.id); purgeContactFromLists(c.id); });
    setLists(loadLists());
    setHealthVersion(v => v + 1);
    addNotification(`${bad.length} undeliverable contact${bad.length === 1 ? '' : 's'} removed`);
  };

  const sortHeader = (field: string) => {
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortField(field); setSortDir('asc'); }
  };

  const SortIcon = ({ field }: { field: string }) => (
    sortField === field ? <span style={{ marginLeft: 4, fontSize: 10 }}>{sortDir === 'asc' ? '↑' : '↓'}</span> : null
  );

  return (
    <div>
      <Header
        title="Contacts"
        subtitle={`${contacts.length} total ${words.profile ? words.people : 'contacts'} · ${filtered.length} showing`}
        actions={[{ icon: Plus, label: words.profile ? `Add ${words.person}` : 'Add contact', onClick: () => setShowModal(true) }]}
      />
      <div style={{ padding: 'clamp(14px, 3vw, 28px)', minHeight: 'calc(100vh - 73px)', boxSizing: 'border-box' }}>

        {/* Toolbar */}
        {/* A desktop folds the filters only — its actions (Find businesses, Import, Export…) stay in reach; a phone folds both (mobile.css). */}
        <style>{'.cl-toolbar[data-fold="1"][data-tools="0"] .cl-filter { display: none !important; }'}</style>
        <div ref={toolbarRef} className="cl-toolbar" data-tools={toolsOpen ? '1' : '0'} data-fold={folded ? '1' : '0'} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', gap: '10px', flexWrap: 'wrap' }}>
          {/* The buttons wrap under this group before the search box shrinks to a few letters. */}
          <div style={{ display: 'flex', gap: '8px', flex: '1 1 260px', minWidth: 'min(100%, 260px)', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: '1 1 180px', maxWidth: phone ? 'none' : '300px' }}>
              <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input placeholder="Search name, email, company..." value={search} onChange={e => setSearch(e.target.value)}
                style={{ width: '100%', paddingLeft: '32px', paddingRight: '12px', paddingTop: '9px', paddingBottom: '9px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', outline: 'none', color: '#374151', backgroundColor: '#fff', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', boxSizing: 'border-box' }} />
            </div>
            <select className="cl-tool cl-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
              style={{ padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', outline: 'none', color: '#374151', backgroundColor: '#fff', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', cursor: 'pointer' }}>
              <option value="all">All Status</option>
              {['lead','prospect','customer','churned'].map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase()+s.slice(1)}</option>)}
            </select>
            <select className="cl-tool cl-filter" value={lifecycleFilter} onChange={e => setLifecycleFilter(e.target.value as LifecycleStage | 'all')}
              title="Filter by lifecycle stage"
              style={{ padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', outline: 'none', color: '#374151', backgroundColor: '#fff', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', cursor: 'pointer' }}>
              <option value="all">All Stages</option>
              {LIFECYCLE_STAGES.map(st => <option key={st} value={st}>{st}</option>)}
            </select>
            <select className="cl-tool cl-filter" value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)}
              title="Filter by who owns the contact"
              style={{ padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', outline: 'none', color: '#374151', backgroundColor: '#fff', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', cursor: 'pointer' }}>
              <option value="all">All Owners</option>
              <option value="__mine">My contacts</option>
              <option value="__none">Unassigned</option>
              {ownersInUse(contacts).map(o => <option key={o} value={o}>{o}</option>)}
            </select>
            <select className="cl-tool cl-filter" value={healthFilter} onChange={e => setHealthFilter(e.target.value as Verdict | 'all')}
              title="Filter by email health"
              style={{ padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', outline: 'none', color: '#374151', backgroundColor: '#fff', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', cursor: 'pointer' }}>
              <option value="all">All Email Health</option>
              <option value="valid">Valid</option>
              <option value="risky">Risky</option>
              <option value="invalid">Invalid</option>
              <option value="unknown">Unchecked</option>
            </select>
            {folded && (
              <button type="button" onClick={() => setToolsOpen(v => !v)} aria-expanded={toolsOpen} data-testid="cl-tools"
                style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 40, padding: '0 14px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, fontWeight: 600, cursor: 'pointer', backgroundColor: toolsOpen ? '#eceef1' : 'white', color: '#17191c' }}>
                <SlidersHorizontal size={14} /> {phone ? (toolsOpen ? 'Hide filters & tools' : 'Filters & tools') : (toolsOpen ? 'Hide filters' : `Filters${activeFilters ? ` (${activeFilters})` : ''}`)}
              </button>
            )}
            <button className="cl-tool cl-filter" onClick={() => setShowFilter(p => !p)}
              style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '9px 12px', border: `1px solid ${showFilter || filterRules.length > 0 ? '#d5d8dd' : '#e2e8f0'}`, borderRadius: '9px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', backgroundColor: showFilter || filterRules.length > 0 ? '#eceef1' : 'white', color: showFilter || filterRules.length > 0 ? '#17191c' : '#374151', boxShadow: '0 1px 2px rgba(16,24,40,0.04)' }}>
              <Filter size={14} /> Filter{filterRules.length > 0 ? ` (${filterRules.length})` : ''}
            </button>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button className="cl-tool" onClick={() => setShowFeed(true)} title="See what the team has been doing"
              style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '9px 14px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', backgroundColor: 'white', color: '#374151', boxShadow: '0 1px 2px rgba(16,24,40,0.04)' }}>
              <Activity size={14} color="#64748b" /> Team feed
            </button>
            <button className="cl-tool" title={can('merge', actor) ? 'Find and merge duplicate contacts' : denyReason('merge', actor)}
              onClick={() => { if (!can('merge', actor)) { addNotification(denyReason('merge', actor), 'error'); return; } setShowMerge(true); }}
              style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '9px 14px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', backgroundColor: 'white', color: can('merge', actor) ? '#374151' : '#94a3b8', boxShadow: '0 1px 2px rgba(16,24,40,0.04)' }}>
              <Merge size={14} color="#64748b" /> Dedupe
            </button>
            <button className="cl-tool" onClick={() => { if (!can('export', actor)) { addNotification(denyReason('export', actor), 'error'); return; } exportCSV(); }}
              title={can('export', actor) ? 'Export the current view to CSV' : denyReason('export', actor)}
              style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '9px 14px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', backgroundColor: 'white', color: '#374151', boxShadow: '0 1px 2px rgba(16,24,40,0.04)' }}>
              <Download size={14} color="#64748b" /> Export
            </button>
            {/* Next to Import, because it is the same job from the other end:
                Import is "I have a list", this is "I need one".

                Still shown while it is held back, with the label saying so. A
                button that quietly disappears teaches somebody the product
                cannot do the thing; one marked "soon" tells them it is
                coming. */}
            <button className="cl-tool" onClick={() => setShowFind(true)} style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '9px 14px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', backgroundColor: 'white', color: '#374151', boxShadow: '0 1px 2px rgba(16,24,40,0.04)' }}>
              <Search size={14} color="#64748b" /> Find businesses
              {featureComingSoon('prospects') && (
                <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.04em', padding: '2px 6px', borderRadius: 999, background: '#eef2ff', color: '#3730a3' }}>SOON</span>
              )}
            </button>
            <button className="cl-tool" onClick={() => setShowImport(true)} style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '9px 14px', border: '1px solid #e2e8f0', borderRadius: '9px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', backgroundColor: 'white', color: '#374151', boxShadow: '0 1px 2px rgba(16,24,40,0.04)' }}>
              <Upload size={14} color="#64748b" /> Import
            </button>
            {/* The header's + adds a contact on a phone; two add buttons were one too many (#12). */}
            {!phone && (
              <button onClick={() => setShowModal(true)} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 16px', backgroundColor: '#17191c', color: 'white', border: 'none', borderRadius: '9px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', boxShadow: '0 1px 2px rgba(23,25,28,0.3)' }}>
                <Plus size={16} /> {words.profile ? `Add ${words.person}` : 'Add Contact'}
              </button>
            )}
          </div>
        </div>

        {/* Filter builder */}
        {showFilter && (
          <div style={{ backgroundColor: 'white', borderRadius: 18, border: '1px solid #e6e9f0', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', padding: '20px', marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em', marginBottom: 12 }}>Advanced Filters</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
              {filterRules.map((rule, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <select value={rule.field} onChange={e => updateRule(i, { field: e.target.value })} style={{ padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, outline: 'none', color: '#374151', backgroundColor: '#fff', cursor: 'pointer' }}>
                    {FILTER_FIELDS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                  </select>
                  <select value={rule.op} onChange={e => updateRule(i, { op: e.target.value })} style={{ padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, outline: 'none', color: '#374151', backgroundColor: '#fff', cursor: 'pointer' }}>
                    {FILTER_OPS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  {!['is_empty', 'is_not_empty'].includes(rule.op) && (
                    <input value={rule.value} onChange={e => updateRule(i, { value: e.target.value })} placeholder="Value..."
                      style={{ flex: 1, padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, color: '#374151', backgroundColor: '#fff', outline: 'none' }} />
                  )}
                  <button onClick={() => removeRule(i)} style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 4, display: 'flex' }}><X size={14} color="#94a3b8" /></button>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={addRule} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', border: '1px solid #d5d8dd', borderRadius: 9, backgroundColor: '#eceef1', color: '#17191c', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                <Plus size={12} /> Add Filter
              </button>
              {filterRules.length > 0 && (
                <button onClick={() => setFilterRules([])} style={{ padding: '7px 12px', border: '1px solid #fecaca', borderRadius: 9, backgroundColor: '#fef2f2', color: '#dc2626', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  Clear All
                </button>
              )}
              <span style={{ fontSize: 12, color: '#94a3b8', display: 'flex', alignItems: 'center' }}>{filtered.length} contacts match</span>
            </div>
          </div>
        )}

        {/* Email list health */}
        <div className="cl-health" data-tools={toolsOpen ? '1' : '0'} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '10px 14px', background: '#fff', border: '1px solid #e6e9f0', borderRadius: 14, marginBottom: 12, boxShadow: '0 1px 2px rgba(16,24,40,0.04)' }}>
          <ShieldCheck size={15} color={hygieneColor(hygiene)} />
          <span style={{ fontSize: 12.5, color: '#475569' }}>
            Email list health <strong style={{ color: '#17191c' }}>{hygieneHeadline(hygiene) ?? hygieneEmptyLabel(hygiene)}</strong>
            <span style={{ color: '#94a3b8' }}>
              {' '}· {hygiene.valid} valid · {hygiene.risky} risky · {hygiene.invalid} invalid · {hygiene.unchecked} unchecked
            </span>
          </span>
          {verifying ? (
            <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 700, color: '#4f46e5' }}>
              Checking {verifying.done}/{verifying.total}…
            </span>
          ) : (
            <div style={{ display: 'flex', gap: 7, marginLeft: 'auto', flexWrap: 'wrap' }}>
              <button onClick={() => void runVerification(selected.size ? contacts.filter(c => selected.has(c.id)) : filtered)}
                title={selected.size ? `Verify the ${selected.size} selected contacts` : 'Verify every address currently shown'}
                style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid #d5d8dd', borderRadius: 9, background: '#fff', color: '#17191c', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                <ShieldCheck size={12} /> Verify {selected.size ? `${selected.size} selected` : 'these addresses'}
              </button>
              <button onClick={oneClickClean} title="Delete every contact whose address cannot be delivered to"
                style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid #fecaca', borderRadius: 9, background: '#fef2f2', color: '#dc2626', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                <Trash2 size={12} /> One-click clean
              </button>
            </div>
          )}
        </div>

        <div className="cl-layout">
        <ListsSidebar
          folders={folders} total={contacts.length} activeId={activeList}
          onActivate={id => { setActiveList(id); setSelected(new Set()); setListEditing(null); }}
          canManage={can('manage_lists', actor)}
          onNew={() => setListEditing('new')}
          onStarters={lists.length ? undefined : seedStarters}
          loading={foldersLoading} error={foldersError} colorOf={listColor}
        />
        <div className="cl-main">

        {listEditing && (
          <div style={{ marginBottom: 12 }}>
            <ListEditor
              list={listEditing === 'new' ? null : listEditing}
              contacts={contacts}
              ctx={listCtx}
              onCancel={() => setListEditing(null)}
              onSave={(name, type, rules, match) => {
                if (listEditing !== 'new') {
                  setLists(updateList(listEditing.id, { name, rules, match }));
                  addNotification(`List "${name}" updated`);
                } else {
                  const l = createList({ name, type, rules, match, createdBy: actor.name });
                  setLists(loadLists());
                  setActiveList(l.id);
                  addNotification(type === 'static'
                    ? `List "${name}" made — tick contacts and use "Add to list" to fill it`
                    : `List "${name}" made`);
                }
                setListEditing(null);
              }}
            />
          </div>
        )}

        {openView && !listEditing && (
          <ListHeader
            view={openView.view} folder={openView.folder} list={openList}
            canManage={can('manage_lists', actor)} canExport={can('export', actor)}
            onSend={() => setSendFor('list')}
            onEmail={() => navigate(`/marketing?new=campaign&list=${encodeURIComponent(openView.view.id)}`)}
            onExport={() => { downloadCsv(openView.view.name, openView.view.members); addNotification(`Exported ${openView.view.members.length} contacts`); }}
            onEdit={() => openList && setListEditing(openList)}
            onDelete={async () => {
              if (!openList || !await askConfirm({ title: `Delete the list “${openList.name}”?`, message: 'The contacts in it stay in Contacts. A business workspace writing to this list would have nobody left to write to.', confirmLabel: 'Delete list', danger: true })) return;
              setLists(deleteList(openList.id));
              setActiveList(null);
              addNotification(`List "${openList.name}" deleted`, 'info');
            }}
            onOpenWorkspace={openView.folder?.kind === 'project'
              ? () => navigate(`/autopilot?project=${encodeURIComponent(openView.folder!.id.slice('project:'.length))}&tab=prospects`)
              : undefined}
            onClose={() => setActiveList(null)}
          />
        )}

        {/* Bulk action bar */}
        {selected.size > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 16px', backgroundColor: '#eceef1', borderRadius: 12, marginBottom: 12, border: '1px solid #d5d8dd', boxShadow: '0 1px 2px rgba(16,24,40,0.04)' }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: '#17191c' }}>{selected.size} selected</span>
            <button onClick={bulkTag} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid #d5d8dd', borderRadius: 9, backgroundColor: 'white', color: '#17191c', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}><Tag size={12} /> Add Tag</button>
            <select value="" onChange={e => { bulkAssign(e.target.value); e.target.value = ''; }}
              title="Assign the selected contacts to an owner"
              style={{ padding: '6px 10px', border: '1px solid #d5d8dd', borderRadius: 9, backgroundColor: 'white', color: '#17191c', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              <option value="">Assign owner…</option>
              <option value={actor.email}>Me ({actor.email})</option>
              {ownersInUse(contacts).filter(o => o !== actor.email).map(o => <option key={o} value={o}>{o}</option>)}
              <option value="__unassign">Unassign</option>
            </select>
            <select value="" onChange={e => { bulkAddToList(e.target.value); e.target.value = ''; }}
              title="Put the selected contacts on a hand-picked list"
              style={{ padding: '6px 10px', border: '1px solid #d5d8dd', borderRadius: 9, backgroundColor: 'white', color: '#17191c', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              <option value="">Add to list…</option>
              <option value="__new">+ A new list…</option>
              {lists.filter(l => l.type === 'static').map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select value="" onChange={e => { bulkMoveStage(e.target.value); e.target.value = ''; }}
              title="Move every open deal for the selected contacts into a stage"
              style={{ padding: '6px 10px', border: '1px solid #d5d8dd', borderRadius: 9, backgroundColor: 'white', color: '#17191c', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              <option value="">Move deals to stage…</option>
              {pipelines.map(p => (
                <optgroup key={p.id} label={p.name}>
                  {p.stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              ))}
            </select>
            <button onClick={() => setSendFor('selected')} data-testid="cl-send-selected" title="Hand the ticked contacts to an AI Autopilot business workspace"
              style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: 'none', borderRadius: 9, background: 'linear-gradient(135deg, #4f46e5, #7c3aed)', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              <ProtronMark size={12} /> Send to AI Autopilot
            </button>
            <button onClick={exportCSV} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid #d5d8dd', borderRadius: 9, backgroundColor: 'white', color: '#17191c', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}><Download size={12} /> Export</button>
            <button onClick={bulkDelete} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid #fecaca', borderRadius: 9, backgroundColor: '#fef2f2', color: '#dc2626', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}><Trash2 size={12} /> Delete</button>
            <button onClick={() => setSelected(new Set())} style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex' }}><X size={16} /></button>
          </div>
        )}

        {/* Table */}
        {/* Fourteen columns will not fit a phone, and a long list is longer
            than the window: the table scrolls both ways inside its own box,
            the header held at the top, so the sideways bar is always in view
            (contactLists.css, .cl-table-scroll). */}
        <div style={{ backgroundColor: 'white', borderRadius: '18px', border: '1px solid #e6e9f0', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', overflow: 'hidden' }}>
          {phone ? (
            <ul className="cl-cards" data-testid="contacts-cards" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {filtered.map((contact, i) => {
                const sc = statusColors[contact.status];
                const st = intel.get(contact.id)?.stage ?? 'Lead';
                const lm = LIFECYCLE_META[st];
                return (
                  <li key={contact.id} data-testid="contact-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 10px 12px 6px', borderBottom: i < filtered.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
                    <label style={{ display: 'grid', placeItems: 'center', width: 36, height: 40, flexShrink: 0, cursor: 'pointer' }} aria-label={`Select ${contact.name}`}>
                      <input type="checkbox" checked={selected.has(contact.id)} onChange={() => toggleSelect(contact.id)} style={{ width: 18, height: 18, cursor: 'pointer', accentColor: '#17191c' }} />
                    </label>
                    <button type="button" onClick={() => setProfileContact(contact)} aria-label={`Open ${contact.name}`}
                      style={{ flex: 1, minWidth: 0, display: 'flex', gap: 10, alignItems: 'flex-start', padding: 0, border: 'none', background: 'none', textAlign: 'left', cursor: 'pointer', color: 'inherit', font: 'inherit' }}>
                      <span style={{ width: 40, height: 40, borderRadius: '50%', background: '#17191c', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: 13, fontWeight: 600, flexShrink: 0 }}>
                        {contact.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                      </span>
                      <span style={{ minWidth: 0, flex: 1, display: 'block' }}>
                        <span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{contact.name}</span>
                        {contact.email && <span style={{ display: 'block', fontSize: 13, color: '#475569', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2 }}>{contact.email}</span>}
                        {contact.phone && <span style={{ display: 'block', fontSize: 13, color: '#475569', marginTop: 1 }}>{contact.phone}</span>}
                        {!contact.email && !contact.phone && <span style={{ display: 'block', fontSize: 13, color: '#94a3b8', marginTop: 2 }}>No email or phone</span>}
                        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                          <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: lm.bg, color: lm.color, whiteSpace: 'nowrap' }}>{st}</span>
                          <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 999, backgroundColor: sc.bg, color: sc.color }}>{contact.status.charAt(0).toUpperCase() + contact.status.slice(1)}</span>
                        </span>
                      </span>
                    </button>
                    <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                      <button type="button" onClick={() => setEditContact(contact)} aria-label={`Edit ${contact.name}`} title="Edit"
                        style={{ width: 40, height: 40, borderRadius: 10, border: '1px solid #e2e8f0', backgroundColor: 'white', cursor: 'pointer', display: 'grid', placeItems: 'center' }}><Edit2 size={16} color="#17191c" /></button>
                      <button type="button" onClick={() => void deleteOne(contact)} aria-label={`Delete ${contact.name}`} title="Delete"
                        style={{ width: 40, height: 40, borderRadius: 10, border: '1px solid #fee2e2', backgroundColor: '#fef2f2', cursor: 'pointer', display: 'grid', placeItems: 'center' }}><Trash2 size={16} color="#ef4444" /></button>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
          <div className="cl-table-scroll" data-testid="contacts-scroll">
          <table className="cl-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1180 }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e6e9f0' }}>
                <th style={{ padding: '12px 16px', textAlign: 'left', width: '40px' }}>
                  <input type="checkbox" checked={selected.size === filtered.length && filtered.length > 0} onChange={selectAll} style={{ cursor: 'pointer', accentColor: '#17191c' }} />
                </th>
                {[['name','Name'], ['email','Contact'], ['health','Health'], ['lifecycle','Stage'], ['deals','Deals'], ['dealStage','Pipeline'], ['emailHealth','Email'], ['assignedTo','Owner'], ['status','Status'], ['company','Company'], ['tags','Tags'], ['value','Value'], ['lastActivity','Last Active']].map(([field, label]) => (
                  <th key={field} onClick={() => sortHeader(field)} style={{ padding: '12px 16px', textAlign: 'left', fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                    {label}<SortIcon field={field} />
                  </th>
                ))}
                <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((contact, i) => {
                const sc = statusColors[contact.status];
                return (
                  <tr key={contact.id} data-testid="contact-row" onClick={() => setProfileContact(contact)} style={{ borderBottom: i < filtered.length - 1 ? '1px solid #f1f5f9' : 'none', transition: 'background 0.1s', cursor: 'pointer' }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'white')}>
                    <td style={{ padding: '14px 16px' }} onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={selected.has(contact.id)} onChange={() => toggleSelect(contact.id)} style={{ cursor: 'pointer', accentColor: '#17191c' }} />
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#17191c', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: '13px', fontWeight: 600, flexShrink: 0 }}>
                          {contact.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                        </div>
                        {/* A width of its own, and the second line on one line: the
                            table gave this column whatever the long email column
                            left, and a source and company wrapped a word per line
                            made every row five times taller than its contents. */}
                        <div style={{ minWidth: 190, maxWidth: 280 }}>
                          <button onClick={() => setProfileContact(contact)} style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a', letterSpacing: '-0.01em', background: 'none', border: 'none', cursor: 'pointer', padding: 0, textAlign: 'left', display: 'block' }}>
                            {contact.name}
                          </button>
                          {/* Where they came from, in words a customer can repeat to
                              the person (services/leadLists.ts `sourceOf`); the full
                              provenance on hover. */}
                          <p title={contact.customFields?.provenance || `${sourceOf(contact)}${contact.company ? ` · ${contact.company}` : ''}`}
                            style={{ fontSize: '12px', color: '#94a3b8', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><span data-testid="contact-source">{sourceOf(contact)}</span>{contact.company ? ` · ${contact.company}` : ''}</p>
                          {/* Which campaign produced this contact, resolved live
                              so a renamed one reads correctly and a deleted one
                              says so. */}
                          <AICampaignBadge campaignId={contact.customFields?.aiCampaignId} />
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div>
                        {contact.email && <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}><Mail size={12} color="#94a3b8" /><span style={{ fontSize: '13px', color: '#475569' }}>{contact.email}</span></div>}
                        {contact.phone && <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Phone size={12} color="#94a3b8" /><span style={{ fontSize: '13px', color: '#475569' }}>{contact.phone}</span></div>}
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {(() => {
                        const h = intel.get(contact.id)?.health;
                        /* Nothing has happened with them yet, so a score would be a
                           guess dressed as a number (audit E6-8). */
                        const dd = intel.get(contact.id)?.deals;
                        const nothingYet = !(contact.activities?.length) && !(dd && (dd.open || dd.won || dd.lost));
                        if (!h || nothingYet) return <span title="Not enough has happened with them to judge yet" style={{ color: '#64748b' }}>—</span>;
                        return (
                          <span title={`${h.band} — ${h.components.map(x => `${x.label} ${x.score}/${x.max}`).join(', ')}`}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ width: 30, height: 5, borderRadius: 3, background: '#eef0f3', overflow: 'hidden', display: 'inline-block' }}>
                              <span style={{ display: 'block', width: `${h.total}%`, height: '100%', background: h.color }} />
                            </span>
                            <span style={{ fontSize: 12, fontWeight: 700, color: h.color }}>{h.total}</span>
                          </span>
                        );
                      })()}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {(() => {
                        const st = intel.get(contact.id)?.stage ?? 'Lead';
                        const m = LIFECYCLE_META[st];
                        return <span style={{ fontSize: 10.5, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: m.bg, color: m.color, whiteSpace: 'nowrap' }}>{st}</span>;
                      })()}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {(() => {
                        const d = intel.get(contact.id)?.deals;
                        if (!d || (!d.open && !d.won && !d.lost)) return <span style={{ color: '#cbd5e1', fontSize: 13 }}>—</span>;
                        return (
                          <span title={`${d.open} open worth $${d.openValue.toLocaleString()} · weighted forecast $${d.weighted.toLocaleString()} · ${d.won} won, ${d.lost} lost`}>
                            <span style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
                              {d.open > 0 ? `$${d.openValue.toLocaleString()}` : '—'}
                            </span>
                            <span style={{ display: 'block', fontSize: 11, color: '#94a3b8' }}>
                              {d.open} open{d.won ? ` · ${d.won} won` : ''}{d.lost ? ` · ${d.lost} lost` : ''}
                            </span>
                          </span>
                        );
                      })()}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {(() => {
                        const stages = intel.get(contact.id)?.dealStages ?? [];
                        if (!stages.length) return <span style={{ color: '#cbd5e1', fontSize: 13 }}>—</span>;
                        return (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {stages.slice(0, 2).map(s => (
                              <span key={s} style={{ padding: '3px 9px', borderRadius: 999, fontSize: 10.5, fontWeight: 700, background: '#eef2ff', color: '#4f46e5', whiteSpace: 'nowrap' }}>{s}</span>
                            ))}
                            {stages.length > 2 && <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, alignSelf: 'center' }}>+{stages.length - 2}</span>}
                          </div>
                        );
                      })()}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {(() => {
                        const v = emailHealth.get(contact.id) ?? 'unknown';
                        const m = HEALTH_META[v];
                        const reason = contact.email
                          ? (healthFor(contact.email)?.reason || localCheck(contact.email).reason)
                          : 'This contact has no email address.';
                        return (
                          <span title={reason}
                            style={{ padding: '3px 9px', borderRadius: 999, fontSize: 10.5, fontWeight: 700, background: m.bg, color: m.color, whiteSpace: 'nowrap' }}>
                            {m.label}
                          </span>
                        );
                      })()}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {ownerOf(contact)
                        ? (
                          <span title={`Owned by ${ownerOf(contact)}`}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#475569' }}>
                            <UserCircle2 size={13} color="#94a3b8" />
                            {ownerOf(contact).split('@')[0]}
                          </span>
                        )
                        : <span style={{ fontSize: 12, color: '#cbd5e1' }}>Unassigned</span>}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: '11px', fontWeight: 600, backgroundColor: sc.bg, color: sc.color }}>
                        {contact.status.charAt(0).toUpperCase() + contact.status.slice(1)}
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px', fontSize: '13px', color: '#475569' }}>{contact.company || '—'}</td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                        {contact.tags.slice(0, 3).map(tag => (
                          <span key={tag} style={{ padding: '3px 10px', borderRadius: 999, fontSize: '11px', backgroundColor: '#f1f5f9', color: '#64748b', fontWeight: 600 }}>{tag}</span>
                        ))}
                        {contact.tags.length > 3 && <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, alignSelf: 'center' }}>+{contact.tags.length - 3}</span>}
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px', fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>
                      {contact.value > 0 ? `$${contact.value.toLocaleString()}` : '—'}
                    </td>
                    <td style={{ padding: '14px 16px', fontSize: '13px', color: '#94a3b8' }}>{/^\d{4}-\d{2}-\d{2}T/.test(String(contact.lastActivity ?? '')) ? new Date(contact.lastActivity).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : contact.lastActivity}</td>
                    <td style={{ padding: '14px 16px' }} onClick={e => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button onClick={() => setProfileContact(contact)} style={{ padding: '6px', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: 'white', cursor: 'pointer', display: 'flex' }} title="View Profile" aria-label={`Open ${contact.name}`}><Eye size={13} color="#17191c" /></button>
                        <button onClick={() => setEditContact(contact)} title="Edit" aria-label={`Edit ${contact.name}`} style={{ padding: '6px', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: 'white', cursor: 'pointer', display: 'flex' }}><Edit2 size={13} color="#17191c" /></button>
                        <button title={can('delete', actor, contact) ? 'Delete this contact' : denyReason('delete', actor, contact)}
                          aria-label={`Delete ${contact.name}`}
                          onClick={() => void deleteOne(contact)}
                          style={{ padding: '6px', borderRadius: '8px', border: '1px solid #fee2e2', backgroundColor: '#fef2f2', cursor: 'pointer', display: 'flex' }}><Trash2 size={13} color="#ef4444" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          )}
          {filtered.length === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '64px 24px' }}>
              <div style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: '#eceef1', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <Users size={28} color="#17191c" />
              </div>
              {/* An empty book is not a search that found nothing (audit E6-7):
                  the first visit said "Try adjusting your search or filters"
                  to somebody who had never searched. */}
              <p style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em' }}>{contacts.length === 0 ? 'No customers yet' : 'No contacts found'}</p>
              <p style={{ margin: '0 0 20px', fontSize: 13, color: '#64748b', maxWidth: 320 }}>
                {contacts.length === 0 ? 'Add your first one by hand, or bring in a list you already have.' : 'Nobody matches this search or filter. Clear it to see everyone.'}
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button onClick={() => setShowModal(true)} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 16px', backgroundColor: '#17191c', color: 'white', border: 'none', borderRadius: '9px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', boxShadow: '0 1px 2px rgba(23,25,28,0.3)' }}>
                  <Plus size={15} /> Add one
                </button>
                {contacts.length === 0 && (
                  <button onClick={() => setShowImport(true)} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 16px', backgroundColor: 'white', color: '#17191c', border: '1px solid #cbd5e1', borderRadius: '9px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                    Import a list
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        </div>
        </div>
      </div>

      {showFind && <FindProspects onClose={() => setShowFind(false)} onImported={() => setLists(loadLists())} />}
      {showModal && <ContactModal onClose={() => setShowModal(false)} onSave={addContact} />}
      {editContact && <ContactModal initial={editContact} onClose={() => setEditContact(null)} onSave={(updates) => { updateContact(editContact.id, updates); setEditContact(null); }} />}
      {showImport && (
        <ImportWizard
          onClose={() => setShowImport(false)}
          existingFields={customFieldDefs}
          onImport={(contacts, newFields) => {
            bulkImportContacts(contacts);
            addCustomFieldDefs(newFields);
            addNotification(`${contacts.length} contacts imported${newFields.length ? ` · ${newFields.length} new variable${newFields.length > 1 ? 's' : ''} created` : ''}`, 'success');
          }}
        />
      )}
      {showMerge && (
        <MergeWizard
          contacts={contacts} pipelines={pipelines} appointments={appointments}
          onClose={() => setShowMerge(false)}
          onNotify={(text, kind) => addNotification(text, kind)}
          onMerge={res => {
            // Write the re-pointing FIRST, then remove the duplicates, so no
            // deal or meeting is ever left pointing at a record that is gone.
            updateContact(res.merged.id, res.merged);
            for (const p of res.pipelines) {
              const before = pipelines.find(x => x.id === p.id);
              if (before !== p) updatePipeline(p.id, { stages: p.stages });
            }
            for (const a of res.appointments) {
              const before = appointments.find(x => x.id === a.id);
              if (before && before.contactId !== a.contactId) updateAppointment(a.id, { contactId: a.contactId, contactName: a.contactName });
            }
            res.removedIds.forEach(id => deleteContact(id));
            setLists(loadLists());
          }}
        />
      )}

      {sendFor && (sendFor === 'list' ? openView : selected.size > 0) && (
        <SendToWorkspace
          people={sendFor === 'list' ? openView!.view.members : contacts.filter(c => selected.has(c.id))}
          from={sendFor === 'list' ? openList ?? null : null}
          label={sendFor === 'list' ? `The list “${openView!.view.name}”` : `${selected.size} ticked`}
          createdBy={actor.name}
          onClose={() => setSendFor(null)}
          onDone={m => { setSendFor(null); setLists(loadLists()); if (sendFor === 'selected') setSelected(new Set()); addNotification(m, 'success'); }}
        />
      )}

      {showFeed && (
        <TeamFeed contacts={contacts} onClose={() => setShowFeed(false)}
          onOpenContact={c => { setShowFeed(false); setProfileContact(c); }} />
      )}

      {profileContact && <ContactProfile contact={contacts.find(c => c.id === profileContact.id) ?? profileContact} onClose={() => setProfileContact(null)} />}
    </div>
  );
}
