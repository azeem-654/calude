/**
 * The questions a visitor has between "this looks right" and pressing the
 * button. Every answer is true of the running product — the trial and its end
 * (lib/trial.ts), drafts and approvals (Autopilot guardrails), where prospects
 * come from (AI Prospecting), and security (docs/SECURITY.md §7 wording).
 */
import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { AI_CREDITS_GUIDE } from '../../services/allowances';
import { featureReady } from '../../services/features';

/* Answers name only what this host's app offers: the online shop and AI
   Shorts are in the incubator (docs/INCUBATOR.md) and off on the live site. */
const shop = featureReady('online-shop');
const shorts = featureReady('video-studio');

export interface FaqItem { q: string; a: string }

const FAQ: FaqItem[] = [
  {
    q: 'What happens after I sign up?',
    a: 'If you made a plan with Find my solution, your AI Autopilot business workspace is built straight away from your answers — its workflows, schedules and first outputs — and you land in it, not on an empty dashboard. Otherwise you describe what you want in one sentence and it is built the same way.',
  },
  {
    q: 'Do I need a credit card?',
    a: 'No. Every account starts with 7 days free and no card. When the trial ends you choose a plan to keep the AI and the automations running; your records, mailbox and anything you made stay yours, and you can export them from Settings at any time.',
  },
  {
    q: 'Will it email or text anybody without me?',
    a: 'No. Anything that emails or texts starts as a draft, and new prospects are proposed in batches that wait for your approval. What each business workspace may do on its own is a setting you can see and change.',
  },
  {
    q: 'What do I need to connect?',
    a: `Only what your plan uses. Content, workflows, the CRM and the AI work as soon as you sign up. Sending email needs your own mailbox (Gmail, Microsoft 365, Brevo or any SMTP); texts need a number${shop ? '; a shop needs a payment account' : ''}. The plan tells you which, before you sign up.`,
  },
  {
    q: 'Is the AI included?',
    a: 'Yes — no key of your own, no separate AI subscription. It reads your request, writes the workflows and the content, and every step it makes is shown to you before it runs. Each plan includes a monthly number of AI credits.',
  },
  {
    q: 'What is an AI credit?',
    a: AI_CREDITS_GUIDE,
  },
  {
    q: 'Where do new leads come from?',
    a: 'AI Prospecting asks our business contacts database first, then open business directories, then the businesses’ own websites. It checks every address before it is used, and every lead says where it came from.',
  },
  {
    q: 'Can I resell it to my own clients?',
    a: 'Yes. Each client gets their own workspace under your name and logo, and you set your own price. How many clients depends on your plan.',
  },
  {
    q: 'What happens when I reach a plan’s allowance?',
    a: `That one thing waits — a new business workspace, the month’s next ${shorts ? 'Short or post' : 'post'} — and the app says which allowance it is, how much is used and which plan raises it. Everything you made stays, nothing is charged extra, and monthly allowances start again on the 1st. Plan & billing shows what is left.`,
  },
  {
    q: 'Is my business data safe?',
    a: 'Each workspace is separated from every other and every request is checked on the server. Passwords are hashed, the credentials you connect are encrypted and never shown back to a browser, and you can export or delete your data. The Security & Privacy page lists exactly what goes where.',
  },
];

/** `items` and `title`: a trade page asks its own questions, in the same section. */
export default function FaqSection({ items = FAQ, title }: { items?: FaqItem[]; title?: ReactNode } = {}) {
  return (
    <section className="dc-faq" id="faq" aria-label="Questions">
      <div className="dc-chapter-head">
        <span className="dc-eyebrow">Questions</span>
        <h2>{title ?? <>Before you <em>start.</em></>}</h2>
      </div>
      <div className="dc-faq-list">
        {items.map(f => (
          <details key={f.q} className="dc-faq-item">
            <summary><span>{f.q}</span><Plus size={18} aria-hidden="true" /></summary>
            <p style={{ whiteSpace: 'pre-line' }}>{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
