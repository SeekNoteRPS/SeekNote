import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

// Workflow check of the reworked intake / progress / results UI against the real engine:
// worker-backed parsing and INT8 inference, duplicate skip, a failed file with retry, the
// pipeline states, result cards, the source dialog focus, library rows, and layout at 390px.
const out = resolve('ai-tests/results/ux'); await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[console.${m.type()}] ${m.text()}`); });
const fixture = (name) => resolve(`ai-tests/fixtures/${name}`);
const log = (...args) => console.log('[ux]', ...args);
// Geometry that must not move: drop zone, each intake column, and the browse well.
const geometry = () => page.evaluate(() => {
  const h = (selector) => Math.round(document.querySelector(selector)?.getBoundingClientRect().height ?? -1);
  const overflow = [...document.querySelectorAll('.intake-stage')].some((stage) => stage.scrollHeight > stage.clientHeight + 1);
  return { drop: h('.intake-drop, .intake-paste'), add: h('.stage-add'), queue: h('.stage-queue'), progress: h('.stage-progress'), well: h('.well'), overflow };
});
const shapes = [];
const snap = async (label) => { const g = await geometry(); shapes.push({ label, ...g }); return g; };
try {
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await page.evaluate(() => { localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8'); });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  await page.screenshot({ path: `${out}/01-empty.png`, fullPage: true });
  await snap('empty');
  assert.equal(await page.locator('.model-line').count(), 0, 'no separate model line');
  log('process hint', await page.locator('.process-hint').innerText().catch(() => '(none)'));
  await page.getByRole('button', { name: /粘贴文字/ }).click();
  await page.locator('#paste-input').waitFor();
  await snap('paste mode');
  await page.keyboard.press('Escape');

  await page.locator('input[type=file]').setInputFiles(['budget.docx', 'two-pages.pdf', 'bad.doc', 'sample.md'].map(fixture));
  assert.equal(await page.locator('.queued-file').count(), 4);
  await snap('queued');
  // Track how many files are past "waiting" but not yet embedding at the same time (parallel parsing).
  await page.evaluate(() => {
    window.__peak = 0;
    const measure = () => { window.__peak = Math.max(window.__peak, document.querySelectorAll('.queued-file.is-parsing, .queued-file.is-parsed').length); };
    new MutationObserver(measure).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  });
  await page.locator('.process-button').click();
  await page.locator('.pipeline li.is-current').first().waitFor({ timeout: 60000 });
  await snap('running');
  // A file added while the batch runs joins it without pressing the button again.
  await page.locator('input[type=file]').setInputFiles([fixture('slides.pptx')]);
  await page.waitForFunction(() => [...document.querySelectorAll('.queued-file')].some((row) => row.textContent.includes('slides.pptx') && !row.classList.contains('is-pending')), null, { timeout: 30000 });
  await page.screenshot({ path: `${out}/02-running.png`, fullPage: true });
  const engineMode = await page.locator('.runtime-rows').innerText();
  log('runtime rows', engineMode.replace(/\n/g, ' | '));
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 240000 });
  await page.screenshot({ path: `${out}/03-finished.png`, fullPage: true });
  await snap('finished');
  const statuses = await page.locator('.queued-file').evaluateAll((rows) => rows.map((row) => row.className.split(' ').find((c) => c.startsWith('is-'))));
  log('statuses', statuses, 'peak parallel parse', await page.evaluate(() => window.__peak));
  assert.deepEqual(statuses, ['is-done', 'is-done', 'is-error', 'is-done', 'is-done']);
  assert.ok(await page.evaluate(() => window.__peak) >= 2, 'files were parsed in parallel');
  assert.equal(await page.locator('.tab-count').innerText(), '4');
  assert.match(await page.locator('.process-button').innerText(), /重试 1 份/);
  // Wheel over an inner list that is at its end carries on to the page.
  await page.evaluate(() => document.querySelector('.content-viewport').scrollTo(0, 0));
  const list = await page.locator('.queue-list').boundingBox();
  await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2);
  // First gesture scrolls the list to its end; the next one (a new gesture) moves the page.
  await page.mouse.wheel(0, 1200);
  await page.waitForTimeout(700);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(500);
  const pageScrolled = await page.evaluate(() => document.querySelector('.content-viewport').scrollTop);
  log('page scroll after wheel over queue list', pageScrolled);
  assert.ok(pageScrolled > 0, 'page scrolls with the pointer over the queue list');

  // Same content again under another name is skipped before any model work.
  await page.locator('input[type=file]').setInputFiles([{ name: 'copy-of-sample.md', mimeType: 'text/markdown', buffer: await (await import('node:fs/promises')).readFile(fixture('sample.md')) }]);
  await page.locator('.process-button').click();
  await page.locator('.queued-file.is-duplicate').waitFor({ timeout: 60000 });
  assert.equal(await page.locator('.tab-count').innerText(), '4');

  await page.locator('#search-input').fill('What is the Orion spectrometer budget?');
  await page.locator('#search-input').press('Enter');
  await page.locator('.result-card').filter({ hasText: '73921' }).waitFor({ timeout: 120000 });
  await page.screenshot({ path: `${out}/04-results.png`, fullPage: true });
  await snap('results');
  assert.equal(await page.locator('.result-excerpt').evaluateAll((nodes) => nodes.some((n) => getComputedStyle(n).overflowY === 'auto' || getComputedStyle(n).overflowY === 'scroll')), false, 'excerpts must not scroll');

  const opener = page.locator('.result-card').filter({ hasText: '73921' }).getByRole('button').first();
  await opener.click();
  // The reader opens beside the page with the Word layout preview; the matched row is marked and in view.
  await page.locator('.dialog--reader[open] .docx-host .docx-hit').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/05-source.png` });
  const hitVisible = await page.evaluate(() => {
    const body = document.querySelector('.dialog--reader .source-body'); const hit = body.querySelector('.docx-hit');
    const a = body.getBoundingClientRect(); const b = hit.getBoundingClientRect();
    return b.top >= a.top - 1 && b.top < a.bottom;
  });
  assert.equal(hitVisible, true, 'matched paragraph scrolled into view');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.dialog--source').open);

  await page.getByRole('tab', { name: /文档库/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/06-library.png`, fullPage: true });
  await snap('library');
  console.table(shapes);
  for (const key of ['drop', 'add', 'queue', 'progress', 'well']) assert.equal(new Set(shapes.map((s) => s[key])).size, 1, `${key} height must stay fixed`);
  assert.equal(shapes.some((s) => s.overflow), false, 'no intake column overflows its fixed height');
  const wellHeight = await page.locator('.well').evaluate((n) => n.getBoundingClientRect().height);
  log('library well height', wellHeight);

  // Retry the failed file: it fails again with the same reason, nothing is duplicated.
  await page.getByRole('tab', { name: /搜索结果/ }).click();
  await page.locator('.queued-file.is-error button[aria-label^="重试"]').click();
  await page.waitForFunction(() => document.querySelector('.queued-file.is-error') && !document.querySelector('.queued-file.is-parsing, .queued-file.is-parsed, .queued-file.is-embedding, .queued-file.is-scheduled'), null, { timeout: 60000 });
  assert.equal(await page.locator('.tab-count').innerText(), '4');

  // New space: starts empty, intake focused; the default space keeps its documents.
  await page.locator('.side-label-add').click();
  await page.locator('#space-name').fill('UX space');
  await page.locator('.space-form').evaluate((f) => f.requestSubmit());
  await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '0');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/07-new-space.png`, fullPage: true });
  await page.locator('.space-card').filter({ hasText: '默认笔记空间' }).click();
  await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '4');

  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    await page.evaluate((mode) => { document.documentElement.dataset.theme = mode; }, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => document.querySelector('.content-viewport').scrollTo(0, 0));
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/08-mobile-${theme}.png`, fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `no horizontal overflow (${theme})`);
  }
  const unexpected = errors.filter((e) => !/Download the React DevTools/.test(e));
  log('page errors', unexpected);
  assert.deepEqual(unexpected.filter((e) => !e.startsWith('[console.warning]')), []);
  await writeFile(`${out}/ux.json`, JSON.stringify({ statuses, engineMode, wellHeight, shapes, errors: unexpected }, null, 2));
  log('UX workflow checks passed');
} catch (error) {
  await page.screenshot({ path: `${out}/failure.png`, fullPage: true }).catch(() => { });
  await writeFile(`${out}/failure.txt`, `${error.stack}\n${errors.join('\n')}\n${await page.locator('body').innerText().catch(() => '')}`);
  throw error;
} finally { await browser.close(); }
