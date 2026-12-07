/**
 * The Humanize pass in Blog & SEO (src/services/blogWriter.ts `humanizeWithAI`).
 *
 * Run with `npm run test:bloghumanize` (blogHumanize.run.mjs). It runs in real
 * Chromium, because the sanitiser needs DOMParser and without it reduces every
 * article to text. No Worker: localStorage and fetch are stood in for, and the
 * "model" is a function of the prompt.
 *
 * What is worth testing is the refusals, because a humanize pass that quietly
 * drops the money-page link or a picture makes the post worse while looking
 * better: each must leave the original alone and say why. And the pictures,
 * which are lifted out before the call, must come back where they were, intact.
 */
const store = new Map<string, string>([['crm_session', JSON.stringify({ backend: 'php', token: 'cookie' })]]);
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} });

let model: (prompt: string) => string = () => '';
let lastPrompt = '';
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body));
  lastPrompt = body.request.contents[0].parts[0].text as string;
  const text = model(lastPrompt);
  return new Response(JSON.stringify({ success: true, response: { candidates: [{ content: { parts: [{ text }] } }] } }), { status: 200 });
}) as typeof fetch;

const { humanizeWithAI, checkHumanized } = await import('../../src/services/blogWriter');
import type { Article, BlogProject, PlannedPost } from '../../src/types/blogAutomation';

const out: string[] = [];
const ok = (n: string, p: boolean, d: unknown = '') => out.push(`${p ? 'PASS' : 'FAIL'}  ${n}${p ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d).slice(0, 400)}`}`);

const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const filler = (n: number) => Array.from({ length: n }, (_, i) => `Sentence ${i} about roof repair costs and what changes them.`).join(' ');
const html = `<p>Roof repair cost depends on the damage. ${filler(10)}</p>
<figure><img src="${PIC}" alt="A roof" width="1" height="1" loading="lazy" /></figure>
<h2>What drives roof repair cost</h2><p>${filler(10)} See <a href="https://example.com/roofing">our roofing service</a>.</p>
<h2>Frequently asked questions</h2><h3>Is it worth it?</h3><p>${filler(4)}</p>`;

const post = { id: 'p1', title: 'Roof repair cost', primaryKeyword: 'roof repair cost' } as PlannedPost;
const project = {
  id: 'b1', name: 'Acme Roofing', domain: 'example.com', portfolio: [{ id: 'x', kind: 'text', label: 'l', text: 'We fix flat roofs on terraced houses across Leeds, usually within a week of the survey.', addedAt: '' }],
  voice: { tone: 'plain', readingLevel: 'plain', averageSentenceWords: 14, signaturePhrases: [], avoid: [], person: 'we' },
  seo: { offering: 'Roof repairs', audience: 'homeowners', location: 'Leeds', competitorTerms: [] },
  clusters: [], moneyPages: [], profileSource: 'ai', edited: false, createdAt: '',
} as unknown as BlogProject;
const article = { html, seo: {} as Article['seo'], writtenAt: '2026-01-01', source: 'ai', images: [{ id: 'i1' }] } as unknown as Article;

/* 1. A faithful edit: markers kept, words changed. */
model = p => p.slice(p.indexOf('The article:\n') + 13).replace(/Sentence (\d+) about/g, 'Line $1 on');
let r = await humanizeWithAI(article, post, project);
ok('a faithful pass is accepted', !!r.article, r.error);
ok('the picture is not sent to the model', !lastPrompt.includes('base64'), 'base64 in prompt');
ok('the business\'s own words are offered for detail', lastPrompt.includes('flat roofs on terraced houses'));
ok('the picture comes back intact, once', (r.article?.html.split(PIC).length ?? 0) - 1 === 1, r.article?.html.slice(0, 300));
ok('no marker is left in the post', !r.article?.html.includes('[[keep'));
ok('the wording did change', !!r.article?.html.includes('Line 3 on'));
ok('images and the humanized stamp carry over', r.article?.images?.length === 1 && !!r.article?.humanizedAt);

/* 2. Refusals: each leaves no article and names what went wrong. */
model = p => p.slice(p.indexOf('The article:\n') + 13).replace(/<p>\[\[keep 0\]\]<\/p>/, '');
r = await humanizeWithAI(article, post, project);
ok('a dropped picture is refused', !r.article && /picture/.test(r.error ?? ''), r);

model = p => p.slice(p.indexOf('The article:\n') + 13).replace(/<a [^>]*>([^<]*)<\/a>/, '$1');
r = await humanizeWithAI(article, post, project);
ok('a dropped link is refused', !r.article && /link/.test(r.error ?? ''), r);

model = p => p.slice(p.indexOf('The article:\n') + 13).replace('What drives roof repair cost', 'Why roofs cost money');
r = await humanizeWithAI(article, post, project);
ok('a changed heading is refused', !r.article && /heading/.test(r.error ?? ''), r);

model = () => '<p>[[keep 0]]</p><h2>What drives roof repair cost</h2><h2>Frequently asked questions</h2><p><a href="https://example.com/roofing">x</a> roof repair cost</p>';
r = await humanizeWithAI(article, post, project);
ok('a much shorter draft is refused', !r.article && /shorter/.test(r.error ?? ''), r);

ok('checkHumanized: the keyword must survive', /roof repair cost/.test(checkHumanized(html, html.replace(/roof repair cost/gi, 'fixing a roof'), 'roof repair cost')));

store.delete('crm_session');
r = await humanizeWithAI(article, post, project);
ok('no AI says so rather than pretending', !r.article && /not reachable/.test(r.error ?? ''), r);

(globalThis as Record<string, unknown>).__result = out;
