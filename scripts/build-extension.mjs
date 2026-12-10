#!/usr/bin/env node
/**
 * Builds Protron for Chrome (extension/) into extension/dist/ — the folder to
 * "Load unpacked" in chrome://extensions, or to zip for the Web Store.
 *
 * The extension imports the app's pure rule files directly
 * (src/services/protron/browserAgent.ts, pressRules.ts, approval.ts), and
 * esbuild bundles them in, so the extension and the server check the same
 * rules and they cannot drift. Each entry is a self-contained IIFE: a
 * Manifest V3 service worker, a side panel page, and page.js, which
 * chrome.scripting injects into tabs and therefore must not import anything
 * at run time.
 *
 *   npm run build:extension          (typechecks first, then builds)
 *   node scripts/build-extension.mjs --watch
 */
import { build, context } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ext = join(root, 'extension');
const out = join(ext, 'dist');
const watch = process.argv.includes('--watch');

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'icons'), { recursive: true });

const options = {
  entryPoints: ['background', 'panel', 'page', 'permission'].map(n => join(ext, 'src', `${n}.ts`)),
  outdir: out,
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'info',
};

/* The manifest, pages, styles and pictures go across as they are. */
function copyStatic() {
  const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
  /* Checked here so a broken manifest fails the build, not the install. */
  for (const k of ['name', 'version', 'side_panel', 'background', 'key']) if (!manifest[k]) throw new Error(`manifest.json is missing ${k}`);
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  for (const f of ['panel.html', 'panel.css', 'permission.html']) cpSync(join(ext, 'static', f), join(out, f));
  for (const s of [16, 32, 48, 128]) {
    const icon = join(ext, 'icons', `icon-${s}.png`);
    if (!existsSync(icon)) throw new Error(`Missing ${icon} — the icons are committed in extension/icons/ (drawn from public/protron/robot-384.webp).`);
    cpSync(icon, join(out, 'icons', `icon-${s}.png`));
  }
  cpSync(join(root, 'public', 'protron', 'robot-160.webp'), join(out, 'robot.webp'));
}

copyStatic();
if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('Watching extension/src — reload the extension in chrome://extensions after a change.');
} else {
  await build(options);
  console.log(`Protron for Chrome built in ${out}`);
}
