import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
// Jupyter notebooks end to end: the format is offered (Jupyter tag, file picker), notebooks are
// imported, found (Markdown text, code, printed output, Chinese questions), and open in the
// reader as cells with outputs and pictures, the matched cell marked and in view.
const url = process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173';
const out = resolve('ai-tests/results/ux');
await mkdir(out, { recursive: true });
const real = 'C:/Users/zyx/Downloads/机器学习-2026秋-实验五_PCA_课堂练习.ipynb';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const idle = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 60000 });
async function ask(text) {
  await page.locator('#search-input').fill(text);
  await page.locator('#search-input').press('Enter');
  await page.waitForFunction((q) => document.querySelector('.results-head h3')?.textContent.includes(q), text);
  await idle();
  return page.locator('.result-card').evaluateAll((cards) => cards.map((card) => ({ file: card.querySelector('.result-crumbs .is-file')?.textContent, text: card.querySelector('.result-excerpt')?.textContent ?? '' })));
}
async function openReader(card) {
  await card.getByRole('button').first().click();
  await page.locator('.dialog--reader[open] .reader-pane.is-shown .nb-view').waitFor({ timeout: 20000 });
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const body = document.querySelector('.dialog--reader[open] .source-body');
    const view = body.getBoundingClientRect();
    const hit = document.querySelector('.nb-cell.is-hit');
    const box = hit?.getBoundingClientRect();
    const images = [...document.querySelectorAll('.nb-view img')];
    return {
      cells: document.querySelectorAll('.nb-cell').length,
      code: document.querySelectorAll('.nb-cell.is-code').length,
      markdown: document.querySelectorAll('.nb-cell.is-markdown .nb-md').length,
      prompts: [...document.querySelectorAll('.nb-prompt')].slice(0, 3).map((n) => n.textContent),
      hits: document.querySelectorAll('.nb-cell.is-hit').length,
      hitText: hit?.textContent.slice(0, 80),
      hitInView: Boolean(box && box.top < view.bottom && box.bottom > view.top),
      images: images.length,
      imagesDrawn: images.filter((img) => img.complete && img.naturalWidth > 0).length,
      coloured: document.querySelectorAll('.nb-code .hljs-keyword').length > 0,
      htmlInjected: document.querySelector('.nb-view table:not(.nb-md table)') !== null || document.querySelector('.nb-view script') !== null,
      badge: document.querySelector('.reader-badge')?.textContent,
    };
  });
}
const closeReader = async () => { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.dialog--reader')?.open); };
try {
  await page.goto(url);
  await page.evaluate(async () => {
    localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8');
    const root = await navigator.storage.getDirectory();
    for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => {});
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  // 1. Offered: the Jupyter tag, and the picker accepts .ipynb.
  const offer = await page.evaluate(() => ({ tags: [...document.querySelectorAll('.format-tags span')].map((n) => n.textContent), accept: document.querySelector('input[type=file]').accept }));
  console.log('formats', offer.tags.join(' '), '| accept has .ipynb:', offer.accept.split(',').includes('.ipynb'));
  assert.ok(offer.tags.includes('Jupyter') && offer.accept.split(',').includes('.ipynb'), 'notebooks offered');
  await page.screenshot({ path: `${out}/70-formats-jupyter.png`, clip: await page.locator('.intake-drop').boundingBox() });

  // 2. Import a real notebook, the test notebook and one other document.
  await page.locator('input[type=file]').setInputFiles([real, resolve('ai-tests/fixtures/notebook.ipynb'), resolve('ai-tests/fixtures/sample.md')]);
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 400000 });
  const statuses = await page.locator('.queued-file').evaluateAll((rows) => rows.map((row) => `${row.querySelector('.queued-file-name, strong')?.textContent ?? ''} ${row.className.match(/is-\w+/g)?.join(' ')}`));
  console.log('import', statuses);
  assert.equal(await page.locator('.queued-file.is-done').count(), 3, 'all three imported');

  // 3. Library row: IPYNB badge and the cell count.
  await page.locator('.browse-switch [role="tab"]').nth(1).click();
  const rows = await page.locator('.doc-row').evaluateAll((list) => list.map((row) => ({ icon: row.querySelector('.doc-icon')?.textContent, name: row.querySelector('.doc-main strong')?.textContent, meta: row.querySelector('.doc-main')?.textContent })));
  console.log('library', rows.map((r) => `${r.icon} ${r.name}`));
  const saturn = rows.find((r) => r.name === 'notebook.ipynb');
  assert.ok(saturn && saturn.icon === 'IPYNB' && saturn.meta.includes('6 个单元格'), `notebook row (${saturn?.meta})`);
  const codeTab = await page.locator('.library-formats .category-option').filter({ hasText: '代码' }).count();
  assert.equal(codeTab, 1, 'notebooks listed under 代码');
  await page.locator('.browse-switch [role="tab"]').nth(0).click();

  // 4. Found by Markdown text, printed output and code; Chinese question on the real notebook.
  const archive = await ask('JUPITER-512');
  console.log('JUPITER-512 →', archive[0]);
  assert.ok(archive[0]?.file === 'notebook.ipynb' && archive[0].text.includes('JUPITER-512'));
  const printed = await ask('ring sensor accuracy');
  console.log('ring sensor accuracy →', printed.slice(0, 2));
  assert.ok(printed.some((card) => card.file === 'notebook.ipynb' && card.text.includes('0.9375')), 'printed output found');
  const chinese = await ask('只在训练数据上拟合缺失值填充');
  console.log('只在训练数据上拟合缺失值填充 →', chinese.slice(0, 2).map((c) => [c.file, c.text.slice(0, 60)]));
  assert.ok(chinese[0]?.file?.endsWith('PCA_课堂练习.ipynb'), 'Chinese question answered from the real notebook');

  // 5. Reader: cells, prompts, colours, pictures, the match marked and in view; no notebook HTML.
  const realView = await openReader(page.locator('.result-card').first());
  console.log('reader (real)', realView);
  assert.ok(realView.cells >= 20 && realView.code >= 8 && realView.markdown >= 10, 'cells laid out');
  assert.ok(realView.hits >= 1 && realView.hitInView, 'match marked and scrolled into view');
  assert.ok(realView.images >= 5 && realView.imagesDrawn === realView.images, 'figures drawn');
  assert.ok(realView.coloured && !realView.htmlInjected && realView.badge === 'IPYNB');
  await page.screenshot({ path: `${out}/71-reader-notebook.png` });
  await closeReader();
  await ask('JUPITER-512');
  const fixtureView = await openReader(page.locator('.result-card').first());
  console.log('reader (fixture)', fixtureView);
  assert.ok(fixtureView.hitText.includes('JUPITER-512') && fixtureView.images === 2 && fixtureView.imagesDrawn === 2, 'attachment and figure drawn');
  const error = await page.locator('.nb-text.is-error').textContent();
  assert.equal(error, 'ZeroDivisionError: division by zero');
  await page.screenshot({ path: `${out}/72-reader-notebook-fixture.png` });
  await closeReader();
  // Dark theme and phone width: still readable, no horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.locator('.result-card').first().getByRole('button').first().click();
  await page.locator('.dialog--reader[open] .reader-pane.is-shown .nb-view').waitFor({ timeout: 20000 });
  await page.waitForTimeout(400);
  const phone = await page.evaluate(() => { const body = document.querySelector('.dialog--reader[open] .source-body'); return { overflow: body.scrollWidth > body.clientWidth + 1 }; });
  await page.screenshot({ path: `${out}/73-reader-notebook-phone-dark.png` });
  assert.ok(!phone.overflow, 'no sideways scrolling on a phone');
  await closeReader();
  assert.deepEqual(errors, []);
  console.log('notebook checks passed');
} finally {
  await browser.close();
}
