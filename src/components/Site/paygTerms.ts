/**
 * Pay as you go on the price list: the words and the comparison's first column
 * (PaygPricing.tsx draws the card). Kept out of the component file so it
 * exports components only. In the incubator as `payg`; see that file.
 */
import { featureReady, featureReleased } from '../../services/features';
import { CARD_PLANS, CREDIT, creditMoney, meterOf, type CompareGroup, type MeterId, type PlanDef, type PlanTable } from '../../services/allowances';

export const PAYG_ON = featureReady('payg');

const n = (v: number) => v.toLocaleString('en-US');

/** A plan's lines without the ones no customer can use yet. */
export const releasedLines = (lines: string[]) => (featureReleased('video-studio') ? lines : lines.filter(l => !/AI Shorts?\b/.test(l)))
  .map(l => (/AI-written emails? a month/.test(l) ? `${l}, then ${creditMoney(CREDIT.email)} each if you add credit` : l));

/** Custom's offer, the same way. */
export const releasedOffer = (lines: string[]) => (featureReleased('video-studio') ? lines : lines.map(l => l.replace(/, Shorts\b/, '')));

const SOON: MeterId[] = [...(featureReleased('phone-calls') ? [] : ['voice_minutes' as const]), ...(featureReleased('protron-chrome') ? [] : ['agent_steps' as const])];

/** The comparison with pay as you go as its first column. */
export function paygComparison(table: PlanTable, compare: (plans: PlanDef[]) => CompareGroup[]): CompareGroup[] {
  const payg = table.plans.filter(p => p.kind === 'usage');
  const price: Partial<Record<MeterId, string>> = {
    ai_requests: `${creditMoney(CREDIT.price.ai_requests!)} each`, social_posts: `${creditMoney(CREDIT.price.social_posts!)} each`,
    blog_articles: `${creditMoney(CREDIT.price.blog_articles!)} each`, ai_emails: `${creditMoney(CREDIT.email)} for each one sent`,
  };
  const noteOf = (id: MeterId) => meterOf(id)!.counted;
  return compare([...payg, ...CARD_PLANS(table.plans)])
    .filter(g => g.name !== 'AI Video Studio' || featureReleased('video-studio'))
    .map(g => ({
      ...g,
      rows: g.rows.filter(r => !/\bshop\b/i.test(r.label) || featureReleased('online-shop')).map(r => {
        const values = { ...r.values };
        if (SOON.some(id => r.note === noteOf(id))) for (const k of Object.keys(values)) values[k] = 'Coming soon';
        for (const p of payg) {
          const id = (Object.keys(price) as MeterId[]).find(m => r.note === noteOf(m));
          if (id) values[p.id] = price[id]!;
          else if (/client|login address/i.test(r.label)) values[p.id] = false;
        }
        return { ...r, values };
      }),
    }));
}

export const paygNote = `Pay as you go: you add credit first, from ${creditMoney(CREDIT.packs[0])}, and it is spent as you use it. An email costs ${creditMoney(CREDIT.email)} when it is sent, which includes writing it. Emails you write yourself cost nothing to send. Reply drafts are free, up to ${n(CREDIT.freeReplies)} a month. On Agency and Agency Plus, credit is only for AI-written emails past the month’s number.`;
