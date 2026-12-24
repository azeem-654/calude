/**
 * /api/ai.php — the browser's AI calls, made from here.
 *
 * ── Why ──
 *
 * Nine older tools (review replies, inbox drafts, Social Creator, SEO, blog
 * planning and writing, pipeline and strategy suggestions, marketing plans)
 * called Gemini straight from the page, with an API key kept in the
 * browser's localStorage — readable by any script on the page, shared by
 * every workspace opened in that browser, and sent to Google in the URL. The
 * rule in CLAUDE.md is that every third-party call is made from the Worker.
 *
 * So the page sends the request body it always built, and this adds the key
 * (the workspace's own, else the operator's — `loadAiKey`), chooses the
 * model (`modelsFor`), and answers with Gemini's own response shape, so the
 * callers' parsing did not have to change.
 *
 * ── Limits ──
 *
 * Anyone signed in can reach this, and it spends the operator's quota, so it
 * is bounded: a request size, the fields that may be passed through (no tools
 * — web search costs extra and is used only where the server decides), and a
 * budget per workspace per hour and per day.
 *
 * AI Shorts' video analysis is the one exception left in the browser: it
 * uploads the video itself to Google's file store, which is far larger than a
 * Worker request may be.
 */
import { findPhi, phiRefusal } from '../lib/phiGuard';
import { fail, json } from '../lib/http';
import { canAccess, userFromToken, type Env } from '../lib/db';
import { cleanJob, jobMayFinish, jobTouch } from '../lib/aiJobs';
import { AI_BUSY, aiBase, askWorkersAi, forGemma, googleHeaders, isGemma, jsonOnly, loadAiKey, modelsFor, thinkingFor, trialRefusal, withThinkingRoom } from '../lib/ai';
import { capRefusal, recordAiUse } from '../lib/aiUsage';
import { moduleOf, taskOf } from '../lib/aiTasks';
import { hasInstallKeys, poolKeysFor, withFailover } from '../lib/aiPool';
import { isOpenRouterKey, askOpenRouter, fromGeminiRequest, asGeminiResponse } from '../lib/openrouter';
import { check as allowance, record, refusalBody } from '../lib/allowanceStore';

interface AiReq {
  token?: string;
  accountId?: string;
  action?: string;
  /** The product module asking (lib/aiTasks.ts MODULES): picks the models, and is counted under. */
  module?: string;
  /** A multi-call job's id (lib/aiJobs.ts): once started, it finishes past the month's allowance. */
  job?: string;
  /** Protron's chat only: the answer as Server-Sent Events, word by word. */
  stream?: boolean;
  request?: {
    contents?: unknown;
    generationConfig?: Record<string, unknown>;
    systemInstruction?: unknown;
  };
}

const MAX_BYTES = 6_000_000;
const CONFIG_KEYS = new Set(['temperature', 'topP', 'topK', 'maxOutputTokens', 'responseMimeType', 'responseSchema', 'candidateCount', 'stopSequences']);

/* The page waits 120 s (src/lib/gemini.ts aiFetch). Stop starting model
   attempts in time to answer before that, and never let one attempt run past
   it — otherwise a slow chain ends in the page's own "took too long" with the
   server still working, and the answer is thrown away. */
const ANSWER_BY_MS = 105_000;

/**
 * Somebody is waiting in a chat for these (owner, 2026-11-14: "the reply
 * speed of this chatbot is very slow", against live talk answering at once).
 * Gemini 2.5+ "thinks" before answering by default, which was most of the
 * wait on a three-sentence reply. So thinking is turned down (lib/ai.ts
 * `thinkingFor`: a budget of 0 on 2.5, the lowest level on newer models) and
 * each model gets 20 s before the next is tried. A model that refuses the
 * setting is asked again without it, so this can only make a reply faster.
 * The instruction writer (`protron-plan`) keeps its thinking: it is one call,
 * and its quality is what AI Autopilot builds from.
 */
const FAST_MODULES = new Set(['protron']);

/*
 * And they answer within this, or not at all (owner, 2026-11-14, after the
 * thinking change: "one message to reply takes around 3 to 4 minutes"). With
 * the free quotas spent, the 105 s walk across every key and model *was* the
 * wait — on top of a voice message's own. A chat reply that cannot come in
 * 26 s says so, and the page asks its standard question at once
 * (protron/intake.ts REPLY_WITHIN_MS, 30 s, a little after this); the keys
 * that failed are resting by then, so the next reply goes straight to one
 * that answers. Each model gets 12 s: a 900-token JSON reply on Flash with
 * thinking off takes 3–6.
 */
const FAST_ANSWER_BY_MS = 26_000;
const FAST_MODEL_MS = 12_000;

/*
 * Which model on which key said "limit" lately, per isolate. A key's best
 * model over its day's limit refused every message first, and that refusal
 * came out of the same 26 s (2026-12-24: 13 of 13 on one key). It is asked
 * again after ten minutes, and always when nothing else is left to ask.
 */
const LIMITED_MS = 10 * 60_000;
const limited = new Map<string, number>();
const isLimited = (key: string, model: string) => (limited.get(`${key}|${model}`) ?? 0) > Date.now();
function noteLimited(key: string, model: string) {
  if (limited.size > 300) limited.clear();
  limited.set(`${key}|${model}`, Date.now() + LIMITED_MS);
}

export async function handleAi(req: Request, env: Env): Promise<Response> {
  const started = Date.now();
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return fail('That request is too large for the AI.', 413);
  let d: AiReq;
  try { d = JSON.parse(raw) as AiReq; } catch { return fail('That was not a valid request.'); }

  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this needs a current session.', 401, { code: 'unauthorised' });
  const accountId = String(d.accountId ?? '').trim();
  if (!accountId || !(await canAccess(env.DB, user, accountId))) return fail('That workspace is not yours.', 403);
  if (d.action !== 'generate') return fail('Unknown action.');

  const contents = d.request?.contents;
  if (!Array.isArray(contents) || !contents.length) return fail('There was nothing for the AI to read.');

  /* Patient details are never sent to the AI: the AI provider is not covered
     by a business associate agreement (docs/HIPAA-LAUNCH-BLOCKERS.md). Only
     the text parts are read — a picture's base64 is not text and could
     match a pattern by chance. */
  const said = contents.flatMap(c => {
    const parts = (c as { parts?: unknown })?.parts;
    return Array.isArray(parts) ? parts.map(p => (p as { text?: unknown })?.text).filter((t): t is string => typeof t === 'string') : [];
  }).join('\n');
  const phi = phiRefusal(findPhi(said), 'the AI');
  if (phi) return fail(phi, 200, { code: 'phi' });

  /* The owner's caps for this workspace (lib/aiUsage.ts) — the same ones the server routes use. */
  const capped = await capRefusal(env, accountId);
  if (capped) return fail(capped.message, 429, { code: capped.code });
  const module = moduleOf(d.module);
  const task = taskOf(module);

  const ended = await trialRefusal(env, accountId);
  if (ended) return fail(ended, 402, { code: 'trial_ended' });

  /* The plan's monthly AI requests. Asked here, counted below only once the
     AI has answered — a request Google refused was not a request served. */
  const room = await allowance(env, accountId, 'ai_requests', 1, {});
  /* A job the screen started inside the allowance finishes past it
     (lib/aiJobs.ts) and is told afterwards, with `creditsOut`. */
  const job = cleanJob(d.job);
  let creditsOut = '';
  if (!room.ok) {
    if (!(await jobMayFinish(env, accountId, job))) return fail(room.message, 402, refusalBody(room));
    creditsOut = room.message;
  }
  await jobTouch(env, accountId, job);

  const key = await loadAiKey(env, accountId);
  if (!key) return fail('The AI is not available on this install right now.', 200, { code: 'no_ai' });

  const generationConfig = Object.fromEntries(
    Object.entries(d.request?.generationConfig ?? {}).filter(([k]) => CONFIG_KEYS.has(k)),
  );
  const payload = JSON.stringify({
    contents,
    ...(Object.keys(generationConfig).length ? { generationConfig } : {}),
    ...(d.request?.systemInstruction ? { systemInstruction: d.request.systemInstruction } : {}),
  });

  /* On each of the install's keys in turn while the failure is the key's —
     a limit, a refusal, Google down for it (lib/aiPool.ts) — so a customer
     is answered by the next key rather than shown the first one's error. */
  const fast = FAST_MODULES.has(module);
  const answerBy = fast ? FAST_ANSWER_BY_MS : ANSWER_BY_MS;
  /* `turnDown`: thinking switched down (FAST_MODULES). Either way the cap
     the page asked for is kept for the answer itself (lib/ai.ts
     `withThinkingRoom`). */
  const payloadFor = (model: string, turnDown: boolean) => {
    const p = JSON.parse(payload) as { generationConfig?: Record<string, unknown> };
    const gen = { ...(p.generationConfig ?? {}), ...(turnDown ? { thinkingConfig: thinkingFor(model) } : {}) };
    return JSON.stringify({ ...p, generationConfig: withThinkingRoom(gen, model, turnDown) });
  };

  let allKeysDown = false;
  const answered = await withFailover<Response>(key, async k => {
    /* An OpenRouter key: the same request through its adapter, answered in Gemini's shape. */
    if (isOpenRouterKey(k)) {
      const q = fromGeminiRequest(JSON.parse(payload));
      if (!q) return { ok: false, status: -2, error: 'nothing to send', value: fail('There was nothing to ask the AI.') };
      const left = answerBy - (Date.now() - started);
      if (left < (fast ? 4_000 : 8_000)) return { ok: false, status: -2, error: 'out of time', value: fail(AI_BUSY, 200, { code: 'ai_busy' }) };
      const r = await askOpenRouter(k, { ...q, timeoutMs: Math.min(fast ? FAST_MODEL_MS : 40_000, left), task, module, accountId });
      if (r.ok) {
        await record(env, accountId, 'ai_requests', `ai-${crypto.randomUUID()}`, 1, room.standing);
        return { ok: true, value: json({ success: true, response: asGeminiResponse(r.value.text), ...(creditsOut ? { creditsOut } : {}) }) };
      }
      return { ok: false, status: r.status, error: r.error, value: fail(r.value.error) };
    }
    let lastStatus = -1; let lastError = '';
    const models = await modelsFor(k, task);
    const free = models.filter(m => !isLimited(k, m));
    for (const model of free.length ? free : models) {
      const left = answerBy - (Date.now() - started);
      /* -2: not this key's fault — nothing is rested, and the next key stops here too. */
      if (left < (fast ? 4_000 : 8_000)) return { ok: false, status: -2, error: 'out of time', value: fail(AI_BUSY, 200, { code: 'ai_busy' }) };
      let res: Response;
      /* Gemma takes the request without JSON mode or a system instruction (lib/ai.ts forGemma). */
      const gemma = isGemma(model);
      /* Streamed for a chat somebody is watching (FAST_MODULES only): the first
         words reach the page in about a second, as the live talk's do, rather
         than after the whole answer is written (the owner, 2026-11-15). The
         failover still works — a refusal arrives as a status before any text. */
      const streaming = fast && d.stream === true && !gemma;
      const ask = (body: string) => fetch(`${aiBase()}/v1beta/models/${model}:${streaming ? 'streamGenerateContent?alt=sse' : 'generateContent'}`, {
        method: 'POST', headers: googleHeaders(k, { 'Content-Type': 'application/json' }), body, signal: AbortSignal.timeout(Math.min(fast ? FAST_MODEL_MS : 40_000, left)),
      });
      /* Streamed: the time to the first words, which is what somebody watching feels. */
      const t0 = Date.now();
      try {
        if (gemma) res = await ask(JSON.stringify(forGemma(JSON.parse(payload))));
        else if (fast) {
          res = await ask(payloadFor(model, true));
          /* The setting refused (an older or unusual model): the same request without it. */
          if (res.status === 400 && /thinking/i.test(await res.clone().text().catch(() => ''))) res = await ask(payloadFor(model, false));
        } else res = await ask(payloadFor(model, false));
      } catch (e) {
        lastStatus = 0;
        lastError = e instanceof Error ? e.message : String(e);
        /* Written down: until 2026-12-24 a model that ran out of time left no trace, and "at capacity" could not be explained. */
        await recordAiUse({ provider: 'gemini', key: k, model, module, accountId, ok: false, status: 0 });
        /* Somebody is waiting: there is time for one more try, not for this key's whole list. The next key has it. */
        if (fast && poolKeysFor(key).length > 1) break;
        continue;
      }
      if (res.ok && streaming && res.body) {
        await recordAiUse({ provider: 'gemini', key: k, model, module, accountId, ok: true, status: 200, ms: Date.now() - t0 });
        await record(env, accountId, 'ai_requests', `ai-${crypto.randomUUID()}`, 1, room.standing);
        return { ok: true, value: new Response(res.body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } }) };
      }
      if (res.ok) {
        const answer = await res.json() as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } };
        /* Asked for JSON without JSON mode: the JSON out of whatever Gemma wrapped it in. */
        const wantedJson = (d.request?.generationConfig as { responseMimeType?: string } | undefined)?.responseMimeType === 'application/json';
        if (gemma && wantedJson) {
          const parts = (answer as { candidates?: { content?: { parts?: { text?: string }[] } }[] }).candidates?.[0]?.content?.parts;
          if (parts?.length) { const joined = parts.map(p => p.text ?? '').join(''); parts.splice(0, parts.length, { text: jsonOnly(joined) }); }
        }
        await recordAiUse({ provider: 'gemini', key: k, model, module, accountId, ok: true, status: 200, ms: Date.now() - t0, tokensIn: answer?.usageMetadata?.promptTokenCount, tokensOut: (answer?.usageMetadata?.candidatesTokenCount ?? 0) + (answer?.usageMetadata?.thoughtsTokenCount ?? 0) });
        await record(env, accountId, 'ai_requests', `ai-${crypto.randomUUID()}`, 1, room.standing);
        return { ok: true, value: json({ success: true, response: answer, ...(creditsOut ? { creditsOut } : {}) }) };
      }
      const prevStatus = lastStatus;
      lastStatus = res.status;
      lastError = await res.text().catch(() => '');
      if (res.status === 429) { noteLimited(k, model); await recordAiUse({ provider: 'gemini', key: k, model, module, accountId, ok: false, status: 429 }); }
      /* The next model on a retired id or a busy one; anything else is the
         request's own fault and another model will say the same. */
      if (gemma && res.status === 400) { lastStatus = prevStatus; continue; }   // Gemma's own limit (lib/ai.ts isGemma); the next model, the earlier status kept
      if (![404, 429, 500, 502, 503, 504].includes(res.status) && !/no longer available|not found|not supported/i.test(lastError)) break;
    }
    let msg = lastError;
    try { msg = (JSON.parse(lastError) as { error?: { message?: string } }).error?.message || lastError; } catch { /* not JSON */ }
    return {
      ok: false, status: lastStatus, error: lastError,
      value: fail(lastStatus === 429 ? AI_BUSY : `The AI could not answer: ${msg.slice(0, 240) || 'no response'}`),
    };
  }, { exhausted: () => { allKeysDown = true; return fail(AI_BUSY, 200, { code: 'ai_busy' }); }, ...(fast ? { budgetMs: FAST_ANSWER_BY_MS } : {}) });

  /* Every key failed for its own reason: the operator's last resort, so the
     customer is answered rather than told "at capacity" (lib/ai.ts
     askWorkersAi — text only, behind the operator's own keys only). Counted
     against the plan like any answer; the owner has already been told the
     keys are down (withFailover). */
  if (allKeysDown && hasInstallKeys(key)) {
    const prompt = promptOf(d.request);
    if (prompt) {
      const wantedJson = (d.request?.generationConfig as { responseMimeType?: string } | undefined)?.responseMimeType === 'application/json';
      const temperature = Number((d.request?.generationConfig as { temperature?: unknown } | undefined)?.temperature ?? 0.5);
      const left = answerBy - (Date.now() - started);
      const r = left > 6_000
        ? await askWorkersAi(prompt, Number.isFinite(temperature) ? temperature : 0.5, { json: wantedJson, module, accountId, timeoutMs: left })
        : null;
      if (r) {
        await record(env, accountId, 'ai_requests', `ai-${crypto.randomUUID()}`, 1, room.standing);
        return json({ success: true, response: asGeminiResponse(r.text), ...(creditsOut ? { creditsOut } : {}) });
      }
    }
  }
  return answered;
}

/**
 * A Gemini request as one prompt, for the last resort — or '' when it carries
 * anything but words (a picture, a recording), which only a Google key reads.
 */
function promptOf(request: { contents?: unknown; systemInstruction?: unknown } | undefined): string {
  const textOf = (parts: unknown): string | null => {
    if (!Array.isArray(parts)) return '';
    const out: string[] = [];
    for (const p of parts) {
      const t = (p as { text?: unknown })?.text;
      if (typeof t === 'string') out.push(t);
      else return null;
    }
    return out.join('\n');
  };
  const sys = textOf((request?.systemInstruction as { parts?: unknown } | undefined)?.parts);
  const turns = Array.isArray(request?.contents) ? request!.contents as { role?: string; parts?: unknown }[] : [];
  const lines: string[] = [];
  for (const c of turns) {
    const t = textOf(c?.parts);
    if (t === null) return '';
    if (t) lines.push(turns.length > 1 ? `${c.role === 'model' ? 'Assistant' : 'User'}: ${t}` : t);
  }
  if (sys === null || !lines.length) return '';
  return [sys, ...lines].filter(Boolean).join('\n\n');
}
