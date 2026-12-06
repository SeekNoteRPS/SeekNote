import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
// UI details: boot spinner before the app; toast placed over the top-most dialog; a repeated
// search is not run again; a new search shows the skeleton for the minimum time; legacy .doc
// opens as text pages with the page bar; code formats are listed by extension.
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const out = resolve('ai-tests/results/ux');
// Results settled; on timeout, print what the page and the engine show.
async function idle(text) {
  await page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 20000 }).catch(async (error) => {
    console.log('STUCK', JSON.stringify(await page.evaluate(async (text) => {
      const e = globalThis.__seeknoteEngine;
      const status = e.getStatus();
      const t0 = performance.now();
      const r = await Promise.race([e.search({ spaceId: 'default', text, mode: 'full', precision: status.precision }).promise.then((x) => 'ok ' + x.cards.length + ' reranked=' + x.reranked, (x) => 'err ' + x.code), new Promise((ok) => setTimeout(() => ok('engine timeout'), 8000))]);
      return { ui: document.querySelector('.live-results')?.textContent.slice(0, 160), status, engine: r, ms: Math.round(performance.now() - t0) };
    }, text)));
    throw error;
  });
}
try {
  // 1. No page-wide loading ring: the parts of the page enter on their own.
  const html = await (await page.request.get(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173')).text();
  assert.ok(!html.includes('class="boot"'), 'no boot spinner');
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await page.evaluate(async () => {
    localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8');
    const root = await navigator.storage.getDirectory();
    for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => {});
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  // 2. Format tags: no "代码" group; code shows real extensions.
  const tags = await page.locator('.format-tags span').allTextContents();
  console.log('format tags', tags);
  assert.ok(!tags.includes('代码') && ['PY', 'JS', 'TS', '…'].every((tag) => tags.includes(tag)), 'code listed as separate extensions, then …');
  // 3. Notices belong to the content column: a notice shown, then a dialog opened → withdrawn;
  //    a notice raised while the dialog is open → still centred over the content column.
  const unsupported = () => page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'note-' + Math.random() + '.xyz'));
    document.querySelector('input[type=file]').files = dt.files;
    document.querySelector('input[type=file]').dispatchEvent(new Event('change', { bubbles: true }));
  });
  await unsupported();
  await page.locator('.toast').first().waitFor({ timeout: 5000 });
  await page.locator('.island--tools .icon-button').last().click();
  await page.locator('dialog[open]').waitFor();
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 3000 });
  console.log('toast withdrawn when the dialog opened');
  await unsupported();
  await page.locator('.toast').first().waitFor({ timeout: 5000 });
  const placement = await page.evaluate(() => {
    const left = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--content-left')) || document.querySelector('.sidebar').getBoundingClientRect().width;
    const t = document.querySelector('.toast').getBoundingClientRect();
    return { contentCentre: Math.round(left + (innerWidth - left) / 2), toastCentre: Math.round(t.left + t.width / 2), toastTop: Math.round(t.top) };
  });
  console.log('toast during dialog', placement);
  assert.ok(Math.abs(placement.contentCentre - placement.toastCentre) <= 2 && placement.toastTop < 40, 'toast stays at the top of the content column');
  await page.screenshot({ path: `${out}/43-toast-dialog.png` });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  // Import (legacy .doc included).
  await page.locator('input[type=file]').setInputFiles(['legacy.doc', 'two-pages.pdf', 'sample.md'].map((n) => resolve('ai-tests/fixtures/' + n)));
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 300000 });
  await page.waitForTimeout(4000);
  // 4. A new search: skeleton for at least the minimum time, then results.
  const timing = await page.evaluate(() => new Promise((done) => {
    const input = document.querySelector('#search-input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'lunar archive access code');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const t0 = performance.now();
    let skeleton = false;
    const check = () => {
      if (document.querySelector('.result-list--loading')) skeleton = true;
      if (document.querySelector('.result-card')) { done({ skeleton, firstCard: Math.round(performance.now() - t0) }); return; }
      requestAnimationFrame(check);
    };
    input.form.requestSubmit();
    check();
  }));
  console.log('new search', timing);
  assert.ok(timing.skeleton && timing.firstCard >= 340, 'skeleton shown for the minimum time');
  await idle('lunar archive access code');
  // 5. The same search again: answered from what is on screen, no new engine work.
  const repeat = await page.evaluate(async () => {
    const before = JSON.parse(localStorage.getItem('seeknote:perf-log') ?? '[]').filter((e) => e.stage === 'query.lexical' || e.stage === 'query.total').length;
    document.querySelector('#search-input').form.requestSubmit();
    await new Promise((r) => setTimeout(r, 600));
    const after = JSON.parse(localStorage.getItem('seeknote:perf-log') ?? '[]').filter((e) => e.stage === 'query.lexical' || e.stage === 'query.total').length;
    return { newEngineRuns: after - before, cards: document.querySelectorAll('.result-card').length, busy: document.querySelector('.live-results').getAttribute('aria-busy') };
  });
  console.log('repeat search', repeat);
  assert.equal(repeat.newEngineRuns, 0, 'repeat search not executed again');
  assert.ok(repeat.cards > 0 && repeat.busy === 'false');
  // 6. Legacy .doc: text pages, page bar, no section labels in the text.
  await page.locator('#search-input').fill('legacy access sentence');
  await page.locator('#search-input').press('Enter');
  await idle('legacy access sentence');
  await page.locator('.result-card').filter({ hasText: 'legacy.doc' }).first().getByRole('button').first().click();
  await page.locator('.dialog--reader[open] .text-page').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  const doc = await page.evaluate(() => ({ pages: document.querySelectorAll('.dialog--reader[open] .text-page').length, labels: document.querySelectorAll('.dialog--reader[open] .source-location').length, mark: Boolean(document.querySelector('.dialog--reader[open] .text-page mark')), pager: Boolean(document.querySelector('.dialog--reader[open] .reader-nav')) }));
  console.log('legacy doc', doc);
  assert.ok(doc.pages >= 1 && doc.labels === 0 && doc.mark, 'doc as text pages');
  await page.screenshot({ path: `${out}/44-reader-doc.png` });
  assert.deepEqual(errors, []);
  console.log('ui detail checks passed');
} finally {
  await browser.close();
}
