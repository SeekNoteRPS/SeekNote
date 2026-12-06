import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
// Search latency as the user sees it: Enter → first result card, and Enter → final (reranked)
// order. Runs on a fresh index; also searches while a second import is running.
//   node ai-tests/search-speed.mjs [auto|INT8|FP16]
const choice = process.argv[2] ?? 'auto';
const fixtures = (names) => names.map((n) => resolve('ai-tests/fixtures/' + n)).filter(existsSync);
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
page.on('console', (m) => { if (/warn|error/.test(m.type())) console.log('[page]', m.type(), m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
await page.evaluate(async (c) => {
  localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', c);
  const root = await navigator.storage.getDirectory();
  for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => { });
}, choice);
await page.reload();
await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
const finished = () => page.waitForFunction(() => { const rows = [...document.querySelectorAll('.queued-file')]; return rows.length && rows.every((r) => /is-(done|duplicate|error|cancelled)/.test(r.className)); }, null, { timeout: 600000 });
await page.locator('input[type=file]').setInputFiles(fixtures(['budget.docx', 'two-pages.pdf', 'sample.md', 'slides.pptx', 'metrics.xlsx', 'long.txt']));
await page.locator('.process-button').click();
await finished();
// Let the reranker finish its preload, as it would a few seconds after opening the page.
await page.waitForTimeout(4000);
// Timed inside the page (performance.now from the Enter key to the DOM change), so the numbers
// don't include Playwright round trips.
async function measure(text) {
  const input = page.locator('#search-input');
  await input.fill('');
  await page.waitForTimeout(150);
  await input.fill(text);
  const timing = page.evaluate((q) => new Promise((resolve) => {
    let first = null;
    const t = performance.now();
    const check = () => {
      const head = document.querySelector('.results-head h3')?.textContent ?? '';
      const results = document.querySelector('.live-results');
      if (first === null && head.includes(q) && document.querySelector('.result-card')) first = performance.now() - t;
      if (head.includes(q) && results?.getAttribute('aria-busy') === 'false' && performance.now() - t > 5) { observer.disconnect(); resolve({ first: Math.round(first ?? -1), final: Math.round(performance.now() - t) }); }
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    setTimeout(() => { observer.disconnect(); resolve({ first: Math.round(first ?? -1), final: -1 }); }, 30000);
    document.querySelector('#search-input').form?.requestSubmit();
  }), text);
  return timing;
}
const rows = [];
for (const q of ['Orion spectrometer budget', 'lunar archive access code', '季度预算', 'telescope passphrase', 'Orion spectrometer budget', '季度预算']) rows.push({ query: q, ...(await measure(q)) });
// While another import is embedding.
await page.locator('input[type=file]').setInputFiles(fixtures(['mixed.pdf', 'orbit_tools.py', 'sample.txt']));
await page.locator('.process-button').click();
await page.waitForFunction(() => document.querySelector('.queued-file.is-embedding'), null, { timeout: 60000 }).catch(() => { });
rows.push({ query: 'during import: neptune', ...(await measure('neptune archive')) });
await finished();
console.table(rows);
const log = await page.evaluate(() => JSON.parse(localStorage.getItem('seeknote:perf-log') ?? '[]'));
const by = {};
for (const e of log) if (e.stage.startsWith('query') || e.stage === 'db.search') (by[e.stage] ??= []).push(Math.round(e.ms));
for (const [stage, list] of Object.entries(by)) console.log(stage.padEnd(14), list.reverse().join(', '));
await browser.close();
