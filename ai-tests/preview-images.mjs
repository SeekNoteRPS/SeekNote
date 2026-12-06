import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
// Images in previews: imports documents that contain pictures, opens each in the reader and
// counts the images that actually rendered (decoded, non-zero size).
//   node ai-tests/preview-images.mjs file.docx file.pptx …
const files = process.argv.slice(2).map((f) => resolve(f)).filter(existsSync);
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
await page.evaluate(async () => {
  localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8');
  const root = await navigator.storage.getDirectory();
  for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => {});
});
await page.reload();
await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
await page.locator('input[type=file]').setInputFiles(files);
await page.locator('.process-button').click();
await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 600000 });
await page.locator('.browse-switch [role="tab"]').nth(1).click();
const rows = await page.locator('.doc-row').count();
const report = [];
for (let i = 0; i < rows; i++) {
  const row = page.locator('.doc-row').nth(i);
  const name = await row.locator('strong').textContent();
  await row.locator('.doc-actions button').first().click();
  await page.locator('.dialog--reader[open] .reader-pane').waitFor({ timeout: 30000 });
  if (/\.pdf$/i.test(name)) { await page.waitForSelector('.pdf-view [data-page="3"]', { timeout: 20000 }); await page.evaluate(() => document.querySelector('.pdf-view [data-page="3"]').scrollIntoView()); }
  await page.waitForTimeout(2500);
  // Lazy images load when near the viewport: bring each one into view first.
  for (let k = 0; k < await page.locator('.dialog--reader[open] .reader-pane img').count(); k++) { await page.locator('.dialog--reader[open] .reader-pane img').nth(k).scrollIntoViewIfNeeded(); await page.waitForTimeout(150); }
  const images = await page.evaluate(() => {
    const pane = document.querySelector('.dialog--reader[open] .reader-pane');
    const list = [...pane.querySelectorAll('img, image')];
    return { total: list.length, shown: list.filter((img) => (img.naturalWidth ?? 1) > 0 && img.getBoundingClientRect().width > 0).length };
  });
  // Word: every page box is one page tall (no section boxes holding several pages).
  if (/\.docx$/i.test(name)) { const tall = await page.evaluate(() => [...document.querySelectorAll('.dialog--reader[open] section.docx')].filter((s) => s.scrollHeight > s.clientWidth * 1.42 * 1.6).length); images.oversizedPages = tall; images.emptyPages = await page.evaluate(() => [...document.querySelectorAll('.dialog--reader[open] section.docx')].map((s, i) => { const a = [...s.querySelectorAll(':scope > article')]; const visible = a.some((x) => x.textContent.trim() || x.querySelector('img, svg, table, canvas')); return visible ? null : i + 1; }).filter(Boolean).join(',')); images.pages = await page.locator('.dialog--reader[open] section.docx').count(); if (tall) { console.log(name, await page.evaluate(() => [...document.querySelectorAll('.dialog--reader[open] section.docx')].map((s) => Math.round(s.getBoundingClientRect().height) + ':' + [...s.children].map((k) => k.tagName[0] + Math.round(k.getBoundingClientRect().height)).join('/')).join('  '))); await page.evaluate(() => { const s = document.querySelectorAll('.dialog--reader[open] section.docx')[0]; const v = document.querySelector('.dialog--reader[open] .source-body'); v.scrollTop += s.getBoundingClientRect().bottom - v.getBoundingClientRect().top - 500; }); await page.waitForTimeout(400); await page.screenshot({ path: 'ai-tests/results/ux/45-docx-boundary.png' }); } }
  report.push({ name, ...images });
  await page.screenshot({ path: resolve(`ai-tests/results/ux/40-images-${i}.png`) });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.dialog--reader')?.open);
}
console.table(report);
console.log('errors', errors);
await browser.close();
