import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
// Features added late: match navigation in the reader, library filter + batch delete, the
// suggestion refresh button, expand easing, and the phone layout with the flat top bar.
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const idle = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 60000 });
try {
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await page.evaluate(async () => {
    localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8');
    const root = await navigator.storage.getDirectory();
    for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => {});
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  await page.locator('input[type=file]').setInputFiles(['C:/Users/zyx/Downloads/实验五_PCA实验报告_周轶翔.docx', 'C:/Users/zyx/Downloads/线性回归实验报告.pdf', ...['budget.docx', 'sample.md', 'metrics.xlsx', 'slides.pptx', 'orbit_tools.py', 'long.txt'].map((n) => resolve('ai-tests/fixtures/' + n))]);
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 400000 });
  await page.waitForTimeout(3000);

  // 1. Match navigation: a query with several passages in one document.
  let opened = false;
  for (const q of ['岭回归 回归系数', '线性回归模型', '主成分 方差', 'PCA 重构']) {
    await page.locator('#search-input').fill(q);
    await page.locator('#search-input').press('Enter');
    await idle();
    const files = await page.locator('.result-card .result-crumbs .is-file').allTextContents();
    const repeated = files.find((f, i) => files.indexOf(f) !== i);
    if (!repeated) continue;
    await page.locator('.result-card').filter({ hasText: repeated }).first().getByRole('button').first().click();
    await page.locator('.dialog--reader[open] .reader-pane.is-shown').waitFor({ timeout: 20000 });
    await page.locator('.dialog--reader[open] .reader-hits').waitFor({ timeout: 10000 });
    const before = await page.locator('.reader-hits-count').textContent();
    await page.locator('.reader-hits button').nth(1).click();
    await page.waitForTimeout(700);
    const after = await page.locator('.reader-hits-count').textContent();
    const current = await page.locator('.dialog--reader[open] .is-current-hit').count();
    console.log('match navigation', q, repeated, before, '→', after, 'current marked', current);
    assert.ok(current === 1 && after !== before, 'next match selected and marked');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.dialog--reader')?.open);
    opened = true;
    break;
  }
  assert.ok(opened, 'found a query with several matches in one document');

  // 2. Expand eases (height animation running on the excerpt).
  const expand = page.locator('.result-card .result-actions button').nth(1);
  if (await expand.count()) {
    await expand.click();
    const animating = await page.evaluate(() => document.querySelector('.result-excerpt')?.getAnimations().length ?? 0);
    console.log('expand animations running', animating);
  }

  // 3. Suggestion refresh: another set of headings.
  await page.locator('#search-input').fill('');
  await page.locator('#search-input').press('Enter').catch(() => {});
  const refresh = page.locator('.suggest-refresh');
  if (await refresh.count()) {
    const first = await page.locator('.suggest-chip').allTextContents();
    await refresh.click();
    await page.waitForTimeout(300);
    const second = await page.locator('.suggest-chip').allTextContents();
    console.log('suggestions', first, '→', second);
    assert.notDeepEqual(first, second, 'refresh shows other suggestions');
  } else console.log('suggestions: refresh button not shown (too few headings)');

  // 4. Library: filter by format, select two, delete in one go.
  await page.locator('.browse-switch [role="tab"]').nth(1).click();
  const total = Number(await page.locator('.tab-count').textContent());
  // Categories: 文档 = PDF + Word (here: the PCA report, the regression report, budget.docx).
  await page.locator('.library-formats .category-option').filter({ hasText: '文档' }).click();
  const pdfRows = await page.locator('.doc-row').count();
  await page.locator('.library-formats .category-option').first().click();
  await page.locator('.library-search input').fill('sample');
  const nameRows = await page.locator('.doc-row').count();
  await page.locator('.library-search input').fill('');
  await page.locator('.doc-check').nth(0).click();
  await page.locator('.doc-check').nth(1).click();
  await page.locator('.library-delete').click();
  await page.locator('.library-delete').click();
  await page.waitForFunction((n) => Number(document.querySelector('.tab-count')?.textContent) === n - 2, total, { timeout: 10000 });
  console.log('library', { total, pdfRows, nameRows, afterDelete: Number(await page.locator('.tab-count').textContent()) });
  assert.ok(pdfRows === 3 && nameRows === 1, 'category and name filters');

  // 5. Phone: top bar, intake and no horizontal overflow.
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', isMobile: true, hasTouch: true });
  await phone.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await phone.waitForTimeout(2500);
  const phoneCheck = await phone.evaluate(() => ({ overflowX: document.querySelector('.content-viewport').scrollWidth > innerWidth + 1, topbar: Math.round(document.querySelector('.topbar').getBoundingClientRect().height), menu: Boolean(document.querySelector('.island--crumb .icon-button')) }));
  await phone.screenshot({ path: resolve('ai-tests/results/ux/50-phone.png') });
  console.log('phone', phoneCheck);
  assert.ok(!phoneCheck.overflowX && phoneCheck.menu, 'phone layout');
  await phone.close();
  assert.deepEqual(errors, []);
  console.log('feature checks passed');
} finally {
  await browser.close();
}
