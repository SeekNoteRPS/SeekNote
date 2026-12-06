import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
// Search while an import is running must not wait for it: a small index is built first, then a
// large import starts, and questions are asked while files are still being parsed and
// encoded. Times (in the page) from Enter to the first card and to the final order.
//   node ai-tests/search-during-import.mjs [FP16|INT8] file …
const [choice = 'FP16', ...extra] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
await page.evaluate(async (c) => {
  localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', c);
  const root = await navigator.storage.getDirectory();
  for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => {});
}, choice);
await page.reload();
await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
const settled = () => page.waitForFunction(() => { const rows = [...document.querySelectorAll('.queued-file')]; return rows.length && rows.every((r) => /is-(done|duplicate|error|cancelled)/.test(r.className)); }, null, { timeout: 900000 });
await page.locator('input[type=file]').setInputFiles(['budget.docx', 'two-pages.pdf', 'slides.pptx', 'metrics.xlsx'].map((n) => resolve('ai-tests/fixtures/' + n)));
await page.locator('.process-button').click();
await settled();
await page.waitForTimeout(6000); // search models loaded, as a few seconds after opening
await page.locator('input[type=file]').setInputFiles(extra.map((f) => resolve(f)));
await page.locator('.process-button').click();
await page.waitForSelector('.queued-file.is-embedding', { timeout: 120000 });
const measure = (text) => page.evaluate((q) => new Promise((done) => {
  const input = document.querySelector('#search-input');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, q);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const t0 = performance.now();
  let first = null;
  const embedding = document.querySelectorAll('.queued-file.is-embedding, .queued-file.is-parsing').length;
  const tick = () => {
    const head = document.querySelector('.results-head h3')?.textContent ?? '';
    if (first === null && head.includes(q) && document.querySelector('.result-card')) first = Math.round(performance.now() - t0);
    if (head.includes(q) && document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false') { done({ q, first, final: Math.round(performance.now() - t0), importBusy: embedding }); return; }
    if (performance.now() - t0 > 60000) { done({ q, first, final: 'timeout', importBusy: embedding }); return; }
    requestAnimationFrame(tick);
  };
  input.form.requestSubmit();
  tick();
}), text);
const rows = [];
for (const q of ['Orion spectrometer budget', 'lunar archive access code', 'Neptune telescope passphrase', 'lunar retention days']) {
  rows.push(await measure(q));
  await page.waitForTimeout(800);
}
const stillImporting = await page.locator('.queued-file.is-embedding, .queued-file.is-parsing, .queued-file.is-parsed, .queued-file.is-scheduled').count();
console.table(rows);
console.log(choice, 'files still importing after the searches:', stillImporting, 'page errors:', errors.length);
await settled();
await browser.close();
