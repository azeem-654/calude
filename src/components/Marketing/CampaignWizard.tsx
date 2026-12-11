import { activeAccount, templateBusinessName } from '../../services/tenancy';
import { cachedMailboxes, hasSendRoute } from '../../services/mailboxStore';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useNavigate } from 'react-router-dom';
import type { Contact, Campaign, CampaignStep } from '../../types';
import {
  Mail, MessageSquare, Zap, X, Bold, Italic, Underline, Strikethrough,
  Link2, List, ListOrdered, AlignLeft, AlignCenter, AlignRight,
  Smartphone, Monitor, CheckCircle, ChevronRight, ChevronLeft,
  Sparkles, RotateCcw, Plus, Trash2, Send, Eye,
  Clock, Calendar, Users, Settings, ChevronDown, ChevronUp,
  Loader, XCircle, RefreshCw, Wand2, LayoutTemplate, PaintBucket, Type, Palette, Target, AlertTriangle, Copy, Edit3,
} from 'lucide-react';
import { loadEmailConfig, sendEmail, personalizeHtml } from '../../services/emailService';
import { enrollInSequence, campaignAsSequence } from '../../services/contactEmail';
import { sanitizeEmailHtml } from '../../services/emailHtml';
import { sendSmsNow } from '../../services/smsStore';
import PreSendCheck from './PreSendCheck';
import { findSuppression, localCheck, loadSettings as loadDeliverability } from '../../services/deliverability';
import { suppress } from '../../services/deliverability';
import EmailTemplateGallery from './EmailTemplates';
import { useApp } from '../../context/AppContext';
import { writeCampaign, rewriteEmail } from '../../services/aiWrite';
import AiCampaignSetup, { type AiSetup } from './AiCampaignSetup';
import { WizardBackdrop, WizardFlow, WizardSplit, WizardTitle } from '../shared/WizardChrome';
import { listKindOf, listMembers, loadLists, type ContactList } from '../../services/contactLists';

/* ─── Sender profile store ─── */
export interface SenderProfileRecord {
  id: string;
  name: string;
  email: string;
  replyTo: string;
  tag: string; // label like "Gmail", "Work", etc.
}

const SP_KEY = 'crm_sender_profiles';
function loadSenderProfileRecords(): SenderProfileRecord[] {
  try { return JSON.parse(localStorage.getItem(SP_KEY) || '[]'); } catch { return []; }
}
function saveSenderProfileRecords(list: SenderProfileRecord[]) {
  localStorage.setItem(SP_KEY, JSON.stringify(list));
}

/* ─── Types ─── */
type CampaignGoal = 'announce' | 'promote' | 'nurture' | 'welcome' | 'reengage' | 'custom';
/* 'manual' is a list typed into the wizard rather than a slice of the CRM. It
   exists because the only other options were four fixed segments, so somebody
   with twelve addresses on a bit of paper had no way to send to them without
   first importing them as contacts they did not want to keep. */
/* 'list' is one of the workspace's contact lists (services/contactLists.ts) —
   the same lists Contacts shows as chips and Prospecting fills. The four
   segments are statuses; a list is the group somebody actually chose. */
type AudienceSegment = 'all' | 'leads' | 'customers' | 'prospects' | 'manual' | 'list';
type ToneType = 'professional' | 'friendly' | 'urgent' | 'educational';

interface WizardStep extends CampaignStep {}

interface WizardState {
  type: Campaign['type'];
  name: string;
  description: string;
  goal: CampaignGoal | '';
  customGoal: string;
  concept: string;
  cta: string;
  tone: ToneType;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  openTracking: boolean;
  clickTracking: boolean;
  stopOnReply: boolean;
  stopOnBounce: boolean;
  sendDays: string[];
  sendHoursFrom: string;
  sendHoursTo: string;
  audience: AudienceSegment;
  /** Addresses typed or pasted straight into the wizard. */
  manualList: string;
  /** The contact list chosen when `audience` is 'list'. */
  listId: string;
  subject: string;
  previewText: string;
  emailBody: string;
  smsBody: string;
  steps: WizardStep[];
}

/**
 * How many recipients a campaign record keeps by name.
 *
 * Every campaign lives in localStorage, which is a few megabytes for the whole
 * workspace — so a 40,000-address send cannot store its list, and the panel
 * showing 500 of them is no less useful than showing 40,000 nobody will
 * scroll. `recipientCount` carries the real total, so the number is never the
 * truncated one.
 */
const RECIPIENT_CAP = 500;

/* ─── Constants ─── */
const GOALS = [
  { id: 'announce', label: 'Product Launch', icon: '🚀', desc: 'Announce a new product or feature' },
  { id: 'promote',  label: 'Promote Offer',  icon: '🎯', desc: 'Sale, discount, or limited-time deal' },
  { id: 'nurture',  label: 'Nurture Leads',  icon: '💬', desc: 'Build trust with educational content' },
  { id: 'welcome',  label: 'Welcome Users',  icon: '👋', desc: 'Onboard new signups or customers' },
  { id: 'reengage', label: 'Re-engage',      icon: '🔄', desc: 'Win back cold or inactive contacts' },
  { id: 'custom',   label: 'Custom',         icon: '✍️', desc: 'Define your own objective' },
] as const;

const WEEK_DAYS = [
  { id: 'mon', label: 'M' }, { id: 'tue', label: 'T' }, { id: 'wed', label: 'W' },
  { id: 'thu', label: 'T' }, { id: 'fri', label: 'F' }, { id: 'sat', label: 'S' }, { id: 'sun', label: 'S' },
];

/* ─── Workflow Generator ─── */
function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
}

function extractProductName(concept: string): string {
  if (!concept.trim()) return 'our solution';
  const kwPattern = /(?:called|named|about|for|introducing|launching|announcing)\s+["']?([A-Z][^\s,.:]{2,}(?:\s+[A-Z]?[^\s,.:]{2,})?)/i;
  const m = concept.match(kwPattern);
  if (m?.[1]) return m[1].trim();
  const caps = concept.match(/\b[A-Z][a-zA-Z]{2,}(?:\s+[A-Z][a-zA-Z]{2,})*/);
  if (caps?.[0]) return caps[0];
  return concept.trim().split(/\s+/).slice(0, 5).join(' ');
}

const TONE_CFG: Record<ToneType, { greet: string; sign: string }> = {
  professional: { greet: 'Dear {{firstName}},', sign: 'Best regards,' },
  friendly:     { greet: 'Hi {{firstName}},',   sign: 'Cheers,' },
  urgent:       { greet: 'Hey {{firstName}},',  sign: "Don't wait," },
  educational:  { greet: 'Hello {{firstName}},', sign: 'To your success,' },
};

function buildEmailBody(goal: string, stepIdx: number, product: string, concept: string, cta: string, tone: ToneType): string {
  const { greet, sign } = TONE_CFG[tone] || TONE_CFG.professional;
  const ctaText = cta || 'Get Started';
  const btn = `<div style="text-align:center;margin:24px 0"><a href="#" style="display:inline-block;padding:14px 32px;background:#17191c;color:white;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;">${ctaText} →</a></div>`;
  const g = goal || 'custom';

  if (stepIdx === 0) {
    const first: Record<string, string> = {
      announce: `<p>${greet}</p><p>We're thrilled to announce <strong>${product}</strong>.</p><p>${concept || "This is something we've been working on, and we can't wait to share it with you."}</p><ul><li>✅ <strong>Benefit 1</strong> — [describe key value]</li><li>✅ <strong>Benefit 2</strong> — [describe key value]</li><li>✅ <strong>Benefit 3</strong> — [describe key value]</li></ul>${btn}<p>${sign}<br/>[Your Name]</p>`,
      promote:  `<p>${greet}</p><p>We have an exclusive offer prepared just for you:</p><div style="background:#f0f1f3;padding:24px;border-radius:12px;text-align:center;margin:20px 0"><p style="font-size:26px;font-weight:800;color:#17191c;margin:0">${concept.slice(0, 70) || 'Special Offer'}</p></div><p>This is available for a <strong>limited time only</strong>. Here's what you get:</p><ul><li>[Offer detail 1]</li><li>[Offer detail 2]</li></ul>${btn}<p>${sign}<br/>[Your Name]</p>`,
      nurture:  `<p>${greet}</p><p>${concept || "Here's something that's been helping our top users succeed."}</p><p><strong>The key insight:</strong> [Your main insight or tip here]</p><p>Here's how to apply it today:</p><ol><li>[Action step 1]</li><li>[Action step 2]</li><li>[Action step 3]</li></ol>${btn}<p>${sign}<br/>[Your Name]</p>`,
      welcome:  `<p>${greet} Welcome! 🎉</p><p>${concept || "We're excited to have you on board."}</p><p>Here's your quick-start plan:</p><ul><li>📌 <strong>Right now</strong>: ${ctaText}</li><li>📌 <strong>Day 2</strong>: Get your first result</li><li>📌 <strong>Day 5</strong>: Discover advanced features</li></ul>${btn}<p>${sign}<br/>[Your Name]</p>`,
      reengage: `<p>${greet}</p><p>It's been a while, and we genuinely miss you.</p><p>${concept || "A lot has improved. Here's what's new for you."}</p><div style="background:#ecfdf5;padding:20px;border-radius:12px;text-align:center;margin:20px 0"><p style="font-size:18px;font-weight:700;color:#16a34a;margin:0">We've prepared something special for your return</p></div>${btn}<p>${sign}<br/>[Your Name]</p>`,
      custom:   `<p>${greet}</p><p>${concept || "[Write your opening message — tell them why you're reaching out and why it matters to them]"}</p><p>[Main body — your key message, value proposition, or information]</p>${btn}<p>${sign}<br/>[Your Name]</p>`,
    };
    return first[g] || first.custom;
  }

  if (stepIdx === 1) {
    return `<p>${greet}</p><p>I wanted to follow up on my message about <strong>${product}</strong>.</p><p>In case life got busy — ${concept ? concept.slice(0, 100) + '...' : '[brief summary of what you shared]'}</p><p>The reason I'm following up: this directly helps with [key challenge]. I've seen it make a real difference for [type of person/company].</p>${btn}<p>Questions? Just reply — I read every one.<br/>${sign}<br/>[Your Name]</p>`;
  }

  return `<p>${greet}</p><p>Last message from me about <strong>${product}</strong> — I promise.</p><p>${cta ? `The bottom line: <strong>${ctaText}</strong> and see the difference for yourself.` : "I don't want you to miss this."}</p><div style="background:#fef9c3;padding:16px;border-radius:10px;border-left:4px solid #f59e0b;margin:16px 0"><p style="margin:0;font-weight:600;color:#92400e">⏰ This opportunity closes soon.</p></div>${btn}<p>No hard feelings if now's not the right time. But if you've been on the fence — this is the moment.<br/>${sign}<br/>[Your Name]</p>`;
}

function generateWorkflow(type: Campaign['type'], goal: string, concept: string, cta: string, tone: ToneType): WizardStep[] {
  const g = goal || 'custom';
  const product = extractProductName(concept);
  const ctaText = cta || 'Get Started';

  if (type === 'sms') {
    return [
      { id: `step-${Date.now()}-0`, day: 0, waitUnit: 'days', subject: '', subjectB: '', abTest: false, body: `Hi {{firstName}}! ${concept.slice(0, 80) || `Check out ${product}`}. ${ctaText}: [link]. Reply STOP to opt out.`, condition: 'Always' },
      { id: `step-${Date.now()}-1`, day: 3, waitUnit: 'days', subject: '', subjectB: '', abTest: false, body: `Reminder, {{firstName}}: ${product} is still available. ${ctaText}: [link]. Reply STOP to opt out.`, condition: 'If no click' },
    ];
  }

  const subjectsByGoal: Record<string, string[]> = {
    announce:  [`Introducing ${product} 🚀`, `{{firstName}}, did you see what we launched?`, `Last chance: ${product} early access`, `One more thing, {{firstName}}`],
    promote:   [`{{firstName}}, your exclusive offer is here ⚡`, `Reminder: your offer expires tomorrow, {{firstName}}`, `⏰ Final hours — don't miss this`, `{{firstName}}, we saved your spot`],
    nurture:   [`Here's how to get better results, {{firstName}}`, `Part 2: The strategy that changes everything`, `How top performers use ${product}`, `{{firstName}}, one last insight`],
    welcome:   [`Welcome to ${product}! Here's what's next 🎉`, `Your first win with ${product}, {{firstName}}`, `The feature 90% of users miss`, `Quick check-in, {{firstName}}`],
    reengage:  [`We miss you, {{firstName}} 💌`, `{{firstName}}, a lot has changed — see what's new`, `We made something special for you`, `{{firstName}}, this is my last message`],
    custom:    [concept.slice(0, 50) || `A note for you, {{firstName}}`, `Following up, {{firstName}}`, `One last thing about ${product}`, `{{firstName}}, closing the loop`],
  };

  const subjects = subjectsByGoal[g] || subjectsByGoal.custom;
  const conditions = ['Always', 'If not opened', 'If not replied', 'If not clicked'];
  const stepCount = type === 'sequence' ? 4 : 3;
  const days = [0, 3, 7, 14];

  return Array.from({ length: stepCount }, (_, i) => ({
    id: `step-${Date.now()}-${i}`,
    day: days[i],
    waitUnit: 'days' as const,
    subject: subjects[Math.min(i, subjects.length - 1)] || `Follow-up ${i + 1}`,
    subjectB: '',
    abTest: false,
    body: buildEmailBody(g, Math.min(i, 2), product, concept, ctaText, tone),
    condition: conditions[Math.min(i, conditions.length - 1)],
  }));
}

function createStepFromCampaign(c: Campaign): WizardStep {
  return {
    id: `step-${Date.now()}-0`,
    day: 0,
    waitUnit: 'days',
    subject: c.subject || '',
    subjectB: '',
    abTest: false,
    body: c.type === 'sms' ? (c.smsBody || '') : (c.emailBody || ''),
    condition: 'Always',
  };
}

/* ─── Rich Email Editor ─── */
const CONTENT_BLOCKS = [
  { label: 'CTA Button', html: '<div style="text-align:center;margin:24px 0"><a href="#" style="display:inline-block;padding:14px 32px;background:#17191c;color:white;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;">Button Text →</a></div>' },
  { label: 'Divider',    html: '<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0" />' },
  { label: 'Highlight',  html: '<div style="background:#f0f1f3;border-left:4px solid #17191c;padding:16px 20px;border-radius:0 8px 8px 0;margin:16px 0"><p style="margin:0;color:#374151;font-weight:500">[Key message or quote]</p></div>' },
  { label: 'Image',      html: '<div style="text-align:center;margin:20px 0;padding:40px;background:#f1f5f9;border-radius:8px;border:2px dashed #e2e8f0"><p style="margin:0;color:#94a3b8;font-size:13px">📷 [Replace with your image URL]</p></div>' },
];

function RichEmailEditor({ initialValue, onChange, compact }: { initialValue: string; onChange: (html: string) => void; compact?: boolean }) {
  const { customFieldDefs } = useApp();
  const editorRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<'edit' | 'mobile' | 'desktop'>('edit');
  const [html, setHtml] = useState(initialValue);
  const [wordCount, setWordCount] = useState(0);
  const [showTemplates, setShowTemplates] = useState(false);
  const [fontSize, setFontSize] = useState('14');
  const colorRef = useRef<HTMLInputElement>(null);
  const bgColorRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    /* Sanitised: a body can be AI-written from a scraped page, and whatever a
       page says must not become script running with this session. */
    if (editorRef.current) editorRef.current.innerHTML = sanitizeEmailHtml(initialValue);
    setWordCount(stripHtml(initialValue).split(/\s+/).filter(Boolean).length);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exec = useCallback((cmd: string, val?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
    const h = editorRef.current?.innerHTML || '';
    setHtml(h); onChange(h);
    setWordCount(stripHtml(h).split(/\s+/).filter(Boolean).length);
  }, [onChange]);

  const onInput = () => {
    const h = editorRef.current?.innerHTML || '';
    setHtml(h); onChange(h);
    setWordCount(stripHtml(h).split(/\s+/).filter(Boolean).length);
  };

  const insertVar = (v: string) => {
    editorRef.current?.focus();
    document.execCommand('insertText', false, v);
    onInput();
  };

  const applyFontSize = (size: string) => {
    setFontSize(size);
    exec('fontSize', '7');
    if (editorRef.current) {
      editorRef.current.querySelectorAll('font[size="7"]').forEach(el => {
        (el as HTMLElement).removeAttribute('size');
        (el as HTMLElement).style.fontSize = size + 'px';
      });
      onInput();
    }
  };

  const applyTemplate = (templateHtml: string) => {
    if (editorRef.current) {
      editorRef.current.innerHTML = sanitizeEmailHtml(templateHtml);
      onInput();
    }
    setShowTemplates(false);
  };

  const insertBlock = (blockHtml: string) => {
    editorRef.current?.focus();
    document.execCommand('insertHTML', false, blockHtml);
    onInput();
  };

  const insertLink = () => {
    const url = prompt('Enter URL:', 'https://');
    if (url) exec('createLink', url);
  };

  const tb: React.CSSProperties = {
    width: 26, height: 26, border: '1px solid #e2e8f0', borderRadius: 5,
    backgroundColor: 'white', cursor: 'pointer', flexShrink: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#374151',
  };
  const sep = <div style={{ width: 1, height: 18, backgroundColor: '#e2e8f0', margin: '0 2px' }} />;

  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden', backgroundColor: 'white' }}>
      {/* Template picker modal */}
      {showTemplates && <EmailTemplateGallery onApply={applyTemplate} onClose={() => setShowTemplates(false)} />}

      {/* Toolbar row 1 — core formatting */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '6px 8px', borderBottom: '1px solid #f1f5f9', backgroundColor: '#fafafa', flexWrap: 'wrap' }}>
        {/* Templates button */}
        <button onClick={() => setShowTemplates(true)}
          style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '3px 9px', background: '#17191c', color: '#fff', border: 'none', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}>
          <LayoutTemplate size={11} /> Templates
        </button>
        {sep}
        <button style={tb} onClick={() => exec('bold')} title="Bold"><Bold size={11} /></button>
        <button style={tb} onClick={() => exec('italic')} title="Italic"><Italic size={11} /></button>
        <button style={tb} onClick={() => exec('underline')} title="Underline"><Underline size={11} /></button>
        <button style={tb} onClick={() => exec('strikeThrough')} title="Strikethrough"><Strikethrough size={11} /></button>
        {sep}
        {/* Font size */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 1, border: '1px solid #e2e8f0', borderRadius: 5, overflow: 'hidden', height: 26 }}>
          <Type size={10} color="#94a3b8" style={{ marginLeft: 5, flexShrink: 0 }} />
          <select value={fontSize} onChange={e => applyFontSize(e.target.value)}
            style={{ border: 'none', background: 'transparent', fontSize: 11, color: '#374151', padding: '0 4px 0 2px', outline: 'none', cursor: 'pointer', height: '100%' }}>
            {['10','12','13','14','16','18','20','24','28','32','36','48'].map(s => <option key={s} value={s}>{s}px</option>)}
          </select>
        </div>
        {sep}
        {/* Text color */}
        <div title="Text color" style={{ position: 'relative' }}>
          <button onClick={() => colorRef.current?.click()} style={{ ...tb, gap: 0, flexDirection: 'column', padding: 2 }}>
            <Palette size={11} color="#374151" />
            <div style={{ width: 14, height: 3, borderRadius: 1, background: '#ef4444', marginTop: 1 }} />
          </button>
          <input ref={colorRef} type="color" defaultValue="#ef4444"
            onChange={e => exec('foreColor', e.target.value)}
            style={{ position: 'absolute', opacity: 0, width: 0, height: 0, top: 0, left: 0, pointerEvents: 'none' }} />
        </div>
        {/* Highlight color */}
        <div title="Highlight">
          <button onClick={() => bgColorRef.current?.click()} style={{ ...tb, gap: 0, flexDirection: 'column', padding: 2 }}>
            <PaintBucket size={11} color="#374151" />
            <div style={{ width: 14, height: 3, borderRadius: 1, background: '#fde68a', marginTop: 1 }} />
          </button>
          <input ref={bgColorRef} type="color" defaultValue="#fde68a"
            onChange={e => exec('hiliteColor', e.target.value)}
            style={{ position: 'absolute', opacity: 0, width: 0, height: 0, top: 0, left: 0, pointerEvents: 'none' }} />
        </div>
        {sep}
        <button style={{ ...tb, width: 'auto', padding: '0 6px', fontSize: 10, fontWeight: 700 }} onClick={() => exec('formatBlock', 'h1')}>H1</button>
        <button style={{ ...tb, width: 'auto', padding: '0 6px', fontSize: 10, fontWeight: 700 }} onClick={() => exec('formatBlock', 'h2')}>H2</button>
        <button style={{ ...tb, width: 'auto', padding: '0 6px', fontSize: 10, fontWeight: 700 }} onClick={() => exec('formatBlock', 'h3')}>H3</button>
        <button style={{ ...tb, width: 'auto', padding: '0 6px', fontSize: 10, fontWeight: 700 }} onClick={() => exec('formatBlock', 'p')}>¶</button>
        {sep}
        <button style={tb} onClick={() => exec('insertUnorderedList')} title="Bullets"><List size={11} /></button>
        <button style={tb} onClick={() => exec('insertOrderedList')} title="Numbered"><ListOrdered size={11} /></button>
        {sep}
        <button style={tb} onClick={() => exec('justifyLeft')}><AlignLeft size={11} /></button>
        <button style={tb} onClick={() => exec('justifyCenter')}><AlignCenter size={11} /></button>
        <button style={tb} onClick={() => exec('justifyRight')}><AlignRight size={11} /></button>
        {sep}
        <button style={tb} onClick={insertLink} title="Insert link"><Link2 size={11} /></button>
        <button style={tb} onClick={() => exec('removeFormat')} title="Clear formatting"><RotateCcw size={11} /></button>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 2 }}>
          {(['edit', 'mobile', 'desktop'] as const).map(m => (
            <button key={m} onClick={() => setPreview(m)}
              style={{ ...tb, width: 'auto', padding: '0 7px', fontSize: 10, fontWeight: 600, backgroundColor: preview === m ? '#eceef1' : 'white', color: preview === m ? '#17191c' : '#64748b', border: `1px solid ${preview === m ? '#d5d8dd' : '#e2e8f0'}` }}>
              {m === 'edit' ? '✏️' : m === 'mobile' ? <Smartphone size={11} /> : <Monitor size={11} />}
            </button>
          ))}
        </div>
      </div>

      {/* Toolbar row 2 — content blocks + personalization */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', backgroundColor: '#f8fafc', borderBottom: '1px solid #f1f5f9', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, flexShrink: 0 }}>Insert:</span>
        {[
          { label: 'CTA Button', html: '<div style="text-align:center;margin:24px 0"><a href="#" style="display:inline-block;padding:14px 32px;background:#17191c;color:white;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;">Button Text →</a></div>' },
          { label: 'Divider',    html: '<hr style="border:none;border-top:2px solid #e2e8f0;margin:24px 0" />' },
          { label: 'Highlight',  html: '<div style="background:#f0f1f3;border-left:4px solid #17191c;padding:16px 20px;border-radius:0 8px 8px 0;margin:16px 0"><p style="margin:0;color:#374151;font-weight:500">[Key message or quote]</p></div>' },
          { label: 'Image',      html: '<div style="text-align:center;margin:20px 0;padding:40px;background:#f1f5f9;border-radius:8px;border:2px dashed #e2e8f0"><p style="margin:0;color:#94a3b8;font-size:13px">📷 [Replace with your image URL or paste img tag]</p></div>' },
          { label: 'Callout',    html: '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:16px 20px;margin:16px 0;display:flex;gap:12px;align-items:flex-start"><span style="font-size:20px;flex-shrink:0">⚠️</span><p style="margin:0;color:#92400e;font-size:14px">[Important note or callout text here]</p></div>' },
          { label: 'Signature',  html: '<div style="margin-top:32px;padding-top:20px;border-top:1px solid #e2e8f0"><p style="margin:0;font-size:14px;color:#374151"><strong>[Your Name]</strong><br/><span style="color:#64748b">[Title] · [Company]</span><br/><a href="mailto:[email]" style="color:#17191c">[email]</a></p></div>' },
        ].map(b => (
          <button key={b.label} onClick={() => insertBlock(b.html)}
            style={{ padding: '2px 7px', background: '#f0fdf4', color: '#15803d', border: '1px solid #bbf7d0', borderRadius: 4, fontSize: 10, cursor: 'pointer', fontWeight: 500, flexShrink: 0 }}>{b.label}</button>
        ))}
        <div style={{ width: 1, height: 14, backgroundColor: '#e2e8f0', margin: '0 2px' }} />
        <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, flexShrink: 0 }}>Variables:</span>
        {['{{firstName}}', '{{lastName}}', '{{email}}', '{{company}}', '{{phone}}', '{{jobTitle}}', '{{unsubscribe}}'].map(v => (
          <button key={v} onClick={() => insertVar(v)}
            style={{ padding: '2px 6px', background: '#eceef1', color: '#17191c', border: 'none', borderRadius: 4, fontSize: 10, cursor: 'pointer', fontFamily: 'monospace', fontWeight: 500, flexShrink: 0 }}>{v}</button>
        ))}
        {customFieldDefs.map(f => (
          <button key={f.key} onClick={() => insertVar(`{{${f.key}}}`)}
            title={f.label}
            style={{ padding: '2px 6px', background: '#f7f8f9', color: '#17191c', border: '1px solid #e4e6ea', borderRadius: 4, fontSize: 10, cursor: 'pointer', fontFamily: 'monospace', fontWeight: 500, flexShrink: 0 }}>
            {`{{${f.key}}}`}
          </button>
        ))}
        <span style={{ marginLeft: 'auto', fontSize: 10, color: '#94a3b8', flexShrink: 0 }}>{wordCount}w · ~{Math.ceil(wordCount / 200)}min</span>
      </div>

      {/* Editor or Preview */}
      {preview === 'edit' ? (
        <div ref={editorRef} contentEditable suppressContentEditableWarning onInput={onInput}
          style={{ minHeight: compact ? 180 : 260, padding: '14px 18px', outline: 'none', fontSize: 13, lineHeight: 1.7, color: '#374151', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }} />
      ) : (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '16px 12px', backgroundColor: '#f1f5f9', minHeight: compact ? 180 : 260 }}>
          <div style={{ width: preview === 'mobile' ? 340 : 560, backgroundColor: 'white', borderRadius: preview === 'mobile' ? 16 : 8, boxShadow: '0 4px 20px rgba(0,0,0,0.1)', overflow: 'hidden', border: preview === 'mobile' ? '6px solid #1e293b' : '1px solid #e2e8f0' }}>
            <div style={{ padding: preview === 'mobile' ? '14px 12px' : '24px 32px', fontSize: preview === 'mobile' ? 13 : 14, lineHeight: 1.7, color: '#374151', fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }}
              dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(html) }} />
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Toggle Switch ─── */
function ToggleSwitch({ on, onChange, label, desc }: { on: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 14px', backgroundColor: '#f8fafc', borderRadius: 8, border: '1px solid #f1f5f9' }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 500, color: '#374151' }}>{label}</div>
        {desc && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>{desc}</div>}
      </div>
      <button onClick={() => onChange(!on)} style={{ width: 38, height: 20, borderRadius: 10, border: 'none', cursor: 'pointer', backgroundColor: on ? '#17191c' : '#e2e8f0', position: 'relative', flexShrink: 0, transition: 'background 0.2s' }}>
        <div style={{ width: 14, height: 14, borderRadius: '50%', backgroundColor: 'white', position: 'absolute', top: 3, left: on ? 21 : 3, transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
      </button>
    </div>
  );
}

/* ─── Step 1: Campaign Brief ─── */
function StepBrief({ state, onChange }: { state: WizardState; onChange: (u: Partial<WizardState>) => void }) {
  /* The badges used to read "~24% open rate", "98% open rate" and "3×
     conversion" — industry folklore shown as if it were a result. They now
     say what each type is; this workspace's own measured rates are in the
     sidebar on the Review step, from its sent campaigns. */
  const types = [
    { id: 'email' as const,    icon: <Mail size={20} color="#17191c" />,          label: 'Email Campaign',   desc: 'Newsletter, announcement, or blast',     badge: 'One send',        color: '#17191c' },
    { id: 'sms' as const,      icon: <MessageSquare size={20} color="#22c55e" />, label: 'SMS Campaign',     desc: 'Flash sales, urgent alerts, outreach',   badge: 'Text messages',   color: '#22c55e' },
    { id: 'sequence' as const, icon: <Zap size={20} color="#f59e0b" />,           label: 'Email Sequence',   desc: 'Multi-step automated follow-up flow',    badge: 'Follows up for you', color: '#f59e0b' },
  ];
  const tones: { id: ToneType; label: string; desc: string; emoji: string }[] = [
    { id: 'professional', label: 'Professional', desc: 'Formal & business-appropriate', emoji: '👔' },
    { id: 'friendly',     label: 'Friendly',     desc: 'Warm, conversational tone',     emoji: '😊' },
    { id: 'urgent',       label: 'Urgent',       desc: 'High-energy, drives action',    emoji: '⚡' },
    { id: 'educational',  label: 'Educational',  desc: 'Informative & helpful',         emoji: '📚' },
  ];

  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>Campaign brief</h2>
      <p style={{ color: '#64748b', fontSize: 13, marginBottom: 22 }}>Tell us about your campaign and we'll build a personalized multi-step flow for you.</p>

      {/* Name + Type */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 14, marginBottom: 20 }}>
        <div>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Campaign name *</label>
          <input value={state.name} onChange={e => onChange({ name: e.target.value })} placeholder="e.g. Spring offer"
            style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, outline: 'none', boxSizing: 'border-box' }} />
        </div>
      </div>

      {/* Type */}
      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Campaign type *</label>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {types.map(t => (
          <button key={t.id} onClick={() => onChange({ type: t.id, steps: [] })}
            style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '12px 10px', border: `2px solid ${state.type === t.id ? t.color : '#e2e8f0'}`, borderRadius: 12, backgroundColor: state.type === t.id ? `${t.color}08` : 'white', cursor: 'pointer', textAlign: 'center', transition: 'all 0.12s' }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: `${t.color}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{t.icon}</div>
            <div style={{ fontSize: 12, fontWeight: 700, color: state.type === t.id ? t.color : '#0f172a' }}>{t.label}</div>
            <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 20, backgroundColor: `${t.color}15`, color: t.color, fontWeight: 600 }}>{t.badge}</span>
          </button>
        ))}
      </div>

      {/* Goal */}
      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Campaign goal *</label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7, marginBottom: 20 }}>
        {GOALS.map(g => (
          <button key={g.id} onClick={() => onChange({ goal: g.id as CampaignGoal, steps: [] })}
            style={{ padding: '10px 8px', border: `2px solid ${state.goal === g.id ? '#17191c' : '#e2e8f0'}`, borderRadius: 10, backgroundColor: state.goal === g.id ? '#f0f1f3' : 'white', cursor: 'pointer', textAlign: 'center', transition: 'all 0.12s' }}>
            <div style={{ fontSize: 20, marginBottom: 3 }}>{g.icon}</div>
            <div style={{ fontSize: 11, fontWeight: 600, color: state.goal === g.id ? '#17191c' : '#0f172a', marginBottom: 1 }}>{g.label}</div>
            <div style={{ fontSize: 10, color: '#94a3b8', lineHeight: 1.3 }}>{g.desc}</div>
          </button>
        ))}
      </div>

      {/* Concept + CTA */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 14, marginBottom: 20 }}>
        <div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            <Wand2 size={12} color="#17191c" /> What is this campaign about? *
          </label>
          <textarea value={state.concept} onChange={e => onChange({ concept: e.target.value, steps: [] })}
            placeholder={briefExample()}
            rows={3}
            style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, outline: 'none', resize: 'vertical', boxSizing: 'border-box', lineHeight: 1.5 }} />
          <p style={{ fontSize: 11, color: '#94a3b8', margin: '4px 0 0' }}>Be specific — the AI uses this to write personalized subject lines and email copy.</p>
        </div>
        <div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            <Target size={12} color="#17191c" /> Desired action (CTA)
          </label>
          <input value={state.cta} onChange={e => onChange({ cta: e.target.value, steps: [] })} placeholder="e.g. Start free trial, Book a demo, Claim 30% off, Download guide"
            style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, outline: 'none', boxSizing: 'border-box' }} />
        </div>
      </div>

      {/* Tone */}
      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Email tone</label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 7 }}>
        {tones.map(t => (
          <button key={t.id} onClick={() => onChange({ tone: t.id, steps: [] })}
            style={{ padding: '10px 8px', border: `2px solid ${state.tone === t.id ? '#17191c' : '#e2e8f0'}`, borderRadius: 10, backgroundColor: state.tone === t.id ? '#f0f1f3' : 'white', cursor: 'pointer', textAlign: 'center', transition: 'all 0.12s' }}>
            <div style={{ fontSize: 18, marginBottom: 3 }}>{t.emoji}</div>
            <div style={{ fontSize: 11, fontWeight: 600, color: state.tone === t.id ? '#17191c' : '#0f172a' }}>{t.label}</div>
            <div style={{ fontSize: 10, color: '#94a3b8', lineHeight: 1.3, marginTop: 1 }}>{t.desc}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ─── Step 2: the flow ───
 *
 * This step used to run a 1.8-second timer behind five rotating status
 * messages — "Analyzing your campaign brief…", "Writing tailored email copy…" —
 * and then paste in a string template. No request was made. The theatre was the
 * only part of it that resembled AI, and the copy that came out the other end
 * was full of `[describe key value]`, which is what the customer was looking at
 * when they said it did not feel like AI had made it.
 *
 * It calls the model now. The status line says the one true thing, the errors
 * are the model's own, and the template is still here — offered under its own
 * name, for a workspace with no key, rather than dressed up as generation.
 */

const CONDITION_COLORS: Record<string, { bg: string; color: string }> = {
  'Always':         { bg: '#ecfdf5', color: '#16a34a' },
  'If not opened':  { bg: '#fef3c7', color: '#d97706' },
  'If not clicked': { bg: '#fef3c7', color: '#d97706' },
  'If not replied': { bg: '#fee2e2', color: '#dc2626' },
  'If no click':    { bg: '#fee2e2', color: '#dc2626' },
  'If opened':      { bg: '#eff6ff', color: '#2563eb' },
  'If clicked':     { bg: '#eff6ff', color: '#2563eb' },
};

function StepAIWorkflow({ state, onChange, setup }: {
  state: WizardState;
  onChange: (u: Partial<WizardState>) => void;
  /** What was chosen before generation. Null when editing an old campaign. */
  setup: AiSetup | null;
}) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(() => state.steps.length === 0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  /** The model's own words when it refuses, shown rather than swallowed. */
  const [problem, setProblem] = useState('');
  /** True when the workspace has no AI key — an offer, not an error. */
  const [needsKey, setNeedsKey] = useState(false);
  /** Set when it wrote from a business profile too thin to be specific. */
  const [thin, setThin] = useState('');
  /** Which step is being rewritten, and what was asked for. */
  const [rewriting, setRewriting] = useState<string | null>(null);

  const latest = useRef({ state, onChange });
  useEffect(() => { latest.current = { state, onChange }; });
  /** Guards a reply from a run the user has already moved on from. */
  const runId = useRef(0);
  const setupRef = useRef(setup);
  useEffect(() => { setupRef.current = setup; });

  const conditionFor = (i: number) =>
    ['Always', 'If not opened', 'If not replied', 'If not clicked'][Math.min(i, 3)];

  const build = useCallback(async () => {
    const mine = ++runId.current;
    setLoading(true);
    setProblem('');
    setNeedsKey(false);
    setThin('');

    const { state: st, onChange: change } = latest.current;
    const setup = setupRef.current;
    const r = await writeCampaign({
      goal: st.goal || 'custom',
      concept: st.concept,
      cta: st.cta,
      tone: st.tone,
      channel: st.type === 'sms' ? 'sms' : 'email',
      /* What was actually asked for. It used to be hardcoded to three (four for
         a sequence), so the count on the setup screen would have been a
         question the app ignored. */
      steps: setup?.steps ?? (st.type === 'sequence' ? 4 : 3),
      portfolioId: setup?.portfolioId,
      bookingUrl: setup?.bookingUrl,
    });
    if (mine !== runId.current) return;

    setLoading(false);
    if (!r.ok) {
      setNeedsKey(r.needsKey);
      setProblem(r.error);
      return;
    }
    setThin(r.thin);
    change({
      steps: r.steps.map((w, i) => ({
        id: `step-${Date.now()}-${i}`,
        day: w.day,
        waitUnit: 'days' as const,
        subject: w.subject,
        subjectB: '',
        abTest: false,
        body: w.body,
        condition: conditionFor(i),
        /* Carried on the step so the timeline can say what each email is for.
           Not sent — it is a note to the person editing. */
        purpose: w.purpose,
        preheader: w.preheader,
      })),
    });
    setExpandedId(null);
  }, []);

  /** The old string template, offered honestly as one. */
  const useTemplate = () => {
    const { state: st, onChange: change } = latest.current;
    change({ steps: generateWorkflow(st.type, st.goal, st.concept, st.cta, st.tone) });
    setProblem('');
    setNeedsKey(false);
    setLoading(false);
  };

  useEffect(() => {
    if (latest.current.state.steps.length === 0) void build();
    else setLoading(false);
  }, [build]);

  const regenerate = () => { onChange({ steps: [] }); void build(); };

  /** Change one email rather than throwing the whole flow away. */
  const rewriteStep = async (step: WizardStep, instruction: string) => {
    setRewriting(step.id);
    const r = await rewriteEmail(step.subject, step.body, instruction);
    setRewriting(null);
    if (!r.ok) { setProblem(r.error); setNeedsKey(r.needsKey); return; }
    const { state: st, onChange: change } = latest.current;
    change({ steps: st.steps.map(x => x.id === step.id ? { ...x, subject: r.subject || x.subject, body: r.body } : x) });
  };

  const updateStep = (id: string, updates: Partial<WizardStep>) =>
    onChange({ steps: state.steps.map(s => s.id === id ? { ...s, ...updates } : s) });

  const removeStep = (id: string) => {
    const next = state.steps.filter(s => s.id !== id);
    onChange({ steps: next });
    if (expandedId === id) setExpandedId(next[0]?.id ?? null);
  };

  const addStep = () => {
    const last = state.steps[state.steps.length - 1];
    const product = extractProductName(state.concept);
    const ns: WizardStep = {
      id: `step-${Date.now()}`,
      day: (last?.day || 0) + 7,
      waitUnit: 'days',
      subject: `Following up, {{firstName}} — about ${product}`,
      subjectB: '',
      abTest: false,
      body: buildEmailBody(state.goal, 3, product, state.concept, state.cta, state.tone),
      condition: 'If not replied',
    };
    onChange({ steps: [...state.steps, ns] });
    setExpandedId(ns.id);
  };

  const isSMS = state.type === 'sms';
  const totalDays = state.steps.length > 0 ? state.steps[state.steps.length - 1].day : 0;

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 20px', textAlign: 'center' }}>
        <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#17191c', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 24, boxShadow: '0 0 30px rgba(23,25,28,0.3)' }}>
          <Loader size={26} color="white" className="spin" />
        </div>
        <h3 style={{ fontSize: 18, fontWeight: 700, color: '#0f172a', marginBottom: 8 }}>Writing your campaign</h3>
        {/* One line, and it is true. The five rotating status messages that used
            to be here described stages that never happened. */}
        <p style={{ fontSize: 13, color: '#64748b', marginBottom: 4 }}>
          Asking the AI to write {state.type === 'sequence' ? 'four' : 'three'} {isSMS ? 'messages' : 'emails'} from your brief. This takes a few seconds.
        </p>
        {state.concept.trim() && (
          <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 12, maxWidth: 420, lineHeight: 1.55 }}>
            From: <em>"{state.concept.slice(0, 90)}{state.concept.length > 90 ? '…' : ''}"</em>
          </p>
        )}
      </div>
    );
  }

  /* ── It could not write ──
     Two different situations and they need different offers: no key at all is
     something to go and connect, and everything else is the model's own
     complaint. Both leave the template as a way forward, named as a template.
     The key is the operator's, so the heading does not say one is missing —
     it contradicted the server's own "you do not need a key of your own". */
  if (problem && state.steps.length === 0) {
    return (
      <div style={{ padding: '32px 20px', maxWidth: 520, margin: '0 auto', textAlign: 'center' }}>
        <div style={{ width: 52, height: 52, borderRadius: '50%', background: needsKey ? '#fff7ed' : '#fef2f2', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
          <XCircle size={24} color={needsKey ? '#c2410c' : '#dc2626'} />
        </div>
        <h3 style={{ fontSize: 17, fontWeight: 700, color: '#0f172a', marginBottom: 8 }}>
          {needsKey ? 'Writing is unavailable right now' : 'The AI could not write this'}
        </h3>
        <p style={{ fontSize: 13, color: '#64748b', lineHeight: 1.6, marginBottom: 22 }}>{problem}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button onClick={() => void build()}
            style={{ padding: '10px 18px', border: '1px solid #e2e8f0', borderRadius: 9, background: 'white', color: '#17191c', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
            Try again
          </button>
          <button onClick={useTemplate}
            style={{ padding: '10px 18px', border: '1px solid #e2e8f0', borderRadius: 9, background: 'white', color: '#64748b', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            Start from a template instead
          </button>
        </div>
        <p style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 14, lineHeight: 1.5 }}>
          The template is a skeleton with gaps for you to fill in — it is not written for your business.
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>Your campaign</h2>
          <p style={{ color: '#64748b', fontSize: 13 }}>Written from your brief. Read it before it goes anywhere — it is a first draft, not a finished one.</p>
        </div>
        <button onClick={regenerate}
          style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 13px', border: '1px solid #e2e8f0', borderRadius: 8, backgroundColor: 'white', cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#17191c', flexShrink: 0 }}>
          <RefreshCw size={12} /> Regenerate
        </button>
      </div>

      {/* Summary bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', backgroundColor: '#f0f1f3', borderRadius: 10, border: '1px solid #eceef1', marginBottom: 18, flexWrap: 'wrap' }}>
        <Sparkles size={13} color="#17191c" />
        <span style={{ fontSize: 12, fontWeight: 700, color: '#17191c' }}>{state.steps.length} {isSMS ? 'message' : 'email'}{state.steps.length !== 1 ? 's' : ''}</span>
        {!isSMS && <><span style={{ fontSize: 11, color: '#3b3f45' }}>·</span><span style={{ fontSize: 12, color: '#3b3f45' }}>Spans {totalDays} days</span></>}
        {state.stopOnReply && <><span style={{ fontSize: 11, color: '#3b3f45' }}>·</span><span style={{ fontSize: 12, color: '#3b3f45' }}>Stops on reply</span></>}
        <span style={{ fontSize: 11, color: '#3b3f45' }}>·</span>
        <span style={{ fontSize: 11, color: '#3b3f45', padding: '1px 7px', backgroundColor: '#eceef1', borderRadius: 20, fontWeight: 600 }}>First draft · read before launch</span>
      </div>

      {/* Written, but from a profile with almost nothing in it. Said plainly:
          the copy will be generic and that is why, not the model's fault. */}
      {thin && (
        <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', padding: '11px 13px', marginBottom: 16, backgroundColor: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10 }}>
          <AlertTriangle size={15} color="#c2410c" style={{ flexShrink: 0, marginTop: 1 }} />
          <p style={{ margin: 0, fontSize: 12.5, color: '#7c2d12', lineHeight: 1.55 }}>{thin}</p>
        </div>
      )}

      {/* A failure after there is already a draft — usually a rewrite that did
          not come back. It must not wipe what is on screen. */}
      {problem && state.steps.length > 0 && (
        <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', padding: '11px 13px', marginBottom: 16, backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10 }}>
          <XCircle size={15} color="#dc2626" style={{ flexShrink: 0, marginTop: 1 }} />
          <p style={{ margin: 0, fontSize: 12.5, color: '#7f1d1d', lineHeight: 1.55, flex: 1 }}>{problem}</p>
          <button onClick={() => setProblem('')} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#7f1d1d', padding: 0, display: 'flex' }} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      {/* Step timeline */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {state.steps.map((step, idx) => {
          const isFirst = idx === 0;
          const isExpanded = expandedId === step.id;
          const cc = CONDITION_COLORS[step.condition] || CONDITION_COLORS['Always'];
          const preview = isSMS ? step.body.slice(0, 100) : stripHtml(step.body);

          return (
            <div key={step.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              {/* Timeline */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 32, flexShrink: 0, paddingTop: 6 }}>
                <div style={{ width: 28, height: 28, borderRadius: '50%', backgroundColor: isFirst ? '#17191c' : '#f1f5f9', border: isFirst ? 'none' : '2px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1, flexShrink: 0 }}>
                  {isFirst ? (isSMS ? <MessageSquare size={12} color="white" /> : <Mail size={12} color="white" />) : <span style={{ fontSize: 10, fontWeight: 700, color: '#64748b' }}>{idx + 1}</span>}
                </div>
                {idx < state.steps.length - 1 && <div style={{ width: 2, flex: 1, minHeight: 20, backgroundColor: '#e2e8f0', marginTop: 2 }} />}
              </div>

              {/* Card */}
              <div style={{ flex: 1, border: `1px solid ${isExpanded ? '#d5d8dd' : '#e2e8f0'}`, borderRadius: 10, overflow: 'hidden', marginBottom: 10, backgroundColor: 'white', boxShadow: isExpanded ? '0 0 0 3px #eceef140' : 'none', transition: 'all 0.15s' }}>
                {/* Header row */}
                <div onClick={() => setExpandedId(isExpanded ? null : step.id)}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', cursor: 'pointer', backgroundColor: isExpanded ? '#f7f8f9' : 'white' }}>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 6, backgroundColor: isFirst ? '#17191c' : '#f1f5f9', color: isFirst ? 'white' : '#64748b', fontWeight: 700 }}>
                      {isFirst ? 'Day 0' : `Day ${step.day}`}
                    </span>
                    <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 6, fontWeight: 600, backgroundColor: cc.bg, color: cc.color }}>{step.condition}</span>
                    {step.abTest && <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 6, fontWeight: 600, backgroundColor: '#fef3c7', color: '#d97706' }}>A/B</span>}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {!isSMS && <div style={{ fontSize: 12, fontWeight: 600, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{step.subject || '(No subject)'}</div>}
                    <div style={{ fontSize: 11, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: isSMS ? 0 : 1 }}>{preview || '(Empty body)'}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    {state.steps.length > 1 && (
                      <button onClick={e => { e.stopPropagation(); removeStep(step.id); }}
                        style={{ width: 24, height: 24, border: 'none', background: 'none', cursor: 'pointer', color: '#94a3b8', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Trash2 size={12} />
                      </button>
                    )}
                    {isExpanded ? <ChevronUp size={14} color="#94a3b8" /> : <ChevronDown size={14} color="#94a3b8" />}
                  </div>
                </div>

                {/* Expanded editor */}
                {isExpanded && (
                  <div style={{ padding: '14px 14px 16px', borderTop: '1px solid #f1f5f9', backgroundColor: '#fafafa' }}>
                    {/* Why this email exists, in the model's own words. It is a
                        note to whoever is editing, never sent. */}
                    {step.purpose && (
                      <p style={{ margin: '0 0 12px', fontSize: 11.5, color: '#64748b', lineHeight: 1.55, fontStyle: 'italic' }}>
                        {step.purpose}
                      </p>
                    )}

                    {/* Changing one email rather than regenerating the flow.
                        Regenerating throws away every edit made so far, which is
                        why nobody presses it twice. */}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: '#64748b' }}>Ask the AI to</span>
                      {['make it shorter', 'make it warmer', 'make it more direct', 'write a different subject line'].map(what => (
                        <button key={what} disabled={rewriting === step.id}
                          onClick={() => void rewriteStep(step, what)}
                          style={{
                            padding: '4px 10px', border: '1px solid #e2e8f0', borderRadius: 999,
                            background: 'white', color: '#17191c', fontSize: 11, fontWeight: 600,
                            cursor: rewriting === step.id ? 'default' : 'pointer',
                            opacity: rewriting === step.id ? 0.5 : 1, fontFamily: 'inherit',
                          }}>
                          {what}
                        </button>
                      ))}
                      {rewriting === step.id && <Loader size={12} className="spin" color="#64748b" />}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: !isFirst ? '90px 1fr' : '1fr', gap: 8, marginBottom: 12 }}>
                      {!isFirst && (
                        <div>
                          <label style={{ display: 'block', fontSize: 11, color: '#64748b', marginBottom: 3, fontWeight: 500 }}>Send after</label>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <input type="number" min={1} value={step.day} onChange={e => updateStep(step.id, { day: parseInt(e.target.value) || 1 })}
                              style={{ width: '100%', padding: '6px 8px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 12, outline: 'none', boxSizing: 'border-box' }} />
                            <span style={{ fontSize: 11, color: '#94a3b8', flexShrink: 0 }}>days</span>
                          </div>
                        </div>
                      )}
                      {!isFirst && (
                        <div>
                          <label style={{ display: 'block', fontSize: 11, color: '#64748b', marginBottom: 3, fontWeight: 500 }}>Send condition</label>
                          <select value={step.condition} onChange={e => updateStep(step.id, { condition: e.target.value })}
                            style={{ width: '100%', padding: '6px 8px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 12, outline: 'none', backgroundColor: 'white', color: '#374151', cursor: 'pointer' }}>
                            {['Always', 'If not opened', 'If not clicked', 'If not replied', 'If opened', 'If clicked'].map(c => <option key={c}>{c}</option>)}
                          </select>
                        </div>
                      )}
                    </div>

                    {!isSMS && (
                      <div style={{ marginBottom: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: '#374151' }}>Subject line</label>
                          <button onClick={() => updateStep(step.id, { abTest: !step.abTest })}
                            style={{ display: 'flex', alignItems: 'center', gap: 3, padding: '2px 7px', border: `1px solid ${step.abTest ? '#f59e0b' : '#e2e8f0'}`, borderRadius: 5, backgroundColor: step.abTest ? '#fef3c7' : 'white', color: step.abTest ? '#d97706' : '#64748b', fontSize: 10, fontWeight: 600, cursor: 'pointer' }}>
                            A/B Test
                          </button>
                        </div>
                        <input value={step.subject} onChange={e => updateStep(step.id, { subject: e.target.value })} placeholder="Subject line..."
                          style={{ width: '100%', padding: '7px 9px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 12, outline: 'none', boxSizing: 'border-box', marginBottom: step.abTest ? 5 : 0 }} />
                        {/* The line an inbox shows after the subject. It is the
                            second most-read thing in an email and the wizard had
                            no field for it, so every send used whatever happened
                            to be the first words of the body. */}
                        <input value={step.preheader ?? ''} onChange={e => updateStep(step.id, { preheader: e.target.value })}
                          placeholder="Preview text — the line shown after the subject"
                          style={{ width: '100%', padding: '7px 9px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 12, outline: 'none', boxSizing: 'border-box', marginTop: 5, color: '#475569' }} />
                        {step.abTest && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 10, padding: '1px 6px', backgroundColor: '#fef3c7', color: '#d97706', borderRadius: 10, fontWeight: 700, flexShrink: 0 }}>B</span>
                            <input value={step.subjectB || ''} onChange={e => updateStep(step.id, { subjectB: e.target.value })} placeholder="Variant B subject..."
                              style={{ flex: 1, padding: '7px 9px', border: '1px solid #fde68a', borderRadius: 7, fontSize: 12, outline: 'none' }} />
                          </div>
                        )}
                      </div>
                    )}

                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 6 }}>{isSMS ? 'SMS message' : 'Email body'}</label>
                    {isSMS ? (
                      <div>
                        <textarea value={step.body} onChange={e => updateStep(step.id, { body: e.target.value })} rows={4}
                          style={{ width: '100%', padding: '9px 11px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, outline: 'none', resize: 'vertical', boxSizing: 'border-box', lineHeight: 1.6 }} />
                        <span style={{ fontSize: 11, color: step.body.length > 160 ? '#dc2626' : '#94a3b8' }}>{step.body.length}/160</span>
                      </div>
                    ) : (
                      <RichEmailEditor compact initialValue={step.body} onChange={html => updateStep(step.id, { body: html })} />
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <button onClick={addStep}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, width: '100%', padding: '11px 16px', border: '2px dashed #d5d8dd', borderRadius: 10, backgroundColor: '#f7f8f9', cursor: 'pointer', color: '#17191c', fontSize: 13, fontWeight: 600, marginTop: 4 }}>
        <Plus size={14} /> Add follow-up step
      </button>
    </div>
  );
}

/* ─── Step 3: Sender & Settings ─── */
/* ─── Sender profiles (read from Settings configs) ─── */
interface SenderProfile {
  id: string;
  name: string;
  email: string;
  replyTo: string;
  provider: string;
  providerIcon: string;
}

function getSenderProfiles(): SenderProfile[] {
  const profiles: SenderProfile[] = [];
  const seen = new Set<string>();

  /*
   * Every mailbox the workspace has connected, not just one.
   *
   * This read a single `crm_smtp` blob out of the browser, so a workspace with
   * a support address and a sales address could only ever pick one of them to
   * send a campaign from — the other was invisible here even after it had been
   * connected and validated. The list comes from the server's mailboxes now,
   * through the cache, which is also why no password is involved in drawing a
   * dropdown.
   */
  const guess = (host: string): { provider: string; icon: string } =>
    host.includes('outlook') || host.includes('office365') ? { provider: 'Outlook', icon: '💼' }
    : host.includes('mailgun') ? { provider: 'Mailgun', icon: '🔫' }
    : host.includes('sendgrid') ? { provider: 'SendGrid', icon: '⚡' }
    : host.includes('resend') ? { provider: 'Resend', icon: '✳️' }
    : host.includes('zoho') ? { provider: 'Zoho Mail', icon: '🟡' }
    : host.includes('brevo') || host.includes('sendinblue') ? { provider: 'Brevo', icon: '🅱️' }
    : host.includes('amazonaws') ? { provider: 'AWS SES', icon: '☁️' }
    : { provider: 'SMTP', icon: '🏠' };

  for (const mb of cachedMailboxes()) {
    const email = mb.fromEmail;
    if (!hasSendRoute(mb) || !email || seen.has(email)) continue;
    seen.add(email);
    const g = guess((mb.smtpHost || mb.provider || '').toLowerCase());
    profiles.push({
      id: mb.id,
      /* The customer's own label wins — "Support" is more use in a dropdown
         than the local part of an address. */
      name: mb.label || mb.fromName || email.split('@')[0],
      email,
      replyTo: email,
      provider: g.provider + (mb.isPrimary ? ' · primary' : ''),
      providerIcon: g.icon,
    });
  }

  try {
    const ep = JSON.parse(localStorage.getItem('crm_email_provider') || 'null');
    if (ep && ep.provider !== 'none' && ep.fromEmail && !seen.has(ep.fromEmail)) {
      seen.add(ep.fromEmail);
      profiles.push({
        id: `ep-${ep.provider}`,
        name: ep.fromName || ep.fromEmail.split('@')[0],
        email: ep.fromEmail,
        replyTo: ep.fromEmail,
        provider: ep.provider === 'resend' ? 'Resend' : ep.provider === 'mailtrap' ? 'Mailtrap' : ep.provider,
        providerIcon: ep.provider === 'resend' ? '📨' : ep.provider === 'mailtrap' ? '🪤' : '📮',
      });
    }
  } catch { /* ignore */ }

  try {
    const ac = JSON.parse(localStorage.getItem('crm_email_apps') || 'null');
    if (ac?.activecampaign?.apiKey && ac?.activecampaign?.apiUrl) {
      const email = `noreply@${new URL(ac.activecampaign.apiUrl).hostname.replace(/^[^.]+\./, '')}`;
      if (!seen.has(email)) {
        seen.add(email);
        profiles.push({
          id: 'activecampaign',
          name: 'ActiveCampaign',
          email,
          replyTo: email,
          provider: 'ActiveCampaign',
          providerIcon: '🔵',
        });
      }
    }
  } catch { /* ignore */ }

  return profiles;
}

/* ─── Step 3: Sender & Settings ─── */
function StepSenderSettings({ state, onChange }: { state: WizardState; onChange: (u: Partial<WizardState>) => void }) {
  const navigate = useNavigate();
  const [customProfiles, setCustomProfiles] = React.useState<SenderProfileRecord[]>(loadSenderProfileRecords);
  const [showAddForm, setShowAddForm] = React.useState(false);
  const [newProfile, setNewProfile] = React.useState({ name: '', email: '', replyTo: '', tag: '' });
  const [addError, setAddError] = React.useState('');
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  // Merge profiles from settings + manually added ones
  const settingsProfiles = getSenderProfiles();
  const customAsSenderProfiles: SenderProfile[] = customProfiles.map(r => ({
    id: r.id, name: r.name, email: r.email, replyTo: r.replyTo,
    provider: r.tag || 'Custom', providerIcon: '✉️',
  }));
  const profiles: SenderProfile[] = [...settingsProfiles, ...customAsSenderProfiles];
  const selectedProfile = profiles.find(p => p.email === state.fromEmail) ?? null;

  /**
   * Does the mail server own this "from" address?
   *
   * Nearly every mail host refuses to send as an address other than the one
   * that logged in — Postfix calls it reject_sender_login_mismatch — and the
   * rejection comes back as `553 5.7.1 … Sender address rejected: not owned by
   * user`, which names two addresses and explains neither. It arrives at the
   * end, after the campaign is written, from a screen that says nothing about
   * sender addresses; people reasonably spend an hour re-entering a password
   * that was never wrong.
   *
   * The mismatch is visible here, before any of that, so it is said here.
   * A warning rather than a block: aliases and permitted senders are real, the
   * app cannot know which the provider has granted, and refusing a setup that
   * works would be worse than mentioning one that might not.
   */
  const senderLogin = (() => {
    if (!state.fromEmail) return '';
    const mb = cachedMailboxes().find(m => m.fromEmail === state.fromEmail);
    const user = mb?.smtpUsername?.trim() ?? '';
    /* Only a real address is worth comparing. Plenty of hosts use a short
       login name, and "support" vs "support@wildwestcorp.com" is not the
       mismatch this is looking for. */
    if (!user.includes('@')) return '';
    return user.toLowerCase() === state.fromEmail.toLowerCase() ? '' : user;
  })();

  const selectProfile = (p: SenderProfile) => {
    onChange({ fromName: p.name, fromEmail: p.email, replyTo: state.replyTo || p.replyTo });
  };

  // Auto-select first profile on mount if nothing is selected yet
  React.useEffect(() => {
    if (profiles.length > 0 && !state.fromEmail) {
      const first = profiles[0];
      onChange({ fromName: first.name, fromEmail: first.email, replyTo: first.replyTo });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddProfile = () => {
    setAddError('');
    if (!newProfile.name.trim()) { setAddError('Display name is required.'); return; }
    if (!newProfile.email.trim() || !newProfile.email.includes('@')) { setAddError('Valid email address is required.'); return; }
    const record: SenderProfileRecord = {
      id: `sp-${Date.now()}`,
      name: newProfile.name.trim(),
      email: newProfile.email.trim().toLowerCase(),
      replyTo: newProfile.replyTo.trim(),
      tag: newProfile.tag.trim() || 'Custom',
    };
    const updated = [...customProfiles, record];
    saveSenderProfileRecords(updated);
    setCustomProfiles(updated);
    setNewProfile({ name: '', email: '', replyTo: '', tag: '' });
    setShowAddForm(false);
    // Auto-select the newly added profile
    onChange({ fromName: record.name, fromEmail: record.email, replyTo: record.replyTo });
  };

  const handleDeleteCustom = (id: string) => {
    const updated = customProfiles.filter(r => r.id !== id);
    saveSenderProfileRecords(updated);
    setCustomProfiles(updated);
    setDeletingId(null);
    // Deselect if deleted profile was active
    const deleted = customProfiles.find(r => r.id === id);
    if (deleted && state.fromEmail === deleted.email) onChange({ fromName: '', fromEmail: '', replyTo: '' });
  };

  const toggleDay = (day: string) => {
    const days = state.sendDays.includes(day) ? state.sendDays.filter(d => d !== day) : [...state.sendDays, day];
    onChange({ sendDays: days });
  };

  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>Sender & settings</h2>
      <p style={{ color: '#64748b', fontSize: 13, marginBottom: 20 }}>Choose who this campaign comes from and configure sending behavior.</p>

      {/* Sender profile picker */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={13} color="#17191c" />
            <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Your email</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={() => { setShowAddForm(v => !v); setAddError(''); }}
              style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#17191c', fontWeight: 600, background: '#f0f1f3', border: '1px solid #e4e6ea', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
              <Plus size={11} /> Add profile
            </button>
            <button
              onClick={() => { navigate('/settings?tab=email-sms'); }}
              style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#17191c', fontWeight: 600, background: 'none', border: '1px solid #e4e6ea', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
              <Settings size={11} /> Settings
            </button>
          </div>
        </div>

        {/* Inline add profile form */}
        {showAddForm && (
          <div style={{ padding: '16px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', marginBottom: 12 }}>Add your email</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 4 }}>Display name *</label>
                <input
                  value={newProfile.name} onChange={e => setNewProfile(p => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. John Smith"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 4 }}>Email address *</label>
                <input
                  value={newProfile.email} onChange={e => setNewProfile(p => ({ ...p, email: e.target.value }))}
                  placeholder="e.g. john@company.com" type="email"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 4 }}>Reply-to <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span></label>
                <input
                  value={newProfile.replyTo} onChange={e => setNewProfile(p => ({ ...p, replyTo: e.target.value }))}
                  placeholder="same as above" type="email"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 4 }}>Label <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span></label>
                <input
                  value={newProfile.tag} onChange={e => setNewProfile(p => ({ ...p, tag: e.target.value }))}
                  placeholder="e.g. Work, Newsletter, Sales"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
            </div>
            {addError && <div style={{ fontSize: 12, color: '#dc2626', marginBottom: 8 }}>{addError}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={handleAddProfile}
                style={{ padding: '8px 16px', background: '#17191c', color: '#fff', border: 'none', borderRadius: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Save Profile
              </button>
              <button onClick={() => { setShowAddForm(false); setAddError(''); setNewProfile({ name: '', email: '', replyTo: '', tag: '' }); }}
                style={{ padding: '8px 14px', background: '#fff', color: '#64748b', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {profiles.length === 0 && !showAddForm ? (
          /* Empty — no authenticated senders configured */
          <div style={{ padding: '28px 20px', background: '#fafafa', border: '2px dashed #e2e8f0', borderRadius: 12, textAlign: 'center' }}>
            <div style={{ fontSize: 38, marginBottom: 10 }}>📭</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', marginBottom: 6 }}>Your email is not connected yet</div>
            <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 16px', lineHeight: 1.6 }}>
              Add it here, or connect it in <strong>Settings → Email &amp; SMS</strong>.
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
              <button
                onClick={() => setShowAddForm(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 20px', background: '#17191c', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                <Plus size={14} /> Add your email
              </button>
              <button
                onClick={() => { navigate('/settings?tab=email-sms'); }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 18px', background: '#fff', color: '#374151', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                Go to Settings
              </button>
            </div>
          </div>
        ) : profiles.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {profiles.map(p => {
              const isSelected = selectedProfile?.id === p.id;
              const isCustom = customProfiles.some(r => r.id === p.id);
              const isConfirmingDelete = deletingId === p.id;
              return (
                <div key={p.id} style={{ position: 'relative' }}>
                  <button
                    onClick={() => selectProfile(p)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px',
                      width: '100%', border: `2px solid ${isSelected ? '#17191c' : '#e2e8f0'}`,
                      borderRadius: 12, background: isSelected ? '#f0f1f3' : '#fff',
                      cursor: 'pointer', textAlign: 'left', transition: 'all 0.12s',
                    }}
                  >
                    <div style={{
                      width: 44, height: 44, borderRadius: 12, flexShrink: 0,
                      background: isSelected ? '#eceef1' : '#f1f5f9',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
                    }}>
                      {p.providerIcon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{p.name}</span>
                        {isCustom ? (
                          <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, fontWeight: 700, background: '#fef3c7', color: '#92400e' }}>{p.provider}</span>
                        ) : (
                          <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, fontWeight: 700, background: '#ecfdf5', color: '#16a34a', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <CheckCircle size={10} /> Verified
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.email}</div>
                      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>via {p.provider}</div>
                    </div>
                    <div style={{
                      width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
                      border: `2px solid ${isSelected ? '#17191c' : '#cbd5e1'}`,
                      background: isSelected ? '#17191c' : '#fff',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      {isSelected && <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#fff' }} />}
                    </div>
                  </button>
                  {isCustom && (
                    <div style={{ position: 'absolute', top: 10, right: 48, display: 'flex', gap: 4 }}>
                      {isConfirmingDelete ? (
                        <>
                          <button onClick={() => handleDeleteCustom(p.id)}
                            style={{ fontSize: 10, padding: '2px 8px', background: '#dc2626', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer', fontWeight: 700 }}>Delete</button>
                          <button onClick={() => setDeletingId(null)}
                            style={{ fontSize: 10, padding: '2px 8px', background: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: 5, cursor: 'pointer' }}>Cancel</button>
                        </>
                      ) : (
                        <button onClick={e => { e.stopPropagation(); setDeletingId(p.id); }}
                          style={{ fontSize: 10, padding: '2px 8px', background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: 5, cursor: 'pointer', fontWeight: 600 }}>
                          <Trash2 size={10} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {selectedProfile && (
              <div style={{ marginTop: 4 }}>
                <div style={{ padding: '10px 14px', background: '#f0fdf4', borderRadius: 8, border: '1px solid #bbf7d0', marginBottom: 12, fontSize: 12, color: '#166534' }}>
                  ✅ Sending as <strong>{selectedProfile.name}</strong> &lt;{selectedProfile.email}&gt; via {selectedProfile.provider}
                </div>

                {senderLogin && (
                  <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', padding: '11px 13px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, marginBottom: 12 }}>
                    <AlertTriangle size={15} color="#b45309" style={{ flexShrink: 0, marginTop: 1 }} />
                    <div>
                      <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: '#92400e' }}>
                        This mailbox signs in as a different address
                      </p>
                      <p style={{ margin: 0, fontSize: 11.5, color: '#78350f', lineHeight: 1.6 }}>
                        It logs in as <strong>{senderLogin}</strong> but would send as <strong>{selectedProfile.email}</strong>.
                        Most mail servers refuse that and reply <em>“sender address rejected: not owned by user”</em>.
                        If your provider has not granted this alias, send as the login address and put the other one in reply-to.
                      </p>
                    </div>
                  </div>
                )}
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 5 }}>Reply-to email <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span></label>
                <div style={{ position: 'relative' }}>
                  <input
                    value={state.replyTo}
                    onChange={e => onChange({ replyTo: e.target.value })}
                    placeholder={`defaults to ${selectedProfile.email}`}
                    style={{ width: '100%', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
                <p style={{ fontSize: 11, color: '#94a3b8', margin: '4px 0 0' }}>Replies go here. Leave blank to use the sender address above.</p>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Tracking */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <Eye size={13} color="#17191c" />
          <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Tracking & behavior</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <ToggleSwitch on={state.openTracking} onChange={v => onChange({ openTracking: v })} label="Open tracking" desc="Track when recipients open your emails" />
          <ToggleSwitch on={state.clickTracking} onChange={v => onChange({ clickTracking: v })} label="Click tracking" desc="Track link clicks inside your emails" />
          <ToggleSwitch on={state.stopOnReply} onChange={v => onChange({ stopOnReply: v })} label="Stop on reply" desc="Remove contact from sequence when they reply" />
          <ToggleSwitch on={state.stopOnBounce} onChange={v => onChange({ stopOnBounce: v })} label="Stop on bounce" desc="Remove contact when their email bounces" />
        </div>
      </div>

      {/* Send window */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <Clock size={13} color="#17191c" />
          <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Send window</span>
        </div>
        <p style={{ fontSize: 12, color: '#94a3b8', marginBottom: 10 }}>Emails only send on selected days within the time range.</p>
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          {WEEK_DAYS.map(d => (
            <button key={d.id} onClick={() => toggleDay(d.id)}
              style={{ width: 34, height: 34, borderRadius: '50%', border: `2px solid ${state.sendDays.includes(d.id) ? '#17191c' : '#e2e8f0'}`, backgroundColor: state.sendDays.includes(d.id) ? '#17191c' : 'white', color: state.sendDays.includes(d.id) ? 'white' : '#94a3b8', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
              {d.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1 }}>
            <label style={{ display: 'block', fontSize: 12, color: '#64748b', marginBottom: 4 }}>From</label>
            <input type="time" value={state.sendHoursFrom} onChange={e => onChange({ sendHoursFrom: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box', color: '#374151' }} />
          </div>
          <div style={{ paddingTop: 18, color: '#94a3b8' }}>→</div>
          <div style={{ flex: 1 }}>
            <label style={{ display: 'block', fontSize: 12, color: '#64748b', marginBottom: 4 }}>To</label>
            <input type="time" value={state.sendHoursTo} onChange={e => onChange({ sendHoursTo: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box', color: '#374151' }} />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Addresses out of whatever somebody pasted.
 *
 * People paste from a spreadsheet column, a mail client's To: field, or a list
 * they typed — so commas, semicolons, newlines, tabs and `Name <a@b.com>` all
 * turn up, usually mixed. Splitting on one of those and calling it done means
 * a customer pastes twelve addresses, the wizard finds one, and the other
 * eleven never hear from them.
 *
 * Invalid entries come back separately rather than being dropped: silently
 * discarding a typo is how somebody swears they sent to an address that never
 * received anything.
 */
export function parseAddressList(raw: string): { valid: string[]; invalid: string[] } {
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const piece of String(raw ?? '').split(/[,;\n\r\t]+/)) {
    const t = piece.trim();
    if (!t) continue;
    /* "Ada Lovelace <ada@example.com>" — take what is in the angle brackets. */
    const m = t.match(/<([^>]+)>/);
    const addr = (m ? m[1] : t).trim().replace(/^mailto:/i, '');
    const lower = addr.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(addr)) { invalid.push(t); continue; }
    if (seen.has(lower)) continue;
    seen.add(lower);
    valid.push(addr);
  }
  return { valid, invalid };
}

/** A typed address as a contact the sender can use, without storing it. */
export function manualContacts(raw: string): Contact[] {
  return parseAddressList(raw).valid.map((email, i) => ({
    id: `manual-${i}-${email}`,
    name: email.split('@')[0],
    firstName: email.split('@')[0],
    lastName: '',
    email,
    phone: '',
    company: '',
    status: 'lead',
    tags: [],
    createdAt: new Date().toISOString(),
  } as unknown as Contact));
}

/* ─── Step 4: Audience ─── */
function StepAudience({ state, onChange, counts, lists }: {
  state: WizardState; onChange: (u: Partial<WizardState>) => void; counts: Record<AudienceSegment, number>;
  lists: { list: ContactList; count: number; cold: boolean }[];
}) {
  const audiences = [
    { id: 'all' as const,       label: 'All contacts', desc: 'Everyone in your CRM', count: counts.all },
    { id: 'leads' as const,     label: 'Leads',        desc: 'Status = lead',        count: counts.leads },
    { id: 'customers' as const, label: 'Customers',    desc: 'Status = customer',    count: counts.customers },
    { id: 'prospects' as const, label: 'Prospects',    desc: 'Status = prospect',    count: counts.prospects },
  ];
  const parsed = parseAddressList(state.manualList);
  const manual = state.audience === 'manual';
  const chosenList = state.audience === 'list' ? lists.find(l => l.list.id === state.listId) : undefined;

  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>Who gets this?</h2>
      <p style={{ color: '#64748b', fontSize: 13, marginBottom: 20 }}>A slice of your contacts, or a list you type in here.</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 8, marginBottom: 16 }}>
        {audiences.map(a => (
          <button key={a.id} onClick={() => onChange({ audience: a.id })}
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', border: `2px solid ${state.audience === a.id ? '#17191c' : '#e2e8f0'}`, borderRadius: 10, backgroundColor: state.audience === a.id ? '#f0f1f3' : 'white', cursor: 'pointer', textAlign: 'left' }}>
            <div style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: state.audience === a.id ? '#eceef1' : '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Users size={15} color={state.audience === a.id ? '#17191c' : '#94a3b8'} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>{a.label}</div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>{a.count.toLocaleString()} contacts · {a.desc}</div>
            </div>
          </button>
        ))}
      </div>

      {/*
        A contact list.

        The four segments are statuses, which is not how anybody thinks about a
        send: "the dentists I found in Leeds" is a list, made in Contacts or in
        Prospecting, and it is chosen here by name.
      */}
      <div style={{ marginBottom: 16 }}>
        <p style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 8px' }}>Your contact lists</p>
        {!lists.length ? (
          <p style={{ fontSize: 12.5, color: '#94a3b8', margin: 0, lineHeight: 1.55 }}>
            No lists yet. Make one in Contacts, or fill one from a search in Prospecting.
          </p>
        ) : (
          <div role="radiogroup" aria-label="Contact lists" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 8 }}>
            {lists.map(({ list, count, cold }) => {
              const on = state.audience === 'list' && state.listId === list.id;
              return (
                <button key={list.id} role="radio" aria-checked={on} data-list={list.id}
                  onClick={() => onChange({ audience: 'list', listId: list.id })}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', border: `2px solid ${on ? '#17191c' : '#e2e8f0'}`, borderRadius: 10, backgroundColor: on ? '#f0f1f3' : 'white', cursor: 'pointer', textAlign: 'left', minWidth: 0 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: on ? '#eceef1' : '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <List size={15} color={on ? '#17191c' : '#94a3b8'} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a', overflowWrap: 'anywhere' }}>{list.name}</div>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>
                      {count.toLocaleString()} contacts · {list.type === 'smart' ? 'smart list' : 'hand-picked'}{cold ? ' · strangers' : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {chosenList?.cold && (
          /* Strangers, said where the decision is made rather than after the
             send. The wording is the rule the customer agreed to when they
             added them (Prospecting's import), not a new one. */
          <div role="note" style={{ marginTop: 10, padding: '11px 13px', backgroundColor: '#fffbeb', borderRadius: 10, border: '1px solid #fde68a', fontSize: 12.5, color: '#92400e', lineHeight: 1.6 }}>
            <strong>Nobody on “{chosenList.list.name}” asked to hear from you.</strong> They are businesses whose details
            were published — so send only what is relevant to what they do, keep the first send small, and honour
            anyone who asks you to stop (clause 3 of the acceptable use policy). Sending to many strangers from your
            main address is the quickest way to land it in spam.
          </div>
        )}
      </div>

      {/*
        Typing a list in.

        The four segments above were the only options, so somebody with a dozen
        addresses on a bit of paper had to import them as contacts they did not
        want to keep — or give up. This sends to them without storing them:
        nothing typed here becomes a CRM record.
      */}
      <button onClick={() => onChange({ audience: 'manual' })}
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '12px 14px', border: `2px solid ${manual ? '#17191c' : '#e2e8f0'}`, borderRadius: 10, backgroundColor: manual ? '#f0f1f3' : 'white', cursor: 'pointer', textAlign: 'left', marginBottom: manual ? 12 : 0 }}>
        <div style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: manual ? '#eceef1' : '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Plus size={15} color={manual ? '#17191c' : '#94a3b8'} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>Type or paste addresses</div>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>
            {manual && parsed.valid.length > 0
              ? `${parsed.valid.length} address${parsed.valid.length === 1 ? '' : 'es'} · not saved as contacts`
              : 'For a one-off list — they are not added to your CRM'}
          </div>
        </div>
      </button>

      {manual && (
        <div>
          <textarea
            value={state.manualList}
            onChange={e => onChange({ manualList: e.target.value })}
            rows={6}
            placeholder={'ada@example.com, grace@example.com\nAlan Turing <alan@example.com>\n\nOne per line, or separated by commas — paste straight from a spreadsheet.'}
            style={{ width: '100%', padding: '11px 13px', border: '1px solid #e2e8f0', borderRadius: 10, fontSize: 13, outline: 'none', resize: 'vertical', boxSizing: 'border-box', lineHeight: 1.6, fontFamily: 'inherit' }}
          />
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 12 }}>
            <span style={{ color: '#16a34a', fontWeight: 600 }}>
              <CheckCircle size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
              {parsed.valid.length} will be sent to
            </span>
            {parsed.invalid.length > 0 && (
              /* Named, not dropped. Silently discarding a typo is how somebody
                 swears they sent to an address that never got anything. */
              <span style={{ color: '#dc2626', fontWeight: 600 }}>
                <XCircle size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                {parsed.invalid.length} not a valid address: {parsed.invalid.slice(0, 3).join(', ')}{parsed.invalid.length > 3 ? '…' : ''}
              </span>
            )}
          </div>
          <p style={{ margin: '10px 0 0', fontSize: 11.5, color: '#94a3b8', lineHeight: 1.55 }}>
            Duplicates are removed. Anyone on your suppression list is still skipped at send —
            typing an address here does not override an unsubscribe.
          </p>
        </div>
      )}

      {!manual && counts[state.audience] === 0 && (
        <div style={{ padding: '14px 16px', backgroundColor: '#fef9c3', borderRadius: 10, border: '1px solid #fde68a', marginTop: 14 }}>
          <p style={{ margin: 0, fontSize: 13, color: '#92400e', fontWeight: 500, lineHeight: 1.55 }}>
            {state.audience === 'list' ? 'Nobody is on this list yet.' : 'Nobody is in this segment yet.'} Add them in <strong>Contacts</strong>, or type the addresses
            in above for a one-off send.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Whether a campaign may email this address. Mirrors the gate in
 * sendToContact, which campaigns bypass because they call sendEmail directly.
 * Returns the reason to log, or '' when the send may go ahead.
 */
function campaignGate(email: string): string {
  const addr = (email || '').trim();
  if (!addr) return 'No email address';
  const suppressed = findSuppression(addr);
  if (suppressed) return `Suppressed (${suppressed.reason.replace('_', ' ')})`;
  const settings = loadDeliverability();
  if (!settings.verifyBeforeSend) return '';
  const check = localCheck(addr);
  if (check.verdict === 'invalid') return check.reason;
  if (check.verdict === 'risky' && settings.blockRisky) return check.reason;
  return '';
}

/* ─── Step 5: Review & Launch ─── */
interface SendLog { email: string; name: string; status: 'pending' | 'sent' | 'failed'; error?: string; }

function StepReview({ state, counts, contacts, listAudience, listName, onLaunch }: {
  state: WizardState;
  counts: Record<AudienceSegment, number>;
  contacts: Contact[];
  /** Who is on the chosen contact list right now, when the audience is a list. */
  listAudience: Contact[];
  listName: string;
  onLaunch: (sendNow: boolean, scheduledAt: string, sentCount: number, audience: Contact[]) => void;
}) {
  const navigate = useNavigate();
  const [sendTime, setSendTime] = useState<'now' | 'scheduled'>('now');
  const [scheduledAt, setScheduledAt] = useState('');
  /* Computed once, at mount — a review screen open for an hour does not need
     "now" to creep forward, it just needs "not the past" for the picker. */
  const [minSchedule] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16));
  const [testAddr, setTestAddr] = useState('');
  const [testStatus, setTestStatus] = useState<'idle' | 'sending' | 'ok' | 'fail'>('idle');
  const [testMsg, setTestMsg] = useState('');
  /* What the server said to do about it, and its own words. A raw SMTP line
     tells somebody that something went wrong and nothing about which thing. */
  const [testSteps, setTestSteps] = useState<string[]>([]);
  const [testRaw, setTestRaw] = useState('');
  const { addNotification } = useApp();
  const [launching, setLaunching] = useState(false);
  const [checking, setChecking] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [sendLogs, setSendLogs] = useState<SendLog[]>([]);
  const [sendProgress, setSendProgress] = useState(0);

  const emailConfig = loadEmailConfig();
  const isDemo = false;
  const hasProvider = emailConfig.provider === 'smtp' || (emailConfig.provider !== 'none' && !!emailConfig.apiKey);
  const isSMS = state.type === 'sms';
  /* "Send now" with no mailbox used to read "Save & Launch Campaign", then
     announce it launched with the whole audience counted as sent. There is
     nothing to send it with, so neither sending nor scheduling is offered —
     a schedule would come due, fail one recipient at a time and be spent
     before anybody connected a mailbox. A draft is. */
  const cannotSendNow = !isSMS && !hasProvider;

  const goalLabel = GOALS.find(g => g.id === state.goal)?.label || 'Custom';
  const typeLabel = ({ email: 'Email', sms: 'SMS', sequence: 'Email Sequence' } as const)[state.type];
  const dayLabels: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

  const getAudienceContacts = (): Contact[] => {
    /* A typed list is not a slice of the CRM, so it is built rather than
       filtered. These never become contacts — they exist for the length of
       this send. */
    if (state.audience === 'manual') return manualContacts(state.manualList);
    if (state.audience === 'list') return listAudience;
    if (state.audience === 'all') return contacts;
    const statusMap: Record<string, string> = { leads: 'lead', customers: 'customer', prospects: 'prospect' };
    const status = statusMap[state.audience];
    return contacts.filter(c => c.status === status);
  };

  const sendTestEmail = async () => {
    const to = testAddr.trim();
    setTestSteps([]); setTestRaw('');
    /* Checked here rather than discovered at the mail server. A malformed
       address came back as an SMTP rejection, which reads like a fault with
       the mailbox rather than with what was typed two inches above it. */
    if (!parseAddressList(to).valid.length) {
      setTestStatus('fail');
      setTestMsg(`"${to}" is not a valid email address.`);
      return;
    }
    setTestStatus('sending'); setTestMsg('');
    const cfg = loadEmailConfig();
    const subject = state.steps[0]?.subject || state.subject || `Test: ${state.name}`;
    const html = state.steps[0]?.body || state.emailBody || '<p>Test email from your CRM.</p>';
    const result = await sendEmail(cfg, {
      to, toName: 'Test', subject, html,
      merge: { name: 'Test User', email: to, company: 'Acme Corp', jobTitle: 'Manager' },
    });
    setTestStatus(result.success ? 'ok' : 'fail');
    setTestMsg(result.success ? `Delivered! ${result.id ? `ID: ${result.id}` : ''}` : result.error || 'Send failed');
    setTestSteps(result.steps ?? []);
    setTestRaw(result.raw ?? '');
  };

  /* An immediate email send goes through the deliverability checklist first.
     Scheduled sends and SMS skip it — there is nothing to check yet, or the
     rules do not apply. */
  const handleLaunch = async () => {
    if (!state.name) return;
    if (sendTime === 'now' && hasProvider && !isSMS && !checking) { setChecking(true); return; }
    await runLaunch(getAudienceContacts());
  };

  const runLaunch = async (audience: Contact[]) => {
    setChecking(false);
    setLaunching(true);
    let sentCount = 0;
    let firstError = '';

    if (sendTime === 'now' && hasProvider && !isSMS) {
      const cfg = loadEmailConfig();
      const logs: SendLog[] = audience.map(c => ({ email: c.email, name: c.name, status: 'pending' as const }));
      setSendLogs(logs);

      for (let i = 0; i < audience.length; i++) {
        const contact = audience[i];
        const subject = personalizeHtml(state.steps[0]?.subject || state.subject || state.name, contact);
        const body = state.steps[0]?.body || state.emailBody || '';
        // The suppression gate lives in sendToContact, which campaigns do not
        // use — so the same rules are applied here rather than letting a
        // campaign reach addresses a single send would refuse.
        const blocked = campaignGate(contact.email);
        if (blocked) {
          setSendLogs(prev => prev.map((l, idx) => idx === i ? { ...l, status: 'failed', error: blocked } : l));
          setSendProgress(Math.round(((i + 1) / audience.length) * 100));
          continue;
        }
        const result = await sendEmail(cfg, { to: contact.email, toName: contact.name, subject, html: body, merge: contact });
        if (!result.success && /(550|551|553|does not exist|no such user|unknown recipient|user unknown)/i.test(result.error || '')) {
          suppress(contact.email, 'hard_bounce', `Rejected during campaign "${state.name}"`);
        }
        setSendLogs(prev => prev.map((l, idx) => idx === i ? { ...l, status: result.success ? 'sent' : 'failed', error: result.error } : l));
        setSendProgress(Math.round(((i + 1) / audience.length) * 100));
        if (result.success) sentCount++;
        else firstError ||= result.error ?? '';
        await new Promise(r => setTimeout(r, 120));
      }
    } else if (sendTime === 'now' && isSMS) {
      /* A text campaign sent now is sent now, one message each through the
         workspace's own SMS sender. This branch used to wait a second and
         count the whole audience as sent: "Campaign Launched", every contact
         "sent", and not one text left the building. */
      const logs: SendLog[] = audience.map(c => ({ email: c.phone || c.email, name: c.name, status: 'pending' as const }));
      setSendLogs(logs);
      for (let i = 0; i < audience.length; i++) {
        const contact = audience[i];
        const phone = (contact.phone ?? '').trim();
        const text = personalizeHtml(state.steps[0]?.body || state.smsBody || '', contact).trim();
        const r = !phone ? { success: false, error: 'No phone number on this contact.' }
          : !text ? { success: false, error: 'The message is empty.' }
            : await sendSmsNow(phone, text);
        const error = r.success ? undefined : (r.error || r.message || 'Not sent.');
        setSendLogs(prev => prev.map((l, idx) => idx === i ? { ...l, status: r.success ? 'sent' : 'failed', error } : l));
        setSendProgress(Math.round(((i + 1) / audience.length) * 100));
        if (r.success) sentCount++;
        else firstError ||= error ?? '';
        await new Promise(res => setTimeout(res, 120));
      }
    } else {
      /* Scheduled: nothing has gone yet, and the count says so. The engine
         the campaign is handed to below sends it at the time. */
      await new Promise(r => setTimeout(r, 400));
    }

    setLaunching(false);
    setLaunched(true);
    /* The screen below is gone in under two seconds, so a send where nothing
       went out is also said where it stays. */
    if (sendTime === 'now' && audience.length && !sentCount) {
      addNotification(`Nothing was sent — ${firstError || 'every message failed'}`, 'error');
    }
    setTimeout(() => onLaunch(sendTime === 'now', scheduledAt, sentCount, audience), 1400);
  };

  if (checking) {
    const first = state.steps[0];
    return (
      <div style={{ padding: '4px 0' }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>Pre-send check</h2>
        <p style={{ fontSize: 13, color: '#64748b', marginBottom: 16 }}>
          Run before every campaign. It removes what must not be sent to and flags anything likely to hurt delivery.
        </p>
        <PreSendCheck
          audience={getAudienceContacts()}
          subject={first?.subject || state.subject || state.name}
          body={first?.body || state.emailBody || ''}
          onCancel={() => setChecking(false)}
          onNotify={addNotification}
          onProceed={recipients => { void runLaunch(recipients); }}
        />
      </div>
    );
  }

  if (launched) return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '50px 20px', textAlign: 'center' }}>
      <div style={{ width: 70, height: 70, borderRadius: '50%', backgroundColor: '#ecfdf5', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}>
        <CheckCircle size={34} color="#16a34a" />
      </div>
      <h2 style={{ fontSize: 22, fontWeight: 700, color: '#0f172a', marginBottom: 8 }}>{sendTime === 'now' && sendLogs.length > 0 && !sendLogs.some(l => l.status === 'sent') ? 'Nothing was sent' : <>Campaign {sendTime === 'now' ? 'Launched' : 'Scheduled'}! 🎉</>}</h2>
      {sendLogs.length > 0 && <p style={{ color: '#64748b', fontSize: 14 }}>{sendLogs.filter(l => l.status === 'sent').length} sent · {sendLogs.filter(l => l.status === 'failed').length} failed</p>}
    </div>
  );

  if (launching && sendLogs.length > 0) return (
    <div style={{ padding: '10px 0' }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>Sending in progress…</h2>
      <div style={{ height: 6, backgroundColor: '#e2e8f0', borderRadius: 3, marginBottom: 16 }}>
        <div style={{ height: '100%', width: `${sendProgress}%`, backgroundColor: '#17191c', borderRadius: 3, transition: 'width 0.3s' }} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 320, overflowY: 'auto' }}>
        {sendLogs.map((log, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', backgroundColor: '#f8fafc', borderRadius: 7, border: '1px solid #f1f5f9' }}>
            <div style={{ width: 16, height: 16, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {log.status === 'pending' && <Loader size={12} color="#94a3b8" />}
              {log.status === 'sent'    && <CheckCircle size={13} color="#16a34a" />}
              {log.status === 'failed'  && <XCircle size={13} color="#dc2626" />}
            </div>
            <span style={{ flex: 1, fontSize: 12, color: '#374151', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{log.name} · {log.email}</span>
            {log.error && <span style={{ fontSize: 10, color: '#dc2626', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{log.error}</span>}
          </div>
        ))}
      </div>
    </div>
  );

  const summaryRows = [
    { label: 'Campaign', value: state.name },
    { label: 'Type', value: typeLabel },
    { label: 'Goal', value: goalLabel },
    { label: 'Steps', value: `${state.steps.length} ${isSMS ? 'SMS' : 'email'}${state.steps.length !== 1 ? 's' : ''}` },
    { label: 'Audience', value: `${counts[state.audience].toLocaleString()} contacts${state.audience === 'list' && listName ? ` on “${listName}”` : ''}` },
    ...(state.fromEmail ? [{ label: 'From', value: `${state.fromName} <${state.fromEmail}>` }] : []),
    ...(state.sendDays.length > 0 ? [{ label: 'Send days', value: state.sendDays.map(d => dayLabels[d]).join(', ') }] : []),
  ];

  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>Review & launch</h2>
      <p style={{ color: '#64748b', fontSize: 13, marginBottom: 16 }}>Everything looks good? Send a test first, then launch.</p>

      {/* Summary */}
      <div style={{ backgroundColor: '#f8fafc', borderRadius: 12, padding: '14px 16px', marginBottom: 14, border: '1px solid #e2e8f0' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 20px', marginBottom: 12 }}>
          {summaryRows.map(r => (
            <div key={r.label}>
              <p style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, margin: '0 0 1px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{r.label}</p>
              <p style={{ fontSize: 13, fontWeight: 600, color: '#0f172a', margin: 0 }}>{r.value}</p>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: state.steps.length > 0 ? 10 : 0 }}>
          {state.openTracking && <span style={{ fontSize: 10, padding: '2px 6px', backgroundColor: '#eff6ff', color: '#2563eb', borderRadius: 20, fontWeight: 600 }}>Open tracking</span>}
          {state.clickTracking && <span style={{ fontSize: 10, padding: '2px 6px', backgroundColor: '#eff6ff', color: '#2563eb', borderRadius: 20, fontWeight: 600 }}>Click tracking</span>}
          {state.stopOnReply && <span style={{ fontSize: 10, padding: '2px 6px', backgroundColor: '#ecfdf5', color: '#16a34a', borderRadius: 20, fontWeight: 600 }}>Stop on reply</span>}
        </div>
        {/* Flow preview */}
        {state.steps.length > 0 && (
          <div>
            <p style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, margin: '0 0 7px', textTransform: 'uppercase' }}>Campaign flow</p>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
              {state.steps.map((s, i) => (
                <React.Fragment key={s.id}>
                  <div style={{ padding: '3px 9px', backgroundColor: i === 0 ? '#17191c' : '#f1f5f9', color: i === 0 ? 'white' : '#374151', borderRadius: 6, fontSize: 10, fontWeight: 600, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    Day {s.day} {!isSMS && s.subject ? `· ${s.subject.slice(0, 24)}${s.subject.length > 24 ? '…' : ''}` : ''}
                  </div>
                  {i < state.steps.length - 1 && <ChevronRight size={10} color="#94a3b8" />}
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Test send / Demo mode notice */}
      {!isSMS && (
        <>
          {isDemo ? (
            <div style={{ padding: '12px 14px', backgroundColor: '#f0f9ff', borderRadius: 10, border: '1px solid #bae6fd', marginBottom: 14, display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <span style={{ fontSize: 18, flexShrink: 0 }}>📬</span>
              <div>
                <p style={{ margin: '0 0 2px', fontSize: 13, fontWeight: 700, color: '#0284c7' }}>Demo Mode — all emails go to Demo Inbox</p>
                <p style={{ margin: 0, fontSize: 12, color: '#0369a1', lineHeight: 1.5 }}>No real emails will be sent to your contacts. After launching, go to <strong>Marketing → Demo Inbox</strong> to preview all captured emails. Switch to Mailtrap or Resend in Settings when ready for real sending.</p>
              </div>
            </div>
          ) : hasProvider ? (
            <div style={{ padding: '14px', backgroundColor: '#f0fdf4', borderRadius: 10, border: '1px solid #bbf7d0', marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <Send size={13} color="#16a34a" />
                <span style={{ fontSize: 12, fontWeight: 700, color: '#166534' }}>Send a test email before launching</span>
              </div>
              <div style={{ display: 'flex', gap: 7 }}>
                <input value={testAddr} onChange={e => setTestAddr(e.target.value)} placeholder="your@email.com"
                  style={{ flex: 1, padding: '7px 10px', border: '1px solid #d1fae5', borderRadius: 7, fontSize: 13, outline: 'none' }} />
                <button onClick={sendTestEmail} disabled={testStatus === 'sending' || !testAddr.trim()}
                  style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 14px', backgroundColor: '#16a34a', color: 'white', border: 'none', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}>
                  {testStatus === 'sending' ? <Loader size={12} /> : <Send size={12} />}
                  {testStatus === 'sending' ? 'Sending…' : 'Send Test'}
                </button>
              </div>
              {testMsg && (
                <div style={{ marginTop: 7, padding: '8px 10px', backgroundColor: testStatus === 'ok' ? '#ecfdf5' : '#fef2f2', borderRadius: 7 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                    {testStatus === 'ok' ? <CheckCircle size={13} color="#16a34a" style={{ marginTop: 1, flexShrink: 0 }} /> : <XCircle size={13} color="#dc2626" style={{ marginTop: 1, flexShrink: 0 }} />}
                    <span style={{ fontSize: 12, fontWeight: 600, color: testStatus === 'ok' ? '#166534' : '#991b1b', lineHeight: 1.5, wordBreak: 'break-word' }}>{testMsg}</span>
                  </div>
                  {/* What to do about it. Ordered, because the first one is
                      right far more often than the rest. */}
                  {testSteps.length > 0 && (
                    <ol style={{ margin: '8px 0 0', paddingLeft: 22 }}>
                      {testSteps.map(step => (
                        <li key={step} style={{ fontSize: 11.5, color: '#7f1d1d', lineHeight: 1.6, marginBottom: 3 }}>{step}</li>
                      ))}
                    </ol>
                  )}
                  {/* The server's own words, kept — it is the only thing worth
                      pasting to a mail host's support desk. */}
                  {testRaw && (
                    <details style={{ marginTop: 7 }}>
                      <summary style={{ fontSize: 11, color: '#991b1b', cursor: 'pointer', fontWeight: 600 }}>What the mail server said</summary>
                      <code style={{ display: 'block', marginTop: 5, fontSize: 10.5, color: '#7f1d1d', lineHeight: 1.5, wordBreak: 'break-all', background: 'rgba(0,0,0,0.04)', padding: '6px 8px', borderRadius: 5 }}>{testRaw}</code>
                    </details>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: '12px 14px', backgroundColor: '#fef9c3', borderRadius: 10, border: '1px solid #fde68a', marginBottom: 14, display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <span style={{ fontSize: 18, flexShrink: 0 }}>⚠️</span>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 700, color: '#92400e' }}>Your email is not connected yet</p>
                <p style={{ margin: '0 0 8px', fontSize: 12, color: '#78350f', lineHeight: 1.5 }}>
                  Connect your email in <strong>Settings → Email & SMS</strong> to send real emails.
                  You can still <strong>save this campaign as a draft</strong> now and activate it after setup.
                </p>
                <button onClick={() => { navigate('/settings?tab=email-sms'); }}
                  style={{ padding: '5px 12px', background: '#d97706', color: '#fff', border: 'none', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  Connect your email →
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Timing */}
      <p style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 8 }}>When to send</p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {[
          { id: 'now' as const,       label: '⚡ Send now',  desc: 'Goes live immediately' },
          { id: 'scheduled' as const, label: '📅 Schedule',  desc: 'Pick a date & time'   },
        ].map(opt => (
          <button key={opt.id} onClick={() => setSendTime(opt.id)}
            style={{ flex: 1, padding: '9px', border: `2px solid ${sendTime === opt.id ? '#17191c' : '#e2e8f0'}`, borderRadius: 10, backgroundColor: sendTime === opt.id ? '#f0f1f3' : 'white', cursor: 'pointer', textAlign: 'center' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: sendTime === opt.id ? '#17191c' : '#0f172a', marginBottom: 1 }}>{opt.label}</div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>{opt.desc}</div>
          </button>
        ))}
      </div>
      {sendTime === 'scheduled' && (
        <div style={{ marginBottom: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#64748b', marginBottom: 5 }}><Calendar size={12} /> Schedule date & time</label>
          <input type="datetime-local" value={scheduledAt} min={minSchedule}
            onChange={e => setScheduledAt(e.target.value)}
            style={{ padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, outline: 'none', color: '#374151', backgroundColor: 'white', width: '100%', boxSizing: 'border-box' }} />
        </div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        {/* Available regardless of whether a provider is set up — a draft is
            saved, not sent, so there is nothing here for a provider to do. */}
        {!isSMS && (
          <button onClick={() => onLaunch(false, '', 0, [])}
            style={{ flex: 1, padding: 13, backgroundColor: '#f1f5f9', color: '#374151', border: '1px solid #e2e8f0', borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
            💾 Save as Draft
          </button>
        )}
        <button onClick={handleLaunch} disabled={launching || !state.name || cannotSendNow}
          style={{ flex: 1, padding: 13, backgroundColor: (launching || !state.name || cannotSendNow) ? '#e2e8f0' : '#17191c', color: (launching || !state.name || cannotSendNow) ? '#94a3b8' : 'white', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: (launching || !state.name || cannotSendNow) ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          {launching ? <><Loader size={15} /> {isDemo ? 'Capturing to Demo Inbox…' : (hasProvider && sendTime === 'now' && !isSMS ? 'Sending…' : 'Launching…')}</> : <><Send size={16} /> {sendTime === 'now' ? (isDemo ? `Launch → Demo Inbox (${counts[state.audience]} emails)` : (isSMS ? `Send ${counts[state.audience]} texts now` : hasProvider ? `Launch & Send to ${counts[state.audience]} contacts` : 'Connect your email to send')) : (cannotSendNow ? 'Connect your email to schedule' : 'Schedule Campaign')}</>}
        </button>
      </div>
      {!state.name && <p style={{ fontSize: 12, color: '#f59e0b', textAlign: 'center', marginTop: 8 }}>⚠️ Add a campaign name in step 1 first</p>}
      {state.name && cannotSendNow && (
        <p style={{ fontSize: 12, color: '#92400e', textAlign: 'center', marginTop: 8 }}>
          Your email is not connected yet. Save it as a draft, connect your email in Settings → Email &amp; SMS, then send or schedule it.
        </p>
      )}
    </div>
  );
}

/* ─── Main Wizard ─── */
/* The brief's example, about this business rather than a software launch
   nobody here makes (audit E6-9: "TaskFlow… Summer Product Launch 2025"). */
function briefExample(): string {
  const a = activeAccount();
  /* templateBusinessName answers "Your Business" for the default "My workspace"
     label, which read as "A spring offer from My workspace" (build-4 audit):
     with no real name the example names nobody. */
  const own = templateBusinessName();
  const biz = own === 'Your Business' ? '' : own;
  const trade = (a?.industry || '').trim().toLowerCase();
  const who = biz ? ` from ${biz}` : trade ? ` from our ${trade} business` : '';
  return `e.g. A spring offer${who}: 10% off any job booked before the end of the month, for customers who have used us before.`;
}

export default function CampaignWizard({ contacts, onClose, onAdd, editCampaign, initialListId }: {
  contacts: Contact[];
  onClose: () => void;
  onAdd: (c: Omit<Campaign, 'id'>) => Campaign;
  editCampaign?: Campaign;
  /** Opened from a list (Prospecting's "Send a campaign to this list"): it starts as the audience. */
  initialListId?: string;
}) {
  useEscapeKey(true, onClose);
  const { addSequence, updateCampaign, pipelines, appointments } = useApp();
  /* Read once: a list does not change while this wizard is open, and smart
     lists are evaluated against the same pipelines and diary Contacts uses. */
  const [allLists] = useState<ContactList[]>(() => loadLists());
  const [step, setStep] = useState(1);
  /**
   * How this campaign is being written.
   *
   * The wizard went straight to the brief and then, on step 2, called the AI
   * whether or not that was what somebody wanted — so "start from a template"
   * was not an option at the point where a person decides, only a button buried
   * inside the editor afterwards. Asked once, at the front.
   *
   * `null` is "not asked yet". Editing an existing campaign skips it: the
   * content is already there and the question is meaningless.
   */
  const [mode, setMode] = useState<'ai' | 'template' | null>(editCampaign ? 'ai' : null);
  const [pickingTemplate, setPickingTemplate] = useState(false);
  /** Whose voice, how many, and where to book — asked before the AI writes. */
  const [aiSetup, setAiSetup] = useState<AiSetup | null>(null);
  const [askingSetup, setAskingSetup] = useState(false);
  const [cloning, setCloning] = useState(false);

  /**
   * What there is to copy.
   *
   * Drafts included on purpose — a draft somebody spent an afternoon on is
   * exactly the thing worth starting a second campaign from.
   */
  const { campaigns: existingCampaigns } = useApp();
  /* This workspace's own sent email campaigns, summed — what the Review step
     shows instead of industry benchmarks. Counts come from the send and the
     open/click tracking, so a campaign never sent adds nothing. */
  const pastResults = existingCampaigns
    .filter(c => c.type === 'email' && (c.sent ?? 0) > 0)
    .reduce((a, c) => ({ sent: a.sent + (c.sent ?? 0), opened: a.opened + (c.opened ?? 0), clicked: a.clicked + (c.clicked ?? 0) }), { sent: 0, opened: 0, clicked: 0 });

  /** Bring a whole campaign across, minus anything that is about its own past. */
  const cloneFrom = (c: Campaign) => {
    update({
      type: c.type,
      name: `${c.name} (copy)`,
      description: c.description ?? '',
      goal: (c.goal as CampaignGoal) || '',
      fromName: c.fromName ?? '', fromEmail: c.fromEmail ?? '', replyTo: c.replyTo ?? '',
      openTracking: c.openTracking ?? true, clickTracking: c.clickTracking ?? true,
      stopOnReply: c.stopOnReply ?? true, stopOnBounce: c.stopOnBounce ?? true,
      sendDays: c.sendDays ?? ['mon', 'tue', 'wed', 'thu', 'fri'],
      sendHoursFrom: c.sendHoursFrom ?? '09:00', sendHoursTo: c.sendHoursTo ?? '17:00',
      audience: (c.audience as AudienceSegment) ?? 'all',
      listId: c.audienceListId ?? '',
      subject: c.subject ?? '', previewText: c.previewText ?? '',
      emailBody: c.emailBody ?? '', smsBody: c.smsBody ?? '',
      /* Fresh ids: two campaigns sharing a step id means editing one edits both. */
      steps: (c.steps ?? []).map((st, i) => ({ ...st, id: `step-${Date.now()}-${i}` })),
    });
    setCloning(false);
    /* Straight past generation — the emails are already here. */
    setMode('template');
  };
  const [state, setState] = useState<WizardState>(() => {
    if (editCampaign) {
      const steps = editCampaign.steps?.length
        ? editCampaign.steps
        : (editCampaign.subject || editCampaign.emailBody || editCampaign.smsBody)
          ? [createStepFromCampaign(editCampaign)]
          : [];
      return {
        type: editCampaign.type, name: editCampaign.name, description: editCampaign.description || '',
        goal: (editCampaign.goal as CampaignGoal) || '', customGoal: '',
        concept: '', cta: '', tone: 'professional' as ToneType,
        fromName: editCampaign.fromName || '', fromEmail: editCampaign.fromEmail || '', replyTo: editCampaign.replyTo || '',
        openTracking: editCampaign.openTracking ?? true, clickTracking: editCampaign.clickTracking ?? true,
        stopOnReply: editCampaign.stopOnReply ?? true, stopOnBounce: editCampaign.stopOnBounce ?? true,
        sendDays: editCampaign.sendDays || ['mon', 'tue', 'wed', 'thu', 'fri'],
        sendHoursFrom: editCampaign.sendHoursFrom || '09:00', sendHoursTo: editCampaign.sendHoursTo || '17:00',
        audience: (editCampaign.audience as AudienceSegment) || 'all',
        manualList: '',
        listId: editCampaign.audienceListId ?? '',
        subject: editCampaign.subject || '', previewText: editCampaign.previewText || '',
        emailBody: editCampaign.emailBody || '', smsBody: editCampaign.smsBody || '',
        steps,
      };
    }
    return {
      type: 'email', name: '', description: '',
      goal: '', customGoal: '', concept: '', cta: '', tone: 'professional',
      fromName: '', fromEmail: '', replyTo: '',
      openTracking: true, clickTracking: true, stopOnReply: true, stopOnBounce: true,
      sendDays: ['mon', 'tue', 'wed', 'thu', 'fri'], sendHoursFrom: '09:00', sendHoursTo: '17:00',
      /* Opened from a list: that list is the audience from the start, and
         step 4 shows it chosen rather than asking again. */
      ...(initialListId && allLists.some(l => l.id === initialListId)
        ? { audience: 'list' as const, listId: initialListId }
        : { audience: 'all' as const, listId: '' }),
      manualList: '', subject: '', previewText: '', emailBody: '', smsBody: '', steps: [],
    };
  });

  const update = useCallback((updates: Partial<WizardState>) => {
    setState(prev => ({ ...prev, ...updates }));
  }, []);

  const listCtx = React.useMemo(() => ({ pipelines, appointments }), [pipelines, appointments]);
  const listOptions = React.useMemo(() => allLists.map(list => {
    let members: Contact[] = [];
    try { members = listMembers(list, contacts, listCtx); } catch { /* a rule that cannot be evaluated selects nobody */ }
    return { list, members, count: members.length, cold: listKindOf(list, members) === 'cold' };
  }), [allLists, contacts, listCtx]);
  const chosenList = state.audience === 'list' ? listOptions.find(o => o.list.id === state.listId) : undefined;

  const counts: Record<AudienceSegment, number> = {
    all:       contacts.length,
    list:      chosenList?.count ?? 0,
    leads:     contacts.filter(c => c.status === 'lead').length,
    customers: contacts.filter(c => c.status === 'customer').length,
    prospects: contacts.filter(c => c.status === 'prospect').length,
    /* Counted from what is typed, live, so the review step and the launch
       button agree with what the person can see in the box. */
    manual:    parseAddressList(state.manualList).valid.length,
  };

  const STEP_LABELS = ['Brief', 'Campaign Flow', 'Sender & Settings', 'Audience', 'Review'];
  const TOTAL_STEPS = 5;

  const isLastStep = step === TOTAL_STEPS;

  /* Editing an existing campaign has no saved "concept" to show back — it was
     never part of Campaign, only the wizard's own working state for driving
     fresh AI generation. Requiring one anyway locked every edit out of Step 1
     from the moment it opened, on a campaign that already has real content. */
  const hasExistingContent = !!editCampaign && state.steps.length > 0;

  const canNext = (): boolean => {
    if (step === 1) return !!state.name && !!state.goal && (!!state.concept || hasExistingContent);
    if (step === 2) return state.steps.length > 0;
    return true;
  };

  const canNextTooltip = (): string => {
    if (step === 1) {
      if (!state.name) return 'Enter a campaign name';
      if (!state.goal) return 'Select a campaign goal';
      if (!state.concept && !hasExistingContent) return 'Describe what this campaign is about';
    }
    if (step === 2 && state.steps.length === 0) return 'Waiting for flow generation…';
    return '';
  };

  /** Turn a chosen template's HTML into the campaign's first email. */
  const startFromTemplate = (html: string) => {
    update({
      steps: [{
        id: `step-${Date.now()}-0`,
        day: 0, waitUnit: 'days', subject: state.subject || '', subjectB: '',
        abTest: false, body: html, condition: 'Always',
      }],
    });
    setPickingTemplate(false);
    setMode('template');
  };

  const renderStep = () => {
    if (step === 1) return <StepBrief state={state} onChange={update} />;
    if (step === 2) return <StepAIWorkflow state={state} onChange={update} setup={aiSetup} />;
    if (step === 3) return <StepSenderSettings state={state} onChange={update} />;
    if (step === 4) return <StepAudience state={state} onChange={update} counts={counts} lists={listOptions} />;
    return <StepReview state={state} counts={counts} contacts={contacts}
      listAudience={chosenList?.members ?? []} listName={chosenList?.list.name ?? ''} onLaunch={handleLaunch} />;
  };

  const handleLaunch = (sendNow: boolean, scheduledAt: string, sentCount: number, audience: Contact[]) => {
    const created = onAdd({
      name: state.name, description: state.description, type: state.type,
      // A scheduled send used to be saved as 'draft' — indistinguishable from
      // one nobody ever finished, and nothing was watching it either way.
      status: sendNow ? 'active' : (scheduledAt ? 'scheduled' : 'draft'),
      goal: state.goal, audience: state.audience,
      /* The list by id and by name: the id to pick it again when the campaign
         is edited or copied, the name so the card can say who it went to
         after the list itself is renamed or deleted. */
      ...(state.audience === 'list' && chosenList
        ? { audienceListId: chosenList.list.id, audienceListName: chosenList.list.name }
        : {}),
      fromName: state.fromName, fromEmail: state.fromEmail, replyTo: state.replyTo,
      openTracking: state.openTracking, clickTracking: state.clickTracking,
      stopOnReply: state.stopOnReply, stopOnBounce: state.stopOnBounce,
      sendDays: state.sendDays, sendHoursFrom: state.sendHoursFrom, sendHoursTo: state.sendHoursTo,
      subject: state.steps[0]?.subject || state.subject,
      previewText: state.previewText,
      emailBody: state.type !== 'sms' ? (state.steps[0]?.body || state.emailBody) : state.emailBody,
      smsBody: state.type === 'sms' ? (state.steps[0]?.body || state.smsBody) : state.smsBody,
      steps: state.steps,
      sent: sentCount,
      opened: 0, clicked: 0, replied: 0, bounced: 0, unsubscribed: 0,
      createdAt: new Date().toISOString().split('T')[0],
      scheduledAt: scheduledAt || undefined,
      /* Who it actually went to, recorded now rather than worked out later
         from a segment name against contacts that will have changed. */
      recipients: audience.slice(0, RECIPIENT_CAP).map(c => ({ id: c.id, name: c.name, email: c.email })),
      recipientCount: audience.length,
    });

    /**
     * A single email sent right now needs nothing further — the send loop
     * above already put it in the outbox. Anything beyond that (a schedule
     * that hasn't fired yet, or steps after the first in a multi-step flow)
     * needs something to keep watching for it, which nothing here does on its
     * own. That something already exists and is already running: the same
     * sequence engine behind the Sequences tab, driven by DueWorkRunner's
     * heartbeat. So the campaign's own steps become a real sequence, and the
     * audience is enrolled into it — starting past the message that already
     * went out, or at the top if nothing has gone out yet.
     */
    const needsEngine = state.type !== 'sms' && state.steps.length > 0 && (!sendNow || state.steps.length > 1);
    if (needsEngine && created) {
      const startAtStep = sendNow ? 1 : 0;
      const firstSendAt = sendNow ? undefined : (scheduledAt || undefined);
      const enrolled = audience.filter(c => !campaignGate(c.email));
      const seq = addSequence(campaignAsSequence(created, state.steps, enrolled.length));
      for (const c of enrolled) enrollInSequence(c, seq, { startAtStep, firstSendAt });
      updateCampaign(created.id, { sequenceId: seq.id });
    }

    setTimeout(onClose, 1900);
  };

  /* AI tip for sidebar */
  const aiTips: Record<number, string> = {
    1: '✨ The more detail you give about your campaign concept, the better the AI can personalize your email copy and subject lines. Be specific!',
    2: '📊 Best practices: 3 emails over 7 days for promos, 4–5 emails over 14 days for nurture. Add follow-ups with "If not opened" conditions for maximum impact.',
    3: '📧 Your sender name and email affect open rates. A real person\'s name ("John at Acme") is often opened more than a company name — compare your own campaigns\' results to see what works for your list.',
    4: '🎯 Smaller, targeted segments outperform large blasts. A well-targeted list of 100 beats an untargeted list of 1,000 every time.',
    5: '🚀 Always send a test email first. Check subject line, preview text, and that personalization tokens like {{firstName}} render correctly.',
  };

  return (
    /* The same backdrop, card and accent as the AI Autopilot wizard. These are
       the two screens where somebody commits to something, and they used to
       look like two different products — see components/shared/wizard.css for
       why that is one file rather than two copies. The dialog role and label
       move onto the backdrop with it: a modal that does not say it is one is
       not announced as one, and the nav behind keeps buttons whose names
       collide with these — "Reviews" in the rail against "Review" in here. */
    <WizardBackdrop label={editCampaign ? 'Edit campaign' : 'Create campaign'} onClose={onClose}>
      <div className="wz-card" style={{ maxWidth: 1140, maxHeight: '94vh' }}>

        {/* Header */}
        <div style={{ padding: '16px 24px', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, backgroundColor: 'white' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>{editCampaign ? 'Edit Campaign' : 'Create Campaign'}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              {STEP_LABELS.map((label, i) => {
                const n = i + 1;
                const done = step > n;
                const active = step === n;
                return (
                  <React.Fragment key={label}>
                    {/* A ticked step reads as "done — click to go back to it",
                        so it does. Only backwards: skipping forward past a step
                        that is not finished lands on a screen missing what the
                        one before it was meant to supply. */}
                    <button
                      type="button"
                      onClick={() => { if (done) setStep(n); }}
                      disabled={!done}
                      aria-current={active ? 'step' : undefined}
                      title={done ? `Go back to ${label}` : undefined}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 4, border: 'none',
                        background: 'none', padding: 0, fontFamily: 'inherit',
                        cursor: done ? 'pointer' : 'default',
                      }}>
                      <div style={{ width: 20, height: 20, borderRadius: '50%', backgroundColor: done || active ? '#17191c' : '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 700, color: done || active ? 'white' : '#94a3b8', flexShrink: 0 }}>
                        {done ? '✓' : n}
                      </div>
                      <span style={{ fontSize: 10, fontWeight: active ? 600 : 400, color: active ? '#17191c' : done ? '#64748b' : '#94a3b8', whiteSpace: 'nowrap' }}>{label}</span>
                    </button>
                    {i < STEP_LABELS.length - 1 && <div style={{ width: 12, height: 1, backgroundColor: done ? '#17191c' : '#e2e8f0', flexShrink: 0, margin: '0 1px' }} />}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 4, flexShrink: 0 }}><X size={20} color="#94a3b8" /></button>
        </div>

        {/* The split: the form on the left, what it is building on the right.
            Same shell as the AI Autopilot wizard — see shared/wizard.css. */}
        <WizardSplit stage={
          /*
           * The emails themselves once there are any, and the shape of the
           * wizard before that. Real subjects, in the order they will go out
           * with the gap between them — which is the thing somebody wants to
           * check before they press send and cannot check anywhere else on
           * this screen.
           */
          <WizardFlow
            nodes={state.steps.length > 0
              ? state.steps.map((st, i) => ({
                  label: st.subject?.trim() || `Email ${i + 1}`,
                  detail: i === 0
                    ? 'Goes out first'
                    : `${st.day ?? 0} ${st.waitUnit ?? 'days'} later · ${st.condition ?? 'Always'}`,
                }))
              : STEP_LABELS.map((label, i) => ({
                  label,
                  detail: ['What it is for', 'How many emails', 'Who it comes from',
                    'Who it goes to', 'Read it, then send'][i] ?? '',
                }))}
            activeIndex={state.steps.length > 0 ? 0 : step - 1}
            caption={state.steps.length > 0
              ? <><strong>{state.steps.length} email{state.steps.length === 1 ? '' : 's'}</strong> — nothing sends until you have read every word.</>
              : <>The emails appear here as they are written.</>}
          />
        }>

        {/* ── The first question: who writes it ── */}
        {mode === null ? (
          <div style={{ flex: 1, overflowY: 'auto', padding: 'clamp(20px, 4vw, 34px) 26px' }}>
            {askingSetup ? (
              <AiCampaignSetup
                onBack={() => setAskingSetup(false)}
                onReady={s => { setAiSetup(s); setAskingSetup(false); setMode('ai'); }}
              />
            ) : cloning ? (
              <div style={{ maxWidth: 620, margin: '0 auto' }}>
                <h2 style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', margin: '0 0 5px', letterSpacing: '-0.02em' }}>Copy an existing campaign</h2>
                <p style={{ fontSize: 13.5, color: '#64748b', margin: '0 0 20px', lineHeight: 1.6 }}>
                  Everything comes across — the emails, the timing, the sender and the settings. Nothing
                  is sent until you launch it.
                </p>
                {existingCampaigns.length === 0 ? (
                  <p style={{ fontSize: 13.5, color: '#64748b' }}>
                    There is nothing to copy yet. Write one with AI or start from a template.
                  </p>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {existingCampaigns.map(c => (
                      <button key={c.id} onClick={() => cloneFrom(c)}
                        style={{ display: 'flex', gap: 11, alignItems: 'center', textAlign: 'left', padding: '12px 14px', borderRadius: 12, border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
                        <span style={{ width: 32, height: 32, borderRadius: 9, background: '#f1f3f7', display: 'grid', placeItems: 'center', color: '#64748b', flexShrink: 0 }}>
                          <Mail size={15} />
                        </span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>{c.name}</span>
                          <span style={{ display: 'block', fontSize: 11.5, color: '#94a3b8', marginTop: 2 }}>
                            {c.type} · {(c.steps?.length ?? 1)} {(c.steps?.length ?? 1) === 1 ? 'email' : 'emails'} · {c.status}
                          </span>
                        </span>
                        <ChevronRight size={15} color="#b6bcc8" />
                      </button>
                    ))}
                  </div>
                )}
                <button onClick={() => setCloning(false)}
                  style={{ marginTop: 18, padding: '10px 15px', border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff', fontSize: 13, fontWeight: 700, color: '#17191c', cursor: 'pointer' }}>
                  Back
                </button>
              </div>
            ) : (
            <div style={{ maxWidth: 680, margin: '0 auto', textAlign: 'center' }}>
              <div style={{ marginBottom: 26 }}>
                <WizardTitle
                  lead="How would you like to" accent="start?"
                  sub="Whichever you pick, you can edit every word before it goes anywhere."
                />
              </div>

              <div className="wz-stagger" style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(230px, 100%), 1fr))' }}>
                {([
                  {
                    id: 'ai', icon: Sparkles, tint: 'linear-gradient(135deg,#4f46e5,#9333ea)',
                    title: 'Write it with AI',
                    blurb: 'Pick the client, how many emails, and whether to offer a time in your diary. It writes the rest.',
                    act: () => setAskingSetup(true),
                  },
                  {
                    id: 'template', icon: LayoutTemplate, tint: '#f59e0b',
                    title: 'From a template',
                    blurb: 'A designed layout for the occasion — onboarding, a price change, a win-back — that you fill in.',
                    act: () => setPickingTemplate(true),
                  },
                  {
                    id: 'clone', icon: Copy, tint: '#3b82f6',
                    title: 'Copy an existing one',
                    blurb: 'Start from a campaign you have already sent, and change what needs changing.',
                    act: () => setCloning(true),
                  },
                  {
                    id: 'scratch', icon: Edit3, tint: '#64748b',
                    /* It opens the step-by-step writer, which starts with a
                       one-line brief — not a blank email (audit E6-9). */
                    title: 'Write it with a short brief',
                    blurb: 'Say in a sentence what it is about, then write or edit every email yourself.',
                    act: () => setMode('template'),
                  },
                ] as const).map(o => (
                  <button key={o.id} onClick={o.act} className="press"
                    style={{ textAlign: 'left', padding: 20, borderRadius: 16, border: '1.5px solid #e2e8f0', background: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
                    <div style={{ width: 38, height: 38, borderRadius: 11, display: 'grid', placeItems: 'center', background: o.tint, color: '#fff', marginBottom: 12 }}>
                      <o.icon size={17} />
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', marginBottom: 5 }}>{o.title}</div>
                    <div style={{ fontSize: 12.5, color: '#64748b', lineHeight: 1.6 }}>{o.blurb}</div>
                  </button>
                ))}
              </div>
            </div>
            )}

            {pickingTemplate && (
              <EmailTemplateGallery onApply={startFromTemplate} onClose={() => setPickingTemplate(false)} />
            )}
          </div>
        ) : (
        <>
        {/* Body */}
        <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
          <div style={{ flex: 1, overflowY: 'auto', padding: '22px 26px' }}>
            {renderStep()}
          </div>

          {/* AI sidebar (hide on last step) */}
          {!isLastStep && (
            <div style={{ width: 220, flexShrink: 0, borderLeft: '1px solid #e2e8f0', backgroundColor: '#fafafa', padding: '20px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
                  <div style={{ width: 26, height: 26, borderRadius: 7, background: '#17191c', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Sparkles size={12} color="white" />
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>AI Guidance</span>
                </div>
                <div style={{ padding: '11px 12px', backgroundColor: 'white', borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 11, color: '#374151', lineHeight: 1.7 }}>
                  {aiTips[step] || '✨ Follow the steps to build your campaign.'}
                </div>
              </div>

              {step === 4 && (
                <div>
                  {/* Was a "Benchmarks" box of fixed figures (22–28% opens,
                      3–5% clicks, Tue/Thu 10am–2pm) that read like this
                      workspace's results. Now it is this workspace's own sent
                      email campaigns, or says there are none yet. */}
                  <p style={{ fontSize: 10, fontWeight: 700, color: '#64748b', marginBottom: 7, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Your past results</p>
                  {pastResults.sent === 0 ? (
                    <div style={{ padding: '7px 9px', backgroundColor: 'white', borderRadius: 6, border: '1px solid #f1f5f9', fontSize: 10, color: '#64748b', lineHeight: 1.5 }} data-testid="wizard-no-results">
                      No email campaigns sent from this workspace yet — open and click rates appear here once one has been sent and tracked.
                    </div>
                  ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {[
                      { label: 'Emails sent',  value: pastResults.sent.toLocaleString() },
                      { label: 'Opened',       value: `${Math.round((pastResults.opened / pastResults.sent) * 100)}%` },
                      { label: 'Clicked',      value: `${Math.round((pastResults.clicked / pastResults.sent) * 100)}%` },
                    ].map(b => (
                      <div key={b.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 8px', backgroundColor: 'white', borderRadius: 6, border: '1px solid #f1f5f9' }}>
                        <span style={{ fontSize: 10, color: '#94a3b8' }}>{b.label}</span>
                        <span style={{ fontSize: 10, fontWeight: 600, color: '#374151' }}>{b.value}</span>
                      </div>
                    ))}
                  </div>
                  )}
                </div>
              )}

              <div>
                <p style={{ fontSize: 10, fontWeight: 700, color: '#64748b', marginBottom: 7, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Quick stats</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {[
                    { label: 'Total contacts', value: contacts.length.toLocaleString() },
                    { label: 'Audience size',  value: counts[state.audience].toLocaleString() },
                    { label: 'Steps',          value: state.steps.length.toString() },
                  ].map(s => (
                    <div key={s.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 8px', backgroundColor: 'white', borderRadius: 6, border: '1px solid #f1f5f9' }}>
                      <span style={{ fontSize: 10, color: '#94a3b8' }}>{s.label}</span>
                      <span style={{ fontSize: 10, fontWeight: 600, color: '#374151' }}>{s.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/*
          Footer nav.

          This was wrapped in `!isLastStep`, which hid the Back button along
          with the Next button on Review — so the last screen of a five-step
          wizard had no way back at all. The only control left was the X, which
          discards the whole campaign. Somebody who noticed a wrong sender
          address on the summary had to rebuild everything to change it.

          Next is the thing that does not belong on the last step, because the
          step's own body carries Launch and Schedule. Back always belongs.
        */}
        <div style={{ padding: '12px 24px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'white', flexShrink: 0, gap: 12, flexWrap: 'wrap' }}>
          <button onClick={() => setStep(s => Math.max(1, s - 1))} disabled={step === 1}
            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 16px', border: '1px solid #e2e8f0', borderRadius: 8, backgroundColor: 'white', cursor: step === 1 ? 'not-allowed' : 'pointer', fontSize: 13, fontWeight: 500, color: step === 1 ? '#cbd5e1' : '#374151' }}>
            <ChevronLeft size={14} /> {isLastStep ? 'Back to audience' : 'Back'}
          </button>
          <span style={{ fontSize: 11, color: '#94a3b8' }}>Step {step} of {TOTAL_STEPS}</span>
          {isLastStep ? (
            /* Keeps the row three-across so Back does not jump to the middle. */
            <span style={{ fontSize: 11, color: '#94a3b8' }}>Launch below when you are ready</span>
          ) : (
            <div style={{ display: 'flex', flex: 'column', alignItems: 'flex-end', gap: 4 }}>
              {!canNext() && canNextTooltip() && (
                <span style={{ fontSize: 11, color: '#f59e0b', marginRight: 8 }}>⚠️ {canNextTooltip()}</span>
              )}
              <button onClick={() => setStep(s => Math.min(TOTAL_STEPS, s + 1))} disabled={!canNext()}
                style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 18px', backgroundColor: canNext() ? '#17191c' : '#e2e8f0', color: canNext() ? 'white' : '#94a3b8', border: 'none', borderRadius: 8, cursor: canNext() ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 600 }}>
                {step === TOTAL_STEPS - 1 ? 'Review' : 'Next'} <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
        </>
        )}
        </WizardSplit>
      </div>
    </WizardBackdrop>
  );
}
