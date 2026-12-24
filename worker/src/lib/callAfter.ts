/**
 * What the tools of the later calls do: following up a quotation, the calls
 * before the team arrives, "is the job finished?" and the review. When those
 * calls are due is lib/callLater.ts.
 *
 * Loaded only when one of these is needed (lib/callFlow.ts runTool), so the
 * booking call and the three-way call do not depend on it.
 */
import { nowIso } from './db';
import { recordEvent } from './engagement';
import { hasConsent } from './smsConsent';
import { enqueue, markStep, ownerOf, tellOwner } from './callQueue';
import { textCustomer, type LiveCall } from './callFlow';
import { monthlyCall } from './callLater';
import { loadQuote, quoteLink } from './serviceQuotes';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function runAfterTool(c: LiveCall, name: string, a: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { env, accountId, journey: j, settings: s } = c;
  if (!j) return { ok: false, says: 'There is no customer on this call.' };
  const who = j.name || j.phone;
  switch (name) {
    case 'quote_answer': {
      const words = clip(a.words, 600) || 'nothing clear';
      await recordEvent(env, accountId, { kind: 'call.feedback', personId: j.person_id, refId: j.id, summary: `${who} about the quotation: “${words.slice(0, 320)}”` });
      await tellOwner(env, accountId, j, a.wants_owner === true ? 'A question about your quotation' : 'About your quotation', `${who}: “${words}”`, a.wants_owner === true, c.wait);
      return { ok: true, says: a.wants_owner === true ? 'The owner has been told and will be in touch. Say so.' : 'Noted. Thank them.' };
    }
    case 'save_referral': {
      const words = clip(a.words, 600) || 'no details', name = clip(a.name, 120);
      await recordEvent(env, accountId, { kind: 'call.feedback', personId: j.person_id, refId: j.id, summary: `${who} knows somebody who may need you${name ? `: ${name}` : ''}: “${words.slice(0, 300)}”` });
      await tellOwner(env, accountId, j, 'A referral', `${who} knows somebody who may need you${name ? `, ${name}` : ''}: “${words}”. They have not agreed to AI calls, so none will be made to them.`);
      return { ok: true, says: 'The owner has been told. Thank them, and ask them to pass on the business’s name.' };
    }
    case 'text_quote_link': {
      const q = j.quote_id ? await loadQuote(env, accountId, j.quote_id) : null;
      if (!q?.sent_at) return { ok: false, says: 'There is no quotation to send. Say the owner will be in touch.' };
      if (!(await hasConsent(env, accountId, j.phone))) return { ok: false, says: 'There is no permission to text them. Say it is in their email.' };
      const sent = await textCustomer(c, `here is your quotation ${q.number} again: ${quoteLink(env, q)}`);
      return { ok: sent, says: sent ? 'The link was sent by text.' : 'The text could not be sent. Say the owner will be in touch.' };
    }
    case 'confirm_visit':
      await markStep(env, accountId, j.id, 'coordinated');
      await tellOwner(env, accountId, j, 'Visit confirmed', `${who} confirmed the visit.`);
      return { ok: true, says: 'Confirmed. Thank them and say goodbye.' };
    case 'ask_to_move':
      await tellOwner(env, accountId, j, 'Customer asks to move the visit', `${who} asked for another time: ${clip(a.wish, 300) || 'they did not say when'}. Nothing has been changed.`, true, c.wait);
      return { ok: true, says: 'The owner has been told and will confirm a new time. Do not promise one.' };
    case 'job_finished': {
      await env.DB.prepare("UPDATE crm_journeys SET status = 'job done', updated_at = ? WHERE id = ? AND account_id = ?").bind(nowIso(), j.id, accountId).run();
      await monthlyCall(env, j);
      if (a.ask_review !== true) return { ok: true, says: 'Noted. No review call will be made.' };
      await enqueue(env, { accountId, journey: j, purpose: 'customer_review', to: j.phone, dueMs: Date.now() + 60_000, key: `customer_review:${j.id}` });
      return { ok: true, says: `You will ring ${who} in about a minute to ask how it went.` };
    }
    case 'job_not_finished': {
      const mins = Math.min(10_080, Math.max(30, Number(a.ask_again_minutes) || 1440));
      const due = Date.now() + mins * 60_000;
      const owner = ownerOf(j, s);
      if (owner.phone) await enqueue(env, { accountId, journey: j, purpose: 'owner_job_done', to: owner.phone, dueMs: due, key: `owner_job_done:${j.id}:${new Date(due).toISOString().slice(0, 16)}` });
      return { ok: true, says: `You will ask again in ${mins >= 1440 ? `${Math.round(mins / 1440)} day(s)` : `${mins} minutes`}.` };
    }
    case 'save_feedback': {
      const words = clip(a.words, 1000);
      await recordEvent(env, accountId, { kind: 'call.feedback', personId: j.person_id, refId: j.id, summary: `${who} said: “${words.slice(0, 340)}”`, detail: { words, problem: a.problem === true } });
      if (a.problem === true) await tellOwner(env, accountId, j, 'A customer is not happy', `${who}: “${words}”`, true, c.wait);
      return { ok: true, says: a.problem === true ? 'Saved, and the owner has been told today. Say sorry and that they will be in touch.' : 'Saved. Thank them.' };
    }
    case 'text_review_link': {
      if (!s.reviewLink) return { ok: false, says: 'There is no review link set up. Thank them anyway.' };
      if (!(await hasConsent(env, accountId, j.phone))) return { ok: false, says: 'There is no permission to text them. Thank them anyway.' };
      const sent = await textCustomer(c, `thank you. If you would like to leave an honest review, here is the link: ${s.reviewLink}`);
      if (sent) await markStep(env, accountId, j.id, 'reviewed');
      return { ok: sent, says: sent ? 'The link was sent by text.' : 'The text could not be sent. Thank them anyway.' };
    }
    default: return { ok: false, says: 'There is no such tool.' };
  }
}
