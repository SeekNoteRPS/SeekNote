import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
// Switching to English must leave no Chinese interface text anywhere (results, library,
// reader). Only English documents are imported, so any Chinese left is interface text.
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
await page.goto('http://127.0.0.1:5173');
await page.evaluate(async () => { localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8'); const root = await navigator.storage.getDirectory(); for await (const [n] of root.entries()) await root.removeEntry(n, { recursive: true }).catch(() => {}); });
await page.reload();
await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
// English-content files only, so any Chinese left is interface text.
await page.locator('input[type=file]').setInputFiles(['budget.docx', 'two-pages.pdf', 'slides.pptx', 'metrics.xlsx', 'orbit_tools.py', 'bad.pdf'].map((n) => resolve('ai-tests/fixtures/' + n)));
await page.locator('.process-button').click();
await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 300000 });
await page.locator('#search-input').fill('lunar archive access code'); await page.locator('#search-input').press('Enter');
await page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 60000 });
await page.locator('.locale-toggle label').filter({ hasText: 'EN' }).click();
await page.waitForTimeout(800);
const scan = () => page.evaluate(() => {
  const out = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    if (!/[\u3400-\u9fff]/.test(text)) continue;
    const el = node.parentElement;
    if (!el || el.closest('[hidden], dialog:not([open]), .locale-toggle') || !el.getClientRects().length) continue;
    const owner = el.closest('[class]');
    const key = owner ? owner.tagName.toLowerCase() + '.' + [...owner.classList].slice(0, 2).join('.') : el.tagName;
    if (!out.has(key)) out.set(key, text.slice(0, 50));
  }
  return [...out].map(([k, v]) => `${k} :: ${v}`).join('\n');
});
const results = await scan();
console.log('results tab:', results || 'all English');
await page.locator('.browse-switch [role="tab"]').nth(1).click();
await page.waitForTimeout(500);
const library = await scan();
console.log('library tab:', library || 'all English');
await page.locator('.doc-row').first().locator('.doc-actions button').first().click();
await page.waitForTimeout(1500);
const reader = await scan();
console.log('reader:', reader || 'all English');
assert.equal(results + library + reader, '', 'no Chinese left after switching to English');
console.log('locale switch checks passed');
await browser.close();
