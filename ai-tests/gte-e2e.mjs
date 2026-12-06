import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

// End-to-end check of the gte engine in the real page: parallel parsing, encoding, SQLite
// persistence across reloads, the hybrid funnel (vector + BM25 → RRF → reranker), the PDF
// reader with the stored bbox highlight. Timings go to results/gte-e2e-<precision>.json.
//   node ai-tests/gte-e2e.mjs [INT8|FP16]
const choice = process.argv[2] ?? 'INT8';
const out = resolve('ai-tests/results');
await mkdir(out + '/ux', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const report = { choice, queries: [] };
const idle = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 240000 });
const cardsNow = () => page.locator('.result-card').evaluateAll((els) => els.map((el) => ({
  crumbs: el.querySelector('.result-crumbs')?.textContent,
  page: el.querySelector('.page-badge')?.textContent ?? null,
  label: el.querySelector('.relevance')?.textContent,
  text: el.querySelector('.result-excerpt')?.textContent,
})));
async function ask(text) {
  const started = Date.now();
  await page.locator('#search-input').fill(text);
  await page.locator('#search-input').press('Enter');
  await idle();
  const cards = await cardsNow();
  report.queries.push({ text, ms: Date.now() - started, cards });
  return cards;
}
try {
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await page.evaluate((c) => { localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', c); }, choice);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  report.isolated = await page.evaluate(() => crossOriginIsolated);
  await page.locator('input[type=file]').setInputFiles(['budget.docx', 'two-pages.pdf', 'sample.md', 'slides.pptx', 'metrics.xlsx'].map((n) => resolve('ai-tests/fixtures/' + n)));
  const started = Date.now();
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 600000 });
  report.indexMs = Date.now() - started;
  report.runtime = (await page.locator('.runtime-rows').innerText()).replace(/\n/g, ' | ');
  assert.equal(await page.locator('.tab-count').innerText(), '5');

  // Cross-lingual: a Chinese question finds the English sentence on PDF page 2.
  const lunar = await ask('月球档案的访问代码是什么');
  assert.ok(lunar[0]?.text.includes('ORBIT-729') && lunar[0].page === 'P.2', 'cross-lingual hit with page badge');
  // Exact codes and numbers come through the BM25 path.
  assert.ok((await ask('NEPTUNE-843'))[0]?.text.includes('NEPTUNE-843'), 'keyword code');
  assert.ok((await ask('Orion spectrometer budget')).some((card) => card.text.includes('73921')), 'table value');
  assert.ok((await ask('lunar retention days')).some((card) => card.text.includes('48271')), 'spreadsheet row');

  // Typing: the skeleton first (minimum time), then results (keyword hits if the model is still
  // busy, else the ranked ones directly).
  await page.locator('#search-input').fill('');
  await page.locator('#search-input').pressSequentially('ORBIT', { delay: 20 });
  await page.locator('.result-list--loading').waitFor({ timeout: 5000 });
  await page.locator('.result-card').first().waitFor({ timeout: 30000 });
  report.keywordFirst = true;
  await idle();

  // Reader: the PDF page is rendered and the stored box of the hit is drawn on it.
  await ask('lunar archive access code');
  await page.locator('.result-card').filter({ has: page.locator('.page-badge') }).first().getByRole('button').first().click();
  await page.locator('.dialog--reader[open] .reader-box').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/ux/20-reader-${choice}.png` });
  report.readerBoxes = await page.locator('.reader-box').count();
  await page.keyboard.press('Escape');

  // Persistence: after a reload the index is still there and searchable without re-importing.
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '5', null, { timeout: 30000 });
  assert.ok((await ask('NEPTUNE passphrase'))[0]?.text.includes('NEPTUNE-843'), 'searchable after reload');
  await page.screenshot({ path: `${out}/ux/21-results-${choice}.png`, fullPage: true });
  assert.deepEqual(errors, []);
  await writeFile(`${out}/gte-e2e-${choice}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ choice, indexMs: report.indexMs, runtime: report.runtime, isolated: report.isolated, queries: report.queries.map((q) => [q.text, q.ms, q.cards.length]) }));
  console.log('gte end-to-end checks passed');
} catch (error) {
  await page.screenshot({ path: `${out}/ux/gte-failure.png`, fullPage: true }).catch(() => {});
  await writeFile(`${out}/gte-failure.txt`, `${error.stack}\n${errors.join('\n')}`);
  throw error;
} finally {
  await browser.close();
}
