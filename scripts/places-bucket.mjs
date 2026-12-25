/**
 * Make sure the business index's bucket exists before a deploy binds it.
 *
 *   node scripts/places-bucket.mjs            (live:    crmpro-places)
 *   node scripts/places-bucket.mjs staging    (testing: crmpro-staging-places)
 *
 * Only the bucket: what is in it comes from .github/workflows/places-index.yml.
 * An empty one is fine, the Worker then asks the older directories. If it can
 * be neither found nor made, the binding is taken out of this run's
 * wrangler.jsonc and the deploy goes on, as scripts/leads-db.mjs does.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const bucket = process.argv[2] === 'staging' ? 'crmpro-staging-places' : 'crmpro-places';
const file = 'wrangler.jsonc';
const wrangler = args => execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });

try {
  const names = [...wrangler(['r2', 'bucket', 'list']).matchAll(/name:\s+(\S+)/g)].map(m => m[1]);
  if (!names.includes(bucket)) {
    console.log(`Creating the R2 bucket ${bucket}…`);
    wrangler(['r2', 'bucket', 'create', bucket]);
  }
  console.log(`Business index: ${bucket} bound as PLACES.`);
} catch (e) {
  const why = String(e?.stderr || e?.stdout || e?.message || e).split('\n').filter(l => l.trim()).slice(-5).join(' | ');
  const src = readFileSync(file, 'utf8');
  writeFileSync(file, src.replace(new RegExp(`,(\\s*)\\{ "binding": "PLACES", "bucket_name": "${bucket}" \\}`), '$1'));
  console.log(`::warning title=Business index not bound::Could not find or create the R2 bucket ${bucket}: ${why}. The deploy continues; prospect search uses the older directories.`);
}
