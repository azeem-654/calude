#!/usr/bin/env node
/**
 * The limits a bug fix must stay inside to go live with nobody's yes
 * (owner, 2026-12-03: "fix it immediately and put it live without any
 * approval — but never new functions, nothing that risks security or
 * ownership").
 *
 *   node scripts/bugfix-guard.mjs <base> <head> <fix id>
 *
 * Run by .github/workflows/bugfix.yml before anything is published, and by
 * the fix session itself before it pushes (the same file, so the two can
 * never disagree). Exit 0 = inside the limits; 1 = outside, with every reason
 * printed. The session that wrote the fix was started by a stranger's words,
 * so the limits are enforced here, in CI, not only in its prompt: a prompt can
 * be talked out of a rule, this cannot.
 *
 * Why these paths: each is somewhere a small, plausible-looking change can
 * take money, hand over an account, widen who can see what, or switch off one
 * of these checks. A fault there is still fixed — on the testing site, for
 * the owner's Push it live.
 */
import { execFileSync } from 'node:child_process';

const [base, head, fixId] = process.argv.slice(2);
if (!base || !head || !/^fx_[0-9a-f]{20}$/.test(fixId ?? '')) {
  console.error('usage: node scripts/bugfix-guard.mjs <base> <head> <fx_ + 20 hex>');
  process.exit(2);
}
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();

export const MAX_COMMITS = 3;
export const MAX_LINES = 400;

/* Prefixes (a path starting with one) and exact files. */
const HELD = [
  '.github/', '.claude/', 'CLAUDE.md', 'docs/claude/', 'scripts/', 'mobile/', 'media/',
  'wrangler.jsonc', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig',
  'worker/migrations/', 'worker/tsconfig', 'worker/src/index.ts', 'worker/src/scheduled.ts',
  'worker/src/lib/payments/', 'worker/src/lib/allowances.ts', 'worker/src/lib/allowanceStore.ts',
  'worker/src/lib/crypto.ts', 'worker/src/lib/db.ts', 'worker/src/lib/session.ts',
  'worker/src/lib/googleAuth.ts', 'worker/src/lib/stagingGate.ts', 'worker/src/lib/contentGate.ts',
  'worker/src/lib/deliver.ts', 'worker/src/lib/problemFix.ts', 'worker/src/lib/problemReport.ts',
  'worker/src/routes/auth.ts', 'worker/src/routes/billing.ts', 'worker/src/routes/storefront.ts',
  'worker/src/routes/shop.ts', 'worker/src/routes/resell.ts', 'worker/src/routes/platform.ts',
  'worker/src/routes/problemFix.ts', 'worker/src/routes/supportReport.ts', 'worker/src/routes/appsumo.ts',
  'src/services/auth.ts', 'src/services/tenancy.ts', 'test/security',
];
const why = [];

if (git('merge-base', base, head) !== git('rev-parse', base)) {
  why.push(`It is not built on top of live (${base}). Start again from origin/main.`);
}
const commits = git('rev-list', '--reverse', `${base}..${head}`).split('\n').filter(Boolean);
if (commits.length === 0) why.push('There is no commit to put live.');
if (commits.length > MAX_COMMITS) why.push(`${commits.length} commits — a bug fix by itself is at most ${MAX_COMMITS}.`);
for (const c of commits) {
  const body = git('log', '-1', '--format=%B', c);
  if (!body.split('\n').some(l => l.trim() === `Fix-Id: ${fixId}`)) why.push(`Commit ${c.slice(0, 7)} has no "Fix-Id: ${fixId}" line.`);
  if (git('rev-list', '--parents', '-n', '1', c).split(' ').length > 2) why.push(`Commit ${c.slice(0, 7)} is a merge.`);
}

let lines = 0;
for (const row of git('diff', '--numstat', `${base}..${head}`).split('\n').filter(Boolean)) {
  const [add, del, path] = row.split('\t');
  if (add === '-' || del === '-') { why.push(`${path} is a binary file.`); continue; }
  lines += Number(add) + Number(del);
  const held = HELD.find(h => path === h || path.startsWith(h));
  if (held) why.push(`${path} is held for the owner (${held}).`);
}
for (const row of git('diff', '--name-status', `${base}..${head}`).split('\n').filter(Boolean)) {
  const [st, path] = row.split('\t');
  if (st.startsWith('D')) why.push(`${path} is deleted — a bug fix by itself removes no files.`);
  if (/^worker\/src\/routes\//.test(path ?? '') && st.startsWith('A')) why.push(`${path} is a new API route — that is a new feature.`);
}
if (lines > MAX_LINES) why.push(`${lines} lines changed — a bug fix by itself is at most ${MAX_LINES}.`);

if (why.length) {
  console.log('Outside the limits for a bug fix that goes live by itself:');
  for (const w of why) console.log(`  - ${w}`);
  console.log('Push it to staging instead and report "ready" — the owner gets a Push it live button.');
  process.exit(1);
}
console.log(`Inside the limits: ${commits.length} commit(s), ${lines} line(s) changed.`);
