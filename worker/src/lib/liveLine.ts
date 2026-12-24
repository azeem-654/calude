/**
 * Talk live's line, held by a Durable Object on the testing site.
 *
 * The same shape as the web phone's line (lib/webPhone.ts), which carried live
 * voice from the owner's own browser on 2026-12-24 while Talk live, whose
 * socket ended in the ordinary Worker, had not reached Google since
 * 2026-11-14. The object also runs where it is asked to: Google answers its
 * AI only from countries it serves, and a Worker runs wherever its visitor is.
 *
 * It only holds the socket. Who may open one is decided in routes/live.ts,
 * by a one-time ticket, before this is asked; what is said is `serveLive`'s.
 * One object per ticket, so two talks never share one.
 */
import { DurableObject } from 'cloudflare:workers';
import { useWrapKey, type Env } from './db';
import { serveLive, type LiveMode } from '../routes/live';

export class LiveLine extends DurableObject<Env> {
  /* An isolate of its own: without the wrap key no stored AI key could be read. */
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => useWrapKey(env));
  }

  async fetch(req: Request): Promise<Response> {
    const h = (n: string) => req.headers.get(n) ?? '';
    const mode: LiveMode = h('X-Live-Mode') === 'assist' ? 'assist' : 'intake';
    return serveLive(this.env, { id: h('X-Live-Id'), accountId: h('X-Live-Account'), mode }, p => this.ctx.waitUntil(p));
  }
}
