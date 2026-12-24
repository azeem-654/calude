/**
 * The first message to a customer: drafted by the AI from the business's own
 * call settings, read by the owner, and sent when they press Send. By email
 * from the workspace's mailbox (lib/deliver.ts), and by text only to somebody
 * who agreed to texts.
 */
import type { Env } from './db';
import { aiBudget, aiRefund, askGemini, loadAiKey } from './ai';
import { canSend, deliver, fromAddressOf } from './deliver';
import { recordEvent } from './engagement';
import { hasConsent } from './smsConsent';
import { isSuppressed, unsubscribeUrl } from './suppression';
import { callOrigin, loadCallSettings, markStep, tellOwner, textPerson, type JourneyRow } from './callQueue';
import { loadMailbox } from '../routes/mailbox';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function draftFirst(env: Env, j: JourneyRow): Promise<{ ok: true; subject: string; body: string; text: string } | { ok: false; error: string }> {
  const s = await loadCallSettings(env, j.account_id);
  if (!s.company) return { ok: false, error: 'Save your company’s name in the set-up first.' };
  const key = await loadAiKey(env, j.account_id);
  if (!key) return { ok: false, error: 'No AI key can write this. You can write it yourself.' };
  const no = await aiBudget(env, j.account_id);
  if (no) return { ok: false, error: no };
  const r = await askGemini(key, [
    `Write a short first email from ${s.company} to ${j.name || 'a customer'}, who asked about: ${j.need || 'its services'}.`,
    s.services ? `What the business does: ${s.services}` : '', s.area ? `Where it works: ${s.area}` : '', s.ownerName ? `Sign it from ${s.ownerName}, ${s.company}.` : `Sign it from ${s.company}.`,
    'Under 90 words, plain and friendly. Say that the business’s AI assistant will phone them to agree a time to talk. Invent nothing: no prices, dates, offers, reviews, years in business or guarantees that are not above.',
    'Also write a text message of the same news, under 200 characters, no web address.',
    'Answer with JSON only: {"subject": string, "body": string, "text": string}. Use \\n between paragraphs.',
  ].filter(Boolean).join('\n'), 0.5, { json: true, module: 'call-notes', accountId: j.account_id, fast: true, timeoutMs: 12_000 });
  if (!r.ok) { await aiRefund(env, j.account_id); return { ok: false, error: r.error }; }
  try {
    const v = JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1)) as Record<string, unknown>;
    const out = { ok: true as const, subject: clip(v.subject, 150), body: clip(v.body, 3000), text: clip(v.text, 300) };
    if (out.subject && out.body) return out;
  } catch { /* below */ }
  await aiRefund(env, j.account_id);
  return { ok: false, error: 'The AI’s answer could not be read. Try again, or write it yourself.' };
}

export async function sendFirst(env: Env, j: JourneyRow, d: { subject: unknown; body: unknown; text: unknown }, by: string, later?: (p: Promise<unknown>) => void): Promise<{ ok: boolean; says: string; field?: string }> {
  const subject = clip(d.subject, 150).replace(/[\r\n]+/g, ' '), body = clip(d.body, 5000), words = clip(d.text, 300);
  if (!subject) return { ok: false, says: 'Give the email a subject.', field: 'cw.subject' };
  if (body.length < 10) return { ok: false, says: 'Write the message.', field: 'cw.body' };
  const s = await loadCallSettings(env, j.account_id);
  const via: string[] = [], not: string[] = [];
  /* Side by side: a mail provider that takes forty seconds must not hold back the text. */
  const byEmail = async () => {
    if (!j.email) not.push('there is no email address');
    else if (await isSuppressed(env, j.account_id, j.email)) not.push('they unsubscribed from your emails');
    else {
      const mb = await loadMailbox(env, j.account_id).catch(() => null);
      if (!canSend(mb)) not.push('no mailbox is set up to send email');
      else {
        const unsub = await unsubscribeUrl(env, j.account_id, j.email, j.id);
        const html = body.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('') + (unsub ? `<p style="font-size:12px;color:#6b7280">You can <a href="${esc(unsub)}">stop these emails</a> at any time.</p>` : '');
        const r = await deliver(mb, { fromName: s.company || mb.from.name, fromEmail: fromAddressOf(mb), to: j.email, subject, html, replyTo: mb.from.replyTo || undefined, unsubscribeUrl: unsub || undefined });
        if (r.ok) via.push(`email to ${j.email}`); else not.push(`the email was refused (${r.error.slice(0, 120)})`);
      }
    }
  };
  const byText = async () => {
    if (words) {
      if (!(await hasConsent(env, j.account_id, j.phone))) not.push('they have not agreed to text messages');
      else {
        const t = await textPerson(env, j, 'customer', `${s.company}: ${words} Reply STOP to opt out.`);
        if (t.ok) via.push('text message'); else not.push(`the text was not sent (${t.error})`);
      }
    }
  };
  const mailing = byEmail().catch(e => { not.push(`the email failed (${String(e).slice(0, 120)})`); });
  await byText();
  const waiting = later && via.length
    ? !(await Promise.race([mailing.then(() => true), new Promise<boolean>(r => setTimeout(() => r(false), 4_000))])) : (await mailing, false);
  if (waiting) {
    /* The screen has its answer; an email that then fails is told in the app, never lost. */
    const before = not.length;
    later?.(mailing.then(() => (not.length > before ? tellOwner(env, j.account_id, j, 'An email was not sent', `${j.name || j.phone}: ${not.slice(before).join('; ')}.`) : undefined)).catch(() => undefined));
  }
  if (!via.length) return { ok: false, says: `Nothing was sent: ${not.join(' and ')}.` };
  await markStep(env, j.account_id, j.id, 'written');
  await recordEvent(env, j.account_id, { kind: 'call.written', personId: j.person_id, refId: j.id, summary: `${by} wrote to ${j.name || j.phone} by ${via.join(' and ')}: “${subject}”`, detail: { subject, body, text: words, link: callOrigin(env) } });
  return { ok: true, says: `Sent by ${via.join(' and by ')}.${waiting ? ' The email is still leaving; you will be told if it is refused.' : ''}${not.length ? ` Not everything: ${not.join('; ')}.` : ''}` };
}
