/**
 * Quote follow-ups and the deal a quote belongs to (docs/CONSTRUCTION-PLAN.md,
 * Release 4; the spec's "Follow-up: reminders on days 1, 3, 7, 14 and 30 until
 * the client replies, accepts or declines").
 *
 * Pure: the schedule arithmetic and the pipeline edit. The cron that sends is
 * routes/quoteFollowups.ts; what counts as "they replied" lives there too,
 * because it reads D1.
 */
import { samePhone } from './leadHook';

/** The spec's days, counted from the moment the quote was sent. */
export const DEFAULT_FOLLOWUP_DAYS = [1, 3, 7, 14, 30];

/* The Steel construction snapshot's own ids (lib/snapshots.ts keeps them on
   install): when the owner has not chosen a pipeline, the one they installed
   from us is the one meant — and if it is not installed, nothing moves. */
export const SNAPSHOT_PIPELINE = 'snap-construction-pipeline';
export const SNAPSHOT_SENT = 'snap-construction-quoted';
export const SNAPSHOT_WON = 'snap-construction-won';

/**
 * Days as the owner typed them: whole days 1–90, ascending, no repeats, at
 * most eight. Blank means the spec's five — an empty schedule is "off", which
 * is its own switch, not a list nobody can see is empty.
 */
export function cleanDays(raw: unknown): number[] {
  const list = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,]+/) : [])
    .map(x => Math.round(Number(x))).filter(n => Number.isFinite(n) && n >= 1 && n <= 90);
  const out = [...new Set(list)].sort((a, b) => a - b).slice(0, 8);
  return out.length ? out : [...DEFAULT_FOLLOWUP_DAYS];
}

/**
 * Which reminder is due: the latest step whose day has come, when it is
 * beyond the ones already sent. A run that was missed for days sends only the
 * newest due — three reminders in one morning reads as a machine gone wrong
 * (the same rule as the site invoice reminders). 0 = nothing due.
 */
export function dueStep(sentAt: string, days: number[], done: number, now: number): number {
  const t = Date.parse(sentAt);
  if (!Number.isFinite(t)) return 0;
  let step = 0;
  days.forEach((d, i) => { if (now >= t + d * 86_400_000) step = i + 1; });
  return step > done ? step : 0;
}

/* ── Moving the client's deal ── */

type Rec = Record<string, unknown>;
export interface DealMatch { contactIds: string[]; phone: string; email: string }
export type DealMove =
  | { ok: true; next: string; dealId: string; from: string; to: string }
  | { ok: false; why: string };

/**
 * Move the client's open deal on `pipelineId` to `stageId`, forward only: a
 * deal already past it (In production, Handed over) is never pulled back by a
 * late reminder or a re-sent version. The deal is the client's when its
 * contact is theirs, or its phone or email is; the newest such deal wins.
 * `won` also marks it won at the accepted total, as the board's own "Mark
 * won" does (src/services/contactDeals.ts closeDeal).
 */
export function moveClientDeal(current: string | null, pipelineId: string, stageId: string, m: DealMatch, now: string, note: string, won?: { value: number }): DealMove {
  let pipes: Rec[];
  try { pipes = JSON.parse(current || '[]') as Rec[]; } catch { return { ok: false, why: 'the pipelines could not be read' }; }
  if (!Array.isArray(pipes)) return { ok: false, why: 'the pipelines could not be read' };
  const pipe = pipes.find(p => String(p.id) === pipelineId);
  if (!pipe) return { ok: false, why: 'that pipeline is not in this workspace' };
  const stages = Array.isArray(pipe.stages) ? pipe.stages as Rec[] : [];
  const to = stages.findIndex(s => String(s.id) === stageId);
  if (to < 0) return { ok: false, why: `the stage chosen is no longer on ${String(pipe.name ?? 'the pipeline')}` };

  const email = m.email.trim().toLowerCase();
  const mine = (d: Rec) => (d.status ?? 'active') === 'active' && (
    (!!d.contactId && m.contactIds.includes(String(d.contactId)))
    || (!!m.phone && !!d.contactPhone && samePhone(String(d.contactPhone), m.phone))
    || (!!email && String(d.contactEmail ?? '').toLowerCase() === email));
  let best: { at: number; created: number; deal: Rec } | null = null;
  stages.forEach((s, i) => {
    for (const d of Array.isArray(s.deals) ? s.deals as Rec[] : []) {
      if (!mine(d)) continue;
      const created = Date.parse(String(d.createdAt ?? '')) || 0;
      if (!best || created > best.created) best = { at: i, created, deal: d };
    }
  });
  if (!best) return { ok: false, why: `no open deal for this client on ${String(pipe.name ?? 'the pipeline')}` };
  const { at, deal } = best as { at: number; created: number; deal: Rec };
  const target = stages[to];
  if (at >= to) return { ok: false, why: `the deal is already at ${String(stages[at].name ?? 'a later stage')}` };

  const from = stages[at];
  from.deals = (from.deals as Rec[]).filter(d => d !== deal);
  const moved: Rec = {
    ...deal, stage: String(target.name ?? target.id), lastStageChangedAt: now,
    activity: [{ id: `da-${Date.parse(now) || 0}`, text: note.slice(0, 200), timestamp: now }, ...(Array.isArray(deal.activity) ? deal.activity as Rec[] : [])].slice(0, 50),
    ...(won ? { status: 'won', probability: 100, closedAt: now, ...(won.value > 0 ? { value: won.value } : {}) } : {}),
  };
  target.deals = [moved, ...(Array.isArray(target.deals) ? target.deals as Rec[] : [])];
  return { ok: true, next: JSON.stringify(pipes), dealId: String(deal.id), from: String(from.name ?? ''), to: String(target.name ?? '') };
}
