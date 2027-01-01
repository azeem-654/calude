/**
 * The rules of answering (lib/clientReplies.ts), apart from everything that
 * asks a database, an AI or a mail server. Tested on their own
 * (worker/test/clientRepliesPlan.test.mts), and the browser reads them too.
 */
import { nextOpen } from './sendNetworkPlan';
import type { Who } from './peoplePlan';

/* ── What an answer is about ── */

/** What the AI may say of a message. `stop` and `auto` are decided by rules, never by it. */
export const SORTS = ['hot', 'question', 'later', 'person', 'no', 'other'] as const;
export type Sort = (typeof SORTS)[number] | 'stop' | 'auto' | '';
export const SORT_WORD: Record<Sort, string> = {
  hot: 'Interested', question: 'Has a question', later: 'Not now', person: 'Sent us to somebody else', no: 'Not interested', other: 'Something else',
  stop: 'Asked to be left alone', auto: 'Automatic answer', '': 'Not sorted',
};
export const sortOf = (v: unknown): Sort => (SORTS as readonly string[]).includes(String(v)) ? v as Sort : 'other';
/** A plain "no thank you" is finished. Writing back to it is what makes people press "spam". */
export const wantsAnswer = (s: Sort) => s !== 'no' && s !== 'stop' && s !== 'auto';

/* ── How a business workspace answers ── */

export interface Fact { id: string; text: string; /** The page it was read on; '' when the customer typed it. */ url: string }
export interface Rules {
  /** In the customer's own words: how to answer, what never to say. */
  say: string;
  /** Where somebody who wants to talk is sent: the booking page here, a link of their own, or nowhere. */
  meet: 'page' | 'link' | 'none';
  link: string;
  auto: boolean;
  /** Hours before an answer goes by itself, in which the customer can change it. */
  delay: number;
  /** One more email to an interested person who went quiet. */
  nudge: boolean;
  /** Colleagues who get a copy. */
  copies: string[];
}
export const MOST_FACTS = 20, MOST_COPIES = 3;
/** Nothing goes by itself until it is switched on. The nudge is on, because without `auto` it is only a draft. */
export const NO_RULES: Rules = { say: '', meet: 'page', link: '', auto: false, delay: 2, nudge: true, copies: [] };
const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i;
export function webLink(v: unknown): string {
  const t = clip(v, 400);
  if (!t) return '';
  try { const u = new URL(/^[a-z]+:/i.test(t) ? t : `https://${t}`); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.toString() : ''; } catch { return ''; }
}
export function cleanRules(raw: unknown): Rules {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, h = Math.round(Number(d.delay));
  return {
    say: String(d.say ?? '').replace(/[^\P{Cc}\n]+/gu, ' ').trim().slice(0, 1_500), meet: d.meet === 'link' || d.meet === 'none' ? d.meet : 'page', link: webLink(d.link),
    auto: d.auto === true, delay: Number.isFinite(h) && d.delay !== '' && d.delay !== null ? Math.min(24, Math.max(0, h)) : NO_RULES.delay, nudge: d.nudge !== false,
    copies: [...new Set((Array.isArray(d.copies) ? d.copies : []).map(x => clip(x, 200).toLowerCase()).filter(x => EMAIL.test(x)))].slice(0, MOST_COPIES),
  };
}
/** What is wrong with what was typed, and at which box. `link` is the one that would be used. */
export function rulesRefused(typed: Record<string, unknown>, r: Rules, link: string): { field: string; text: string } | null {
  if (r.meet === 'link' && !r.link) return { field: 'replies.link', text: clip(typed.link, 400) ? 'That is not a web address. It looks like calendly.com/your-name.' : 'Type the link where people pick a time.' };
  const bad = (Array.isArray(typed.copies) ? typed.copies : []).map(x => clip(x, 200)).find(x => x && !EMAIL.test(x));
  if (bad) return { field: 'replies.copies', text: `"${bad}" is not an email address.` };
  if (r.auto && !link) return { field: 'replies.meet', text: 'Choose where people book a time first. Answers go by themselves only when they can offer one.' };
  return null;
}
/** As they come from the screen. A fact keeps its page only while its words are the ones that were read there. */
export function cleanFacts(raw: unknown, was: Fact[] = []): Fact[] {
  const seen = new Set<string>(), old = new Map(was.map(f => [f.id, f])), out: Fact[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const f = (x ?? {}) as Partial<Fact>, text = clip(f.text, 240), key = text.toLowerCase(), o = old.get(String(f.id ?? ''));
    if (text.length < 3 || seen.has(key) || out.length >= MOST_FACTS) continue;
    seen.add(key);
    out.push({ id: o?.id ?? `f-${out.length}-${Math.random().toString(36).slice(2, 9)}`, text, url: o?.text === text ? o.url : '' });
  }
  return out;
}

/* ── What may be said ── */

/* Words, numbers and money signs only: a model copies the words and changes a dash, a quote mark or the space beside a tag. */
const flat = (s: string) => ` ${s.toLowerCase().normalize('NFKC').replace(/['’‘]/g, '').replace(/[^\p{L}\p{N}\p{Sc}%]+/gu, ' ').trim()} `;
/** Whether the page really says it. A model asked for a quote will also make one up. */
export const foundIn = (quote: string, page: string) => { const q = flat(quote); return q.length >= 10 && flat(page).includes(q); };
/** Pages without what stands on all of them: a menu and a footer, read seven times, leave no room for what each page says. The first keeps its own. */
export function ownWords(texts: string[]): string[] {
  const lines = texts.map(t => t.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)), on = new Map<string, number>();
  for (const p of lines) for (const l of new Set(p)) on.set(l, (on.get(l) ?? 0) + 1);
  return lines.map((p, i) => p.filter(l => !i || (on.get(l) ?? 0) < 3).join('\n'));
}

const CLAIMS = [
  /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi, /[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}/gi,
  /(?:[£$€₹¥]|\b(?:usd|gbp|eur|pkr|inr|aed|rs\.?)(?=[\s\d]))\s?\d[\d,.]*\s?(?:k|m)?\b/gi, /\b\d[\d,.]*\s?(?:%|percent\b|usd\b|gbp\b|eur\b|pkr\b|inr\b|aed\b|dollars?\b|pounds?\b|euros?\b|rupees?\b)/gi,
  /\b\d+(?:\s?(?:-|to)\s?\d+)?[\s-]?(?:hour|day|week|month|year)s?\b/gi,
];
const same = (c: string) => flat(c).replace(/[\s,]/g, '').replace(/percent$/, '%').replace(/(hour|day|week|month|year)s$/, '$1').replace(/-(?=(hour|day|week|month|year)$)/, '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[./?!]+$/, '');
const claims = (text: string) => { let rest = text; const out: string[] = []; for (const re of CLAIMS) rest = rest.replace(re, m => { out.push(m.trim()); return ' '; }); return out; };
/** Prices, percentages, periods, links and addresses in `text` that are nowhere in what we know. */
export function unbacked(text: string, known: string): string[] {
  const ok = new Set(claims(known).map(same));
  return [...new Set(claims(text).filter(c => !ok.has(same(c))).map(c => c.replace(/[.,?!]+$/, '')))].slice(0, 5);
}
/** Square brackets left to fill in. */
export const gapIn = (body: string): string => /\[[^\]\n]{2,80}\]|\{\{/.exec(body)?.[0] ?? '';

/** Answers that go by themselves in one conversation. Two machines being polite to each other would never stop. */
export const MOST_ALONE = 3;
/** Why this draft waits for the customer although automatic answers are on. '' when it may go. */
export function holdsBack(o: { sort: Sort; body: string; gap: string; known: string; link: string; alone: number }): string {
  if (!o.link) return 'There is no booking page or link to offer them.';
  if (o.sort !== 'hot' && o.sort !== 'question') return 'Only interested people and questions are answered by themselves.';
  if (o.alone >= MOST_ALONE) return `${MOST_ALONE} answers went to them by themselves already. This one is yours.`;
  if (!o.body) return 'No answer is written yet.';
  if (o.gap || gapIn(o.body)) return 'They ask something your facts do not answer.';
  const no = unbacked(o.body, o.known);
  return no.length ? `It says ${no.map(x => `"${x}"`).join(' and ')}, which is not in your facts.` : '';
}

/** So many working days on, at the same hour where they are. */
export function workingDaysOn(at: number, zone: string, days: number): number {
  let t = nextOpen(at, zone || 'UTC', 9, 17);
  for (let i = 0; i < days; i++) t = nextOpen(t + 86_400_000, zone || 'UTC', 9, 17);
  return t;
}
export const QUIET_DAYS = 2;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** An answer looks like one: what was typed, and whose business it is. They wrote to us, so it carries no "why you get this". */
export function dressAnswer(body: string, who: string): { html: string; text: string } {
  const html = esc(body).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, u => `<a href="${u}">${u}</a>`).replace(/\n/g, '<br>');
  return { text: `${body}\n\n--\n${who}`, html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5">${html}</div><p style="margin-top:28px;font-family:Arial,sans-serif;font-size:12px;color:#667">${esc(who)}</p>` };
}

/* ── Files ── */

export const MOST_FILES = 3, FILE_BYTES = 5 * 1024 * 1024;
/** Mail servers throw away the whole email when one of these is on it. */
export const badFile = (name: string) => /\.(exe|com|scr|bat|cmd|msi|js|jse|vbs|vbe|ps1|jar|hta|lnk|iso|reg|wsf|cpl|dll)$/i.test(name.trim());

/* ── What the screens are handed ── */

export type Box = 'open' | 'hot' | 'all';
export interface TalkView {
  id: string; name: string; email: string; campaign: string; campaignId: string; sort: Sort; why: string; open: boolean; unread: boolean; at: string; /** Their last words, shortened. */ said: string;
  /** Being read and answered in draft just now. */ reading: boolean; drafted: '' | 'answer' | 'nudge'; autoAt: string; error: string;
}
export interface Line {
  id: string; us: boolean; kind: 'first' | 'follow' | 'you' | 'auto' | 'nudge' | 'reply' | 'stop' | 'away'; at: string; who: string; subject: string; body: string;
  /** Of ours: sent, or not, and why. */ status: string; error: string; files: { name: string; size: number; kept: boolean }[];
}
export interface TalkOpen extends TalkView {
  lines: Line[]; /** The message a typed answer is for. */ last: string; to: string; draft: string; used: Fact[]; gap: string; /** In the draft and in no fact. */ unbacked: string[]; waitWhy: string;
  /** '' when they may be answered. */ no: string;
  person: { name: string; role: string; phone: string; website: string; address: string; category: string; about: string; who: Who | null };
  link: string; auto: boolean; /** Whether an email can leave at all. */ canSend: boolean;
}
export interface RulesView { rules: Rules; facts: Fact[]; factsAt: string; site: string; /** Their booking page here, when there is one. */ page: string }
