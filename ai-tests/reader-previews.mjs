import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

// Reader previews per format, in the real page: PDF page with box, Word pages, Excel grid,
// slides, line-numbered Markdown and code with syntax colours. Screenshots: results/ux/30-*.
const out = resolve('ai-tests/results/ux');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const errors = [];
const widths = {};
page.on('pageerror', (e) => errors.push(e.message));
const idle = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 240000 });
const cases = [
  { query: 'lunar archive access code', file: 'two-pages.pdf', ready: '.reader-box', name: 'pdf' },
  { query: 'Orion spectrometer budget 73921', file: 'budget.docx', ready: '.docx-host section.docx .docx-hit', name: 'docx' },
  { query: 'lunar retention 48271 days', file: 'metrics.xlsx', ready: '.sheet-grid tr.is-hit', name: 'xlsx' },
  { query: 'NEPTUNE-843 telescope passphrase', file: 'slides.pptx', ready: '.slide.is-hit', name: 'pptx' },
  { query: 'markdown archive key MARKDOWN-618', file: 'sample.md', ready: '.code-view li.is-hit', name: 'md' },
  { query: 'archive checksum seed QUASAR-517', file: 'orbit_tools.py', ready: '.code-view li.is-hit .hljs-comment', name: 'code' },
];
try {
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await page.evaluate(() => { localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8'); });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  await page.locator('input[type=file]').setInputFiles(cases.map((c) => resolve('ai-tests/fixtures/' + c.file)));
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 600000 });
  for (const item of cases) {
    await page.locator('#search-input').fill(item.query);
    await page.locator('#search-input').press('Enter');
    await idle();
    await page.locator('.result-card').filter({ hasText: item.file }).first().getByRole('button').first().click();
    await page.locator(`.dialog--reader[open] ${item.ready}`).first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/30-reader-${item.name}.png` });
    const box = await page.locator('.dialog--reader[open]').boundingBox();
    assert.ok(box.width >= 1430 && box.height >= 990, `full screen (${box.width}x${box.height})`);
    // Same column width for every format (PDF page, Word page, slide, sheet, code).
    const width = await page.evaluate(() => {
      const pane = document.querySelector('.dialog--reader[open] .reader-pane:not([hidden])');
      const node = pane.querySelector('.reader-page, .docx-host section.docx, .slide-canvas, .sheet-view, .code-view');
      return Math.round(node.getBoundingClientRect().width);
    });
    widths[item.name] = width;
    assert.ok(Math.abs(width - 880) <= 2, `${item.name} preview width ${width}`);
    // The hit is in view when the reader opens.
    const hitVisible = await page.evaluate((selector) => {
      const scroller = document.querySelector('.dialog--reader[open] .source-body');
      const hit = document.querySelector(`.dialog--reader[open] ${selector}`);
      const a = scroller.getBoundingClientRect();
      const b = hit.getBoundingClientRect();
      return b.bottom > a.top && b.top < a.bottom;
    }, item.ready);
    assert.ok(hitVisible, `${item.name}: match visible on open`);
    // Only the original rendering, no extracted-text view.
    assert.equal(await page.locator('.dialog--reader .reader-mode, .dialog--reader .reader-outline').count(), 0, 'no text view');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.dialog--reader')?.open);
    console.log('preview ok:', item.name);
  }
  console.log('preview widths:', widths);
  // The reader keeps its content mounted for quick reopening; closed means the dialog is shut.
  if (await page.evaluate(() => document.querySelector('.dialog--reader')?.open)) throw new Error('reader left open');
  // Page bar: the PDF opens on its hit page (2), "previous" goes to 1, typing 2 jumps back.
  await page.locator('#search-input').fill('lunar archive access code');
  await page.locator('#search-input').press('Enter');
  await idle();
  await page.locator('.result-card').filter({ hasText: 'two-pages.pdf' }).first().getByRole('button').first().click();
  await page.locator('.dialog--reader[open] .reader-box').first().waitFor();
  const pageNow = () => page.locator('.dialog--reader .reader-page-input').inputValue();
  await page.waitForFunction(() => document.querySelector('.dialog--reader .reader-page-input')?.value === '2', null, { timeout: 5000 });
  await page.locator('.dialog--reader .reader-pager button').first().click();
  await page.waitForFunction(() => document.querySelector('.dialog--reader .reader-page-input')?.value === '1', null, { timeout: 5000 });
  const input = page.locator('.dialog--reader .reader-page-input');
  await input.fill('2');
  await input.press('Enter');
  await page.waitForFunction(() => document.querySelector('.dialog--reader .reader-page-input')?.value === '2', null, { timeout: 5000 });
  console.log('page bar ok:', await pageNow());
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.dialog--reader')?.open);
  // Typing in the search box must not move the page (only Enter may scroll to the results).
  await page.evaluate(() => document.querySelector('.content-viewport').scrollTo(0, 0));
  await page.locator('#search-input').fill('');
  await page.locator('#search-input').pressSequentially('lunar archive code', { delay: 60 });
  await page.waitForTimeout(2500);
  const scrolled = await page.evaluate(() => document.querySelector('.content-viewport').scrollTop);
  console.log('page scroll while typing:', scrolled);
  assert.equal(scrolled, 0, 'typing keeps the page still');
  assert.deepEqual(errors, []);
  console.log('reader preview checks passed');
} finally {
  await browser.close();
}
