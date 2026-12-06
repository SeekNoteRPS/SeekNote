import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

// Reader stability: reopening a document must not rebuild the preview (same DOM nodes, no
// loading state); PDFs scroll through all pages vertically; the page bar jumps between pages.
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const idle = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 240000 });
async function open(query, file) {
  await page.locator('#search-input').fill(query);
  await page.locator('#search-input').press('Enter');
  await idle();
  await page.locator('.result-card').filter({ hasText: file }).first().getByRole('button').first().click();
  await page.locator('.dialog--reader[open]').waitFor();
}
const close = async () => { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.dialog--reader')?.open); };
try {
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await page.evaluate(() => { localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8'); });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  await page.locator('input[type=file]').setInputFiles(['budget.docx', 'two-pages.pdf'].map((n) => resolve('ai-tests/fixtures/' + n)));
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 300000 });

  // Word: tag the rendered page, toggle views, the same node must still be there.
  await open('Orion spectrometer budget', 'budget.docx');
  await page.locator('.docx-host section.docx').first().waitFor();
  await page.evaluate(() => { document.querySelector('.docx-host section.docx').dataset.probe = 'kept'; });
  assert.equal(await page.locator('.dialog--reader .reader-outline').count(), 0, 'only the original is shown');
  await close();
  // Reopen: content in the first frame, the layout itself not rebuilt.
  await page.locator('.result-card').filter({ hasText: 'budget.docx' }).first().getByRole('button').first().click();
  const firstFrame = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done({
    loading: Boolean(document.querySelector('.dialog--reader .reader-status:not([hidden])')),
    kept: document.querySelector('.docx-host section.docx')?.dataset.probe ?? null,
  }))));
  console.log('reopen first frame', firstFrame);
  assert.equal(firstFrame.loading, false, 'no loading state on reopen');
  assert.equal(firstFrame.kept, 'kept', 'reopen reuses the rendered layout');
  await close();

  // PDF: all pages stacked; scrolling moves through them; toggling keeps rendered canvases.
  await open('lunar archive access code', 'two-pages.pdf');
  await page.locator('.pdf-view .reader-page').nth(1).waitFor();
  const pages = await page.locator('.pdf-view .reader-page').count();
  assert.equal(pages, 2, 'every page is in the scroll');
  const tops = await page.locator('.pdf-view .reader-page').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  assert.ok(tops[1] > tops[0], 'pages stacked vertically');
  await page.waitForTimeout(600);
  await page.evaluate(() => { document.querySelector('.pdf-view canvas').dataset.probe = 'kept'; });
  await page.locator('.reader-pager button').first().click();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => document.querySelector('.pdf-view canvas')?.dataset.probe), 'kept', 'page jumps keep rendered PDF pages');
  console.log('pager', await page.locator('.reader-pager').innerText());
  await close();
  assert.deepEqual(errors, []);
  console.log('reader stability checks passed');
} finally { await browser.close(); }
