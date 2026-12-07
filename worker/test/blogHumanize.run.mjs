/**
 * Runs blogHumanize.test.mts in Chromium: bundles it (with the `import.meta.env`
 * Vite would supply) and serves it from a made-up origin so the page has a
 * real DOMParser. See the test file for what it checks.
 */
import { build } from 'esbuild';
import pw from '/opt/node22/lib/node_modules/playwright/index.js';
const { chromium } = pw;

const bundle = await build({
  entryPoints: [new URL('./blogHumanize.test.mts', import.meta.url).pathname],
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'import.meta.env.DEV': 'false' }, logLevel: 'warning',
});
const js = bundle.outputFiles[0].text;

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.route('http://humanize.test/**', r => r.fulfill(r.request().url().endsWith('.js')
  ? { contentType: 'text/javascript', body: js }
  : { contentType: 'text/html', body: '<!doctype html><script type="module" src="/t.js"></script>' }));
await page.goto('http://humanize.test/');
const out = await page.waitForFunction(() => globalThis.__result, null, { timeout: 30_000 })
  .then(h => h.jsonValue()).catch(() => [`FAIL  the test did not finish — ${errors.join(' | ')}`]);
await browser.close();

console.log(out.join('\n'));
const failed = out.filter(l => l.startsWith('FAIL')).length;
console.log(`\n${out.length - failed}/${out.length} passed`);
process.exit(failed ? 1 : 0);
