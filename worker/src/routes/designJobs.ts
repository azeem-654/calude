/**
 * /api/design-jobs.php — Construction settings, and design jobs with the
 * engineer's sign-off (docs/CONSTRUCTION-PLAN.md, Release 3).
 *
 *   JSON actions: settings_get, settings_save, list, get, create, reopen,
 *                 cancel, approve, reject, file_delete.
 *   POST ?action=upload&accountId=&job=&version=new|current&name=
 *        Authorization: Bearer <token | "cookie">, body = the raw file.
 *   GET  ?action=file&accountId=&id=   (Bearer) — one drawing, as a download.
 *
 * ── Who may do what ──
 *
 * The business (an agency login) sets the settings and opens, reopens and
 * cancels jobs. Only the login whose email is the engineer's in the settings
 * may approve or reject — the session existing is not a signature, and a
 * business owner who is not the engineer cannot sign in their name. The
 * engineer may be a client login invited to the workspace; besides signing,
 * they may upload and remove drawings on an open job.
 *
 * ── What approval fixes ──
 *
 * The engineer's name and PEC number (from the settings at that moment), the
 * login that pressed Approve, the time, the drawing version, and the final
 * steel weight. `approved` is the estimate re-priced with that weight from
 * the estimate's own stored rates: a rate changed since does not reach it,
 * and the estimate itself becomes fixed. A quote is built only from this.
 *
 * ── Files ──
 *
 * Kept in R2 (the VIDEO bucket, under construction/<account>/), refused by
 * name when this install has no bucket. The bytes decide the type — PDF,
 * DWG, DXF, IFC, a STAAD file, a ZIP model export, PNG or JPEG — and every
 * file is served as a download with `nosniff` and a sandbox CSP, so nothing
 * uploaded runs on this origin.
 */
import { bearer, body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env, type SessionUser } from '../lib/db';
import { rateLimit } from '../lib/rateLimit';
import { cleanSettings, type ConstructionSettings } from '../lib/construction';
import { estimate, presetById, type Estimate, type EstimateInputs, type PresetId, type RateLibrary } from '../lib/estimating';
import { loadSettings, saveQuote, sendQuote, type JobRow } from './quotes';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);
const rid = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const DRAWING_MAX_BYTES = 25 * 1024 * 1024;
type Rec = Record<string, unknown>;

const isEngineer = (user: SessionUser, s: ConstructionSettings) => !!s.engineer.email && user.email.toLowerCase() === s.engineer.email;

/** What the file is, by its first bytes. Null for anything not on the list. */
export function sniffDrawing(b: Uint8Array): { mime: string; ext: string } | null {
  const head = new TextDecoder('latin1').decode(b.subarray(0, 64));
  if (head.startsWith('%PDF-')) return { mime: 'application/pdf', ext: 'pdf' };
  if (/^AC10\d\d/.test(head) || /^AC1\.\d/.test(head)) return { mime: 'image/vnd.dwg', ext: 'dwg' };
  if (b[0] === 0x89 && head.slice(1, 4) === 'PNG') return { mime: 'image/png', ext: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (head.startsWith('ISO-10303-21')) return { mime: 'application/x-step', ext: 'ifc' };
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return { mime: 'application/zip', ext: 'zip' };
  if (/^\s*0\r?\nSECTION/.test(head)) return { mime: 'image/vnd.dxf', ext: 'dxf' };
  if (/^\s*STAAD/i.test(head)) return { mime: 'text/plain', ext: 'std' };
  return null;
}

async function gate(env: Env, user: SessionUser | null, accountId: string): Promise<Response | null> {
  if (!user) return fail('Sign in again.', 401, { code: 'signed_out' });
  if (!accountId || !/^[\w.:@-]{1,120}$/.test(accountId)) return fail('Name the workspace.', 400);
  const a = await workspaceAccess(env.DB, user, accountId);
  return a.ok ? null : fail(a.message ?? 'That workspace is not yours.', 403, { code: a.code ?? 'not_yours' });
}

interface FileRow { id: string; job_id: string; version: number; name: string; mime: string; bytes: number; r2_key: string; uploaded_by: string; at: string }

const jobShape = (j: JobRow & { preset?: string }, full: boolean) => ({
  id: j.id, estimateId: j.estimate_id, title: j.title, clientName: j.client_name, clientPhone: j.client_phone, clientEmail: j.client_email,
  status: j.status, dueAt: j.due_at, prelimSteelKg: j.prelim_steel_kg, finalSteelKg: j.final_steel_kg, drawingVersion: j.drawing_version,
  engineerName: j.engineer_name, engineerPec: j.engineer_pec, decidedBy: j.decided_by, decidedAt: j.decided_at, note: j.note,
  preset: j.preset ?? '', createdBy: j.created_by, createdAt: j.created_at, updatedAt: j.updated_at,
  ...(full ? { brief: j.brief, approved: j.approved ? JSON.parse(j.approved) as Estimate : null } : {}),
});

export async function handleDesignJobs(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const origin = (env.APP_ORIGIN || url.origin).replace(/\/$/, '');

  /* ── A drawing, downloaded ── */
  if (req.method === 'GET') {
    if (url.searchParams.get('action') !== 'file') return fail('Unknown action.', 400);
    const user = await userFromToken(env.DB, bearer(req, url));
    const accountId = clip(url.searchParams.get('accountId'), 120);
    const denied = await gate(env, user, accountId);
    if (denied) return denied;
    const f = await env.DB.prepare('SELECT * FROM crm_design_files WHERE id = ? AND account_id = ?').bind(clip(url.searchParams.get('id'), 40), accountId).first<FileRow>();
    if (!f || !env.VIDEO) return fail('That drawing is not in this workspace.', 404, { code: 'not_found' });
    const obj = await env.VIDEO.get(f.r2_key);
    if (!obj) return fail('That drawing is missing from storage.', 404, { code: 'not_found' });
    return new Response(obj.body, {
      headers: {
        'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name.replace(/[^\w.-]/g, '_')}"`,
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store',
      },
    });
  }

  /* ── A drawing, uploaded as the raw body ── */
  if (url.searchParams.get('action') === 'upload') {
    const field = 'dj.file';
    const user = await userFromToken(env.DB, bearer(req, url));
    const accountId = clip(url.searchParams.get('accountId'), 120);
    const denied = await gate(env, user, accountId);
    if (denied || !user) return denied ?? fail('Sign in again.', 401);
    const s = await loadSettings(env, accountId);
    if (user.role !== 'agency' && !isEngineer(user, s)) return fail('Only the business or its engineer can add drawings.', 403, { code: 'not_allowed' });
    const job = await env.DB.prepare('SELECT * FROM crm_design_jobs WHERE id = ? AND account_id = ?').bind(clip(url.searchParams.get('job'), 40), accountId).first<JobRow>();
    if (!job) return fail('That design job is not in this workspace.', 404, { code: 'not_found' });
    if (job.status !== 'open') return fail('Drawings are added while the job is open for review.', 200, { field });
    if (!env.VIDEO) return fail('Keeping drawings needs file storage, which is not switched on for this install yet.', 200, { field, code: 'no_storage' });
    const v = await rateLimit(env, { what: 'design-upload', who: accountId, max: 60, windowSeconds: 3600 });
    if (!v.allowed) return fail('Too many uploads in the last hour — try again later.', 429, { field });
    if (Number(req.headers.get('Content-Length') ?? '0') > DRAWING_MAX_BYTES) return fail(`Keep each file under ${DRAWING_MAX_BYTES / 1048576} MB. Split a large set, or upload the PDF drawing and keep the model outside.`, 200, { field });
    const buf = new Uint8Array(await req.arrayBuffer());
    if (!buf.length) return fail('That file is empty.', 200, { field });
    if (buf.length > DRAWING_MAX_BYTES) return fail(`Keep each file under ${DRAWING_MAX_BYTES / 1048576} MB.`, 200, { field });
    const kind = sniffDrawing(buf);
    if (!kind) return fail('Upload a PDF, DWG, DXF, IFC, STAAD file, a ZIP of a model export, or a PNG or JPEG picture.', 200, { field });
    const base = clip(url.searchParams.get('name'), 120).replace(/\.[^.]*$/, '').replace(/[^\w .-]+/g, '_').trim() || 'drawing';
    const version = url.searchParams.get('version') === 'new' || job.drawing_version === 0 ? job.drawing_version + 1 : job.drawing_version;
    const id = rid('df');
    const key = `construction/${accountId}/${job.id}/${id}`;
    await env.VIDEO.put(key, buf, { httpMetadata: { contentType: kind.mime } });
    await env.DB.prepare('INSERT INTO crm_design_files (id, account_id, job_id, version, name, mime, bytes, r2_key, uploaded_by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, accountId, job.id, version, `${base}.${kind.ext}`, kind.mime, buf.length, key, user.email, nowIso()).run();
    await env.DB.prepare('UPDATE crm_design_jobs SET drawing_version = ?, updated_at = ? WHERE id = ? AND account_id = ?').bind(version, nowIso(), job.id, accountId).run();
    return json({ success: true, id, version, name: `${base}.${kind.ext}` });
  }

  const d = await body<Rec>(req);
  const action = String(d.action ?? '');
  const user = await userFromToken(env.DB, d.token as string | undefined);
  const accountId = clip(d.accountId, 120);
  const denied = await gate(env, user, accountId);
  if (denied || !user) return denied ?? fail('Sign in again.', 401);
  const canEdit = user.role === 'agency';

  if (action === 'settings_get') {
    const row = await env.DB.prepare('SELECT updated_at, updated_by FROM crm_construction_settings WHERE account_id = ?').bind(accountId).first<{ updated_at: string; updated_by: string }>();
    const s = await loadSettings(env, accountId);
    return json({ success: true, settings: s, updatedAt: row?.updated_at ?? '', isEngineer: isEngineer(user, s), isReviewer: !!s.reviewer.email && s.reviewer.email === user.email.toLowerCase(), canEdit });
  }

  if (action === 'settings_save') {
    if (!canEdit) return fail('Only the business can change its construction settings.', 403, { code: 'not_allowed' });
    const raw = (d.settings ?? {}) as Record<string, Record<string, unknown>>;
    const s = cleanSettings(raw);
    /* A box that was filled but did not survive cleaning was wrong, not blank: say which. */
    if (clip(raw.engineer?.email, 200) && !s.engineer.email) return fail('The engineer’s email does not look right.', 200, { field: 'cs.engineerEmail' });
    if (clip(raw.reviewer?.email, 200) && !s.reviewer.email) return fail('The reviewer’s email does not look right.', 200, { field: 'cs.reviewerEmail' });
    if (clip(raw.company?.email, 200) && !s.company.email) return fail('The company email does not look right.', 200, { field: 'cs.companyEmail' });
    if (clip(raw.site?.supervisorEmail, 200) && !s.site.supervisorEmail) return fail('The supervisor’s email does not look right.', 200, { field: 'cs.supervisorEmail' });
    if (s.payment.iban && !/^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/.test(s.payment.iban)) return fail('A Pakistani IBAN is 24 characters: PK, two digits, the bank’s four letters, then 16 digits.', 200, { field: 'cs.iban' });
    if ((s.payment.accountNumber || s.payment.iban) && !s.payment.accountTitle) return fail('Give the account title too — clients check it before they transfer.', 200, { field: 'cs.accountTitle' });
    const total = s.quote.milestones.reduce((t, m) => t + m.pct, 0);
    if (s.quote.milestones.length && Math.round(total * 100) / 100 !== 100) return fail(`The payment milestones add up to ${Math.round(total * 100) / 100}%, not 100%.`, 200, { field: 'cs.milestones' });
    if (s.engineer.email && (!s.engineer.name || !s.engineer.pec)) return fail('Give the engineer’s name and PEC registration number — both are printed on every approval.', 200, { field: s.engineer.name ? 'cs.engineerPec' : 'cs.engineerName' });
    if (s.quote.autoQuote && s.quote.defaultMarginPct === null) return fail('Set the default margin for quotes made automatically.', 200, { field: 'cs.defaultMargin' });
    if (s.quote.waTemplate && !s.quote.waLanguage) return fail('Give the template’s language code too (for example en or en_US).', 200, { field: 'cs.waLanguage' });
    await env.DB.prepare(
      `INSERT INTO crm_construction_settings (account_id, data, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(accountId, JSON.stringify(s), nowIso(), user.email).run();
    return json({ success: true, settings: s });
  }

  if (action === 'list') {
    const { results } = await env.DB.prepare(
      `SELECT j.*, e.preset FROM crm_design_jobs j LEFT JOIN crm_estimates e ON e.id = j.estimate_id AND e.account_id = j.account_id
       WHERE j.account_id = ? ORDER BY CASE j.status WHEN 'open' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, j.updated_at DESC LIMIT 300`,
    ).bind(accountId).all<JobRow & { preset: string }>();
    return json({ success: true, jobs: (results ?? []).map(j => jobShape(j, false)) });
  }

  const id = clip(d.id, 40);
  const jobOf = () => env.DB.prepare(
    'SELECT j.*, e.preset FROM crm_design_jobs j LEFT JOIN crm_estimates e ON e.id = j.estimate_id AND e.account_id = j.account_id WHERE j.id = ? AND j.account_id = ?',
  ).bind(id, accountId).first<JobRow & { preset: string }>();

  if (action === 'get') {
    const j = await jobOf();
    if (!j) return fail('That design job is not in this workspace.', 404, { code: 'not_found' });
    const [files, est, quotes] = await Promise.all([
      env.DB.prepare('SELECT id, version, name, mime, bytes, uploaded_by AS uploadedBy, at FROM crm_design_files WHERE account_id = ? AND job_id = ? ORDER BY version DESC, at').bind(accountId, id).all(),
      env.DB.prepare('SELECT title, preset, inputs, result FROM crm_estimates WHERE id = ? AND account_id = ?').bind(j.estimate_id, accountId).first<{ title: string; preset: string; inputs: string; result: string }>(),
      env.DB.prepare('SELECT id, number, version, status, total FROM crm_quotes WHERE account_id = ? AND job_id = ? ORDER BY number, version DESC').bind(accountId, id).all(),
    ]);
    return json({
      success: true, job: jobShape(j, true), files: files.results ?? [], quotes: quotes.results ?? [],
      estimate: est ? { title: est.title, preset: est.preset, inputs: JSON.parse(est.inputs), result: JSON.parse(est.result) } : null,
    });
  }

  if (action === 'create') {
    if (!canEdit) return fail('Only the business can send a design for review.', 403, { code: 'not_allowed' });
    const estimateId = clip(d.estimateId, 40);
    const est = await env.DB.prepare('SELECT id, title, client, status, result, steel_kg FROM crm_estimates WHERE id = ? AND account_id = ?').bind(estimateId, accountId)
      .first<{ id: string; title: string; client: string; status: string; result: string; steel_kg: number | null }>();
    if (!est) return fail('Choose a saved estimate to send for review.', 200, { field: 'dj.estimate' });
    if (est.status !== 'preliminary') return fail('That estimate is already with the engineer or approved.', 200, { field: 'dj.estimate' });
    if (!est.steel_kg) return fail('This estimate has no steel weight yet: the engineer needs the allowances in the rate library to review it.', 200, { field: 'dj.estimate' });
    const dueAt = clip(d.dueAt, 10);
    if (dueAt && !DAY.test(dueAt)) return fail('Give the due date as a date.', 200, { field: 'dj.due' });
    const email = clip(d.clientEmail, 200).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('That email address does not look right.', 200, { field: 'dj.clientEmail' });
    const now = nowIso();
    const jid = rid('dj');
    /* The estimate is locked first, and only if it is still preliminary — two presses make one job. */
    const lock = await env.DB.prepare("UPDATE crm_estimates SET status = 'in_review', updated_at = ? WHERE id = ? AND account_id = ? AND status = 'preliminary'").bind(now, est.id, accountId).run();
    if (!lock.meta?.changes) return fail('That estimate is already with the engineer or approved.', 200, { field: 'dj.estimate' });
    await env.DB.prepare(
      `INSERT INTO crm_design_jobs (id, account_id, estimate_id, title, client_name, client_phone, client_email, status, due_at, brief, prelim_steel_kg, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
    ).bind(jid, accountId, est.id, est.title, clip(d.clientName ?? est.client, 120), clip(d.clientPhone, 40), email, dueAt, clip(d.brief, 3000), est.steel_kg, user.email, now, now).run();
    return json({ success: true, id: jid });
  }

  if (action === 'reopen' || action === 'cancel') {
    if (!canEdit) return fail('Only the business can change a design job.', 403, { code: 'not_allowed' });
    const j = await jobOf();
    if (!j) return fail('That design job is not in this workspace.', 404, { code: 'not_found' });
    const now = nowIso();
    if (action === 'reopen') {
      if (j.status !== 'rejected') return fail('Only a design the engineer sent back can be sent for review again.');
      /* The estimate was handed back for changes; it is locked again for the new review. */
      const lock = await env.DB.prepare("UPDATE crm_estimates SET status = 'in_review', updated_at = ? WHERE id = ? AND account_id = ? AND status = 'preliminary'").bind(now, j.estimate_id, accountId).run();
      if (!lock.meta?.changes) return fail('The estimate behind this job is not editable or no longer exists.');
      await env.DB.prepare("UPDATE crm_design_jobs SET status = 'open', brief = ?, updated_at = ? WHERE id = ? AND account_id = ?").bind(clip(d.brief ?? j.brief, 3000), now, id, accountId).run();
    } else {
      if (j.status !== 'open' && j.status !== 'rejected') return fail('An approved design is kept; it cannot be cancelled.');
      await env.DB.prepare("UPDATE crm_design_jobs SET status = 'cancelled', updated_at = ? WHERE id = ? AND account_id = ?").bind(now, id, accountId).run();
      await env.DB.prepare("UPDATE crm_estimates SET status = 'preliminary', updated_at = ? WHERE id = ? AND account_id = ? AND status = 'in_review'").bind(now, j.estimate_id, accountId).run();
    }
    return json({ success: true });
  }

  if (action === 'file_delete') {
    const s = await loadSettings(env, accountId);
    if (!canEdit && !isEngineer(user, s)) return fail('Only the business or its engineer can remove drawings.', 403, { code: 'not_allowed' });
    const f = await env.DB.prepare(
      "SELECT f.* FROM crm_design_files f JOIN crm_design_jobs j ON j.id = f.job_id AND j.account_id = f.account_id WHERE f.id = ? AND f.account_id = ? AND j.status = 'open'",
    ).bind(clip(d.fileId, 40), accountId).first<FileRow>();
    if (!f) return fail('That drawing is not on an open job in this workspace.', 404, { code: 'not_found' });
    await env.DB.prepare('DELETE FROM crm_design_files WHERE id = ? AND account_id = ?').bind(f.id, accountId).run();
    if (env.VIDEO) await env.VIDEO.delete(f.r2_key).catch(() => undefined);
    return json({ success: true });
  }

  if (action === 'approve' || action === 'reject') {
    const s = await loadSettings(env, accountId);
    if (!s.engineer.email) return fail('Name the engineer in Construction settings first: only that login can sign a design.', 403, { code: 'no_engineer' });
    if (!isEngineer(user, s)) return fail(`Only the engineer (${s.engineer.name || s.engineer.email}) can ${action} a design, signed in with their own login.`, 403, { code: 'not_engineer' });
    const j = await jobOf();
    if (!j) return fail('That design job is not in this workspace.', 404, { code: 'not_found' });
    if (j.status !== 'open') return fail('This design is not waiting for review.');
    const note = clip(d.note, 2000);
    const now = nowIso();

    if (action === 'reject') {
      if (note.length < 3) return fail('Say what needs to change, so the estimate can be corrected.', 200, { field: 'dj.note' });
      await env.DB.prepare("UPDATE crm_design_jobs SET status = 'rejected', note = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND account_id = ? AND status = 'open'")
        .bind(note, user.email, now, now, id, accountId).run();
      await env.DB.prepare("UPDATE crm_estimates SET status = 'preliminary', updated_at = ? WHERE id = ? AND account_id = ? AND status = 'in_review'").bind(now, j.estimate_id, accountId).run();
      return json({ success: true });
    }

    if (!s.engineer.name || !s.engineer.pec) return fail('The engineer’s name and PEC number must be in Construction settings: they are stored with the approval.', 200, { field: 'dj.finalSteel' });
    const finalKg = Math.round(Number(d.finalSteelKg));
    if (!Number.isFinite(finalKg) || finalKg <= 0 || finalKg > 1e8) return fail('Give the final steel weight in kg from your design.', 200, { field: 'dj.finalSteel' });
    const files = await env.DB.prepare('SELECT COUNT(*) AS n FROM crm_design_files WHERE account_id = ? AND job_id = ? AND version = ?').bind(accountId, id, j.drawing_version).first<{ n: number }>();
    if (!j.drawing_version || !files?.n) return fail('Upload the drawing first: an approval records which drawing version was signed.', 200, { field: 'dj.file' });
    const est = await env.DB.prepare('SELECT preset, inputs, rates FROM crm_estimates WHERE id = ? AND account_id = ?').bind(j.estimate_id, accountId).first<{ preset: PresetId; inputs: string; rates: string }>();
    if (!est || !presetById(est.preset)) return fail('The estimate behind this job no longer exists.');
    /* Priced from the rates the estimate was saved with, never today's. */
    const approved = estimate(est.preset, JSON.parse(est.inputs) as EstimateInputs, JSON.parse(est.rates) as RateLibrary, { steelKg: finalKg });
    const upd = await env.DB.prepare(
      `UPDATE crm_design_jobs SET status = 'approved', final_steel_kg = ?, approved = ?, engineer_name = ?, engineer_pec = ?, decided_by = ?, decided_at = ?, note = ?, updated_at = ?
       WHERE id = ? AND account_id = ? AND status = 'open'`,
    ).bind(finalKg, JSON.stringify(approved), s.engineer.name, s.engineer.pec, user.email, now, note, now, id, accountId).run();
    if (!upd.meta?.changes) return fail('This design is not waiting for review.');
    await env.DB.prepare("UPDATE crm_estimates SET status = 'approved', updated_at = ? WHERE id = ? AND account_id = ?").bind(now, j.estimate_id, accountId).run();

    /* The spec's "no manual step": with automatic quotes on, the quote is
       made at the default margin and sent if it is inside the limits — held
       for the reviewer if not. Anything missing is reported, not hidden. */
    let auto: Rec | null = null;
    if (s.quote.autoQuote) {
      const fresh = await jobOf();
      const made = fresh ? await saveQuote(env, accountId, fresh, {}, `auto (approved by ${user.email})`) : { ok: false as const, error: 'The job could not be read back.' };
      if (!made.ok) auto = { made: false, error: made.error };
      else {
        const sent = await sendQuote(env, accountId, made.id, 'auto', origin);
        auto = sent.ok ? { made: true, id: made.id, ...sent.outcome } : { made: true, id: made.id, error: sent.error };
      }
    }
    return json({ success: true, approved, auto });
  }

  return fail('Unknown action.', 400);
}
