import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

// Several PDFs in one batch: more files than parse workers, so each parse worker handles more
// than one PDF in a row. Every file must leave "提取正文" and finish (done / duplicate / error).
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await page.evaluate(() => { localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8'); });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  const pdf = await readFile(resolve('ai-tests/fixtures/two-pages.pdf'));
  const mixed = await readFile(resolve('ai-tests/fixtures/mixed.pdf'));
  // Distinct names and bytes (a trailing comment keeps each copy a different document).
  const files = Array.from({ length: 8 }, (_, i) => ({ name: `report-${i + 1}.pdf`, mimeType: 'application/pdf', buffer: Buffer.concat([i % 2 ? mixed : pdf, Buffer.from(`\n%copy ${i}\n`)]) }));
  await page.locator('input[type=file]').setInputFiles(files);
  const started = Date.now();
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 180000 });
  const statuses = await page.locator('.queued-file').evaluateAll((rows) => rows.map((r) => r.className.split(' ').find((c) => c.startsWith('is-'))));
  console.log('batch finished in', Date.now() - started, 'ms', statuses);
  assert.ok(statuses.every((s) => ['is-done', 'is-error'].includes(s)), 'every PDF settled');
  assert.equal(statuses.filter((s) => s === 'is-done').length, 4, 'text PDFs indexed (mixed.pdf has an image-only page → OCR error)');
  assert.deepEqual(errors, []);
  console.log('pdf batch checks passed');
} finally { await browser.close(); }
