import { chromium } from '@playwright/test';
import { resolve } from 'node:path';

// Timing probe on a fresh profile: page open → models ready, a 5-file import, then searches
// (first, repeated, while typing). Prints the app's own performance log per stage.
//   node ai-tests/perf-probe.mjs [INT8|FP16]
const choice = process.argv[2] ?? 'INT8';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const t0 = Date.now();
const mark = (label) => console.log(`${String(Date.now() - t0).padStart(6)} ms  ${label}`);
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
await page.evaluate(async (c) => {
  localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', c);
  const root = await navigator.storage.getDirectory();
  for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => {});
}, choice);
await page.reload();
const t1 = Date.now();
await page.waitForFunction(() => /WASM|WebGPU/.test(document.querySelector('.runtime-rows')?.textContent ?? ''), null, { timeout: 120000 });
console.log(`embedding ready ${Date.now() - t1} ms after load`);
await page.locator('input[type=file]').setInputFiles(['budget.docx', 'two-pages.pdf', 'sample.md', 'slides.pptx', 'metrics.xlsx'].map((n) => resolve('ai-tests/fixtures/' + n)));
const t2 = Date.now();
await page.locator('.process-button').click();
await page.waitForFunction(() => /完成/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 600000 });
console.log(`import 5 files ${Date.now() - t2} ms`);
const idle = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 120000 });
for (const q of ['lunar archive access code', 'Orion spectrometer budget', 'lunar archive access code']) {
  const t = Date.now();
  await page.locator('#search-input').fill(q);
  await page.locator('#search-input').press('Enter');
  await page.locator('.result-card').first().waitFor({ timeout: 120000 });
  const first = Date.now() - t;
  await idle();
  console.log(`search "${q}": first card ${first} ms, final ${Date.now() - t} ms`);
}
// Typing like a person (with pauses), then Enter.
await page.locator('#search-input').fill('');
const t3 = Date.now();
await page.locator('#search-input').pressSequentially('neptune telescope passphrase', { delay: 120 });
await page.locator('#search-input').press('Enter');
await idle();
console.log(`typed query → final ${Date.now() - t3} ms (including ~3.4 s of typing)`);
const log = await page.evaluate(() => JSON.parse(localStorage.getItem('seeknote:perf-log') ?? '[]'));
const by = {};
for (const e of log) (by[e.stage] ??= []).push(Math.round(e.ms));
for (const [stage, list] of Object.entries(by)) console.log(stage.padEnd(16), list.reverse().join(', '));
await browser.close();
