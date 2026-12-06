import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
if (existsSync(resolve('ai-tests/tools/ffmpeg-1013'))) process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('ai-tests/tools');
const { chromium } = await import('@playwright/test');
const origin = process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173';
const output = resolve('ai-tests/results'); await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', recordVideo: { dir: output, size: { width: 1280, height: 800 } } });
const page = await context.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (msg) => { if (msg.text().startsWith('[verification]')) console.log(msg.text()); });
try {
 await page.goto(origin); await page.evaluate(() => localStorage.setItem('seeknote:locale', 'zh-CN'));await page.reload();
 await page.locator('input[type=file]').waitFor({ state: 'attached' });
 await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
 await page.screenshot({ path: `${output}/desktop-empty.png`, fullPage: true });
 const names = ['two-pages.pdf', 'budget.docx', 'legacy.doc', 'slides.pptx', 'metrics.xlsx', 'sample.txt', 'sample.md', 'long.txt', 'encrypted.pdf', 'scan.pdf', 'mixed.pdf', 'empty.pdf', 'bad.pdf', 'bad.doc'];
 const payloads = await Promise.all(names.map(async (name) => ({ name, bytes: [...await readFile(new URL(`./fixtures/${name}`, import.meta.url))] })));
 const report = await page.evaluate(async (files) => {
  const { ConnectorRegistry } = await import('/src/core/registry.js');
  const { KnowledgeStore, indexFile, queryKnowledge } = await import('/src/core/knowledge.js');
  const { withEmbedder } = await import('/src/core/embedding.js');
  const markdown = (await import('/extensions/markdown/index.js')).default;
  const registry = new ConnectorRegistry();registry.register(markdown);
  const f = (name) => { const x = files.find((x) => x.name === name);return new File([new Uint8Array(x.bytes)], x.name); };
  const result = { parserFailures: [], precisions: [], progress: [] };
  for (const [name, expected] of [['encrypted.pdf', 'encrypted_document'], ['scan.pdf', 'ocr_required'], ['mixed.pdf', 'ocr_required'], ['empty.pdf', 'empty_document'], ['bad.pdf', 'parse_failed'], ['bad.doc', 'parse_failed']]) {
   try { await registry.extract({ fileName: name, bytes: new Uint8Array(await f(name).arrayBuffer()) });throw new Error(`Unexpected parsing success ${name}`); }
   catch (error) { if (error.code !== expected) throw error;result.parserFailures.push({ name, code: error.code }); }
  }
  const scenarios = [
   ['two-pages.pdf', 'What is the lunar archive access code?', 'ORBIT-729', 'page', 2],
   ['budget.docx', 'What is the budget for the Orion spectrometer?', '73921', 'row', 2],
   ['legacy.doc', 'What is the legacy access sentence?', 'LEGACY-592', 'kind', 'doc'],
   ['slides.pptx', 'What is the unique telescope passphrase in Neptune findings?', 'NEPTUNE-843', 'slide', 3],
   ['metrics.xlsx', 'How many days is lunar retention?', '48271', 'range', 'A2:B2'],
  ];
  const stores = {};
  for (const precision of ['INT8', 'FP16']) {
   console.log('[verification] actual gte precision ' + precision);
   const store = stores[precision] = new KnowledgeStore(); const found = [];
   await withEmbedder(precision, async (embedder) => {
    for (const [name, question, expected, field, value] of scenarios) {
     const spaceId = name;
     const document = await indexFile({ file: f(name), spaceId, registry, store, embedder });
     const hits = await queryKnowledge({ text: question, spaceId, store, embedder });
     const hit = hits.find((h) => h.text.includes(expected));
     if (!hit || hit.source?.[field] !== value || hit.fileName !== name) throw new Error(`Missing source: ${precision} ${name} ${JSON.stringify(hits)}`);
     found.push({ fileName: name, source: hit.source, score: hit.score, chunks: document.chunks.length });
    }
    if (store.documents('never-imported').length) throw new Error('Cross-space leakage');
   });
   result.precisions.push({ precision, hits: found });
  }
  await withEmbedder('INT8', async (embedder) => {
   const hits = await queryKnowledge({ text: 'archive access code', spaceId: 'two-pages.pdf', store: stores.INT8, embedder });
   if (!hits.some((x) => x.source?.page === 2)) throw new Error('Switch-back precision lost its index');
   const store = new KnowledgeStore();
   await indexFile({ file: f('long.txt'), spaceId: 'long', registry, store, embedder, onProgress: (p) => result.progress.push(p) });
   if (!result.progress.some((p) => p.processed > 0 && p.processed < p.chunks)) throw new Error('No intermediate progress');
  });
  return result;
 }, payloads);
 console.log('Real inference checks passed');
 await writeFile(`${output}/inference.json`, JSON.stringify(report, null, 2));
 // Exercise the actual page pipeline, mixed batch failure, real retrieval and dialog exits.
 await page.locator('input[type=file]').setInputFiles(['budget.docx', 'bad.doc'].map((name) => resolve(`ai-tests/fixtures/${name}`)));
 await page.locator('.process-button').click();
 await page.waitForFunction(() => document.querySelector('.file-error') && [...document.querySelectorAll('.badge')].some((x) => /1/.test(x.textContent)), null, { timeout: 240000 });
 await page.locator('#search-input').fill('What is the Orion spectrometer budget?');await page.locator('#search-input').press('Enter');
 await page.locator('.result-card').filter({ hasText: '73921' }).waitFor({ timeout: 120000 });
 await page.screenshot({ path: `${output}/desktop-search.png`, fullPage: true });
 const opener = page.locator('.result-card').filter({ hasText: '73921' }).getByRole('button').first();
 await opener.click();await page.locator('.dialog--source[open]').waitFor();
 const before = await page.locator('.dialog--source').boundingBox();
 await page.locator('.dialog--source').getByRole('button', { name: '关闭', exact: true }).click();
 const retained = await page.locator('.source-body').innerText();assert.ok(retained.includes('73921'));
 await page.waitForFunction(() => !document.querySelector('.dialog--source').open);
 assert.equal(await opener.evaluate((e) => document.activeElement === e), true);
 await opener.click();await page.keyboard.press('Escape');await page.waitForFunction(() => !document.querySelector('.dialog--source').open);
 await opener.click();await page.mouse.click(2, 2);await page.waitForFunction(() => !document.querySelector('.dialog--source').open);
 report.dialog = { width: before.width, height: before.height, retainedOnExit: true, focusRestored: true, closeEscBackdrop: true };
 for (const reducedMotion of ['no-preference', 'reduce']) for (const colorScheme of ['light', 'dark']) {
  await page.emulateMedia({ reducedMotion, colorScheme });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.querySelector('.content-viewport').scrollTo(0, 0));
  await page.waitForTimeout(650);
  const name = `mobile-${colorScheme}-${reducedMotion}`;
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, name);
 }
 await page.evaluate(async () => (await import('/src/i18n/index.js')).setLocale('en'));
 await page.waitForTimeout(650);
 await page.screenshot({ path: `${output}/mobile-english.png`, fullPage: true });
 assert.deepEqual(errors, []);
 report.pageErrors = errors;report.completedAt = new Date().toISOString();
 await writeFile(`${output}/browser.json`, JSON.stringify(report, null, 2));
 console.log('Browser UI checks passed');
} catch (error) {
 await page.screenshot({ path: `${output}/failure.png`, fullPage: true }).catch(() => {});
 await writeFile(`${output}/failure.txt`, error.stack + '\n' + errors.join('\n') + '\n' + await page.locator('body').innerText().catch(() => ''));
 throw error;
} finally { await context.close(); await browser.close(); }
