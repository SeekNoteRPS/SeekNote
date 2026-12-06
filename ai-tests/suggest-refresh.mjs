import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
// Suggestion refresh: the label and the refresh button stay where they are in every frame; the
// button shows it is loading (turns once, aria-busy); the old chips fade out and a new set
// fades in; the row's height and the page below don't move. Desktop and phone.
const url = process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173';
const out = resolve('ai-tests/results/ux');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.goto(url);
  await page.evaluate(async () => {
    localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8');
    const root = await navigator.storage.getDirectory();
    for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => {});
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  await page.locator('input[type=file]').setInputFiles(['C:/Users/zyx/Downloads/实验五_PCA实验报告_周轶翔.docx', 'C:/Users/zyx/Downloads/线性回归实验报告.pdf', resolve('ai-tests/fixtures/sample.md')]);
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 400000 });
  await page.locator('.suggest-refresh').waitFor({ timeout: 10000 });

  async function check(name) {
    await page.locator('.content-viewport').evaluate((el) => { el.scrollTop = 0; });
    await page.waitForTimeout(400);
    const result = await page.evaluate(async () => {
      const row = document.querySelector('.search-suggest');
      const label = row.querySelector('.search-suggest-label');
      const button = row.querySelector('.suggest-refresh');
      const below = document.querySelector('.intake, .browse');
      const pos = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10]; };
      const texts = () => [...row.querySelectorAll('.suggest-chip')].map((chip) => chip.textContent);
      const before = { label: pos(label), button: pos(button), row: Math.round(row.getBoundingClientRect().height), below: pos(below), chips: texts() };
      const frames = [];
      const t0 = performance.now();
      button.click();
      while (performance.now() - t0 < 700) {
        await new Promise(requestAnimationFrame);
        frames.push({
          t: Math.round(performance.now() - t0),
          label: pos(label), button: pos(button), row: Math.round(row.getBoundingClientRect().height), below: pos(below),
          busy: button.getAttribute('aria-busy'),
          turning: button.querySelector('.icon').getAnimations().length > 0,
          opacity: Math.min(...[...row.querySelectorAll('.suggest-chip')].map((chip) => Number(getComputedStyle(chip).opacity))),
          chips: texts().join('|'),
        });
      }
      return { before, frames, after: texts(), sameButton: button.isConnected };
    });
    const { before, frames } = result;
    const moved = (key) => frames.filter((f) => f[key][0] !== before[key][0] || f[key][1] !== before[key][1]).length;
    const summary = {
      name,
      chips: `${before.chips.join(' / ')}  →  ${result.after.join(' / ')}`,
      labelMoved: moved('label'), buttonMoved: moved('button'), belowMoved: moved('below'),
      rowHeights: [...new Set(frames.map((f) => f.row))],
      busyFrames: frames.filter((f) => f.busy === 'true').length,
      turningFrames: frames.filter((f) => f.turning).length,
      fadedOut: frames.some((f) => f.opacity < 0.2),
      swapAt: frames.find((f) => f.chips !== before.chips.join('|'))?.t,
      idleAt: frames.find((f, i) => i > 0 && f.busy === 'false' && frames[i - 1].busy === 'true')?.t,
    };
    console.log(summary);
    assert.ok(result.sameButton, `${name}: the refresh button is the same element (not re-created)`);
    assert.equal(summary.labelMoved, 0, `${name}: the label stays in place`);
    assert.equal(summary.buttonMoved, 0, `${name}: the refresh button stays in place`);
    assert.equal(summary.belowMoved, 0, `${name}: the page below does not move`);
    assert.equal(summary.rowHeights.length, 1, `${name}: the row keeps its height`);
    assert.ok(summary.busyFrames > 5 && summary.turningFrames > 5, `${name}: the button shows loading`);
    assert.ok(summary.fadedOut, `${name}: the old chips fade out before the new set`);
    assert.notDeepEqual(result.after, before.chips, `${name}: a new set is shown`);
    await page.screenshot({ path: `${out}/63-suggest-${name}.png`, clip: await page.locator('.hero').boundingBox() });
  }
  await check('desktop');
  await check('desktop-again');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await check('phone');
  assert.deepEqual(errors, []);
  console.log('suggestion refresh checks passed');
} finally {
  await browser.close();
}
