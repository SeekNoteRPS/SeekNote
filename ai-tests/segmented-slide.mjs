import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
// Every sliding indicator (segmented thumb) slides when the choice changes: the results /
// library switch, the language toggle, the engine dialog tabs and the motion setting in the
// appearance dialog (the last two live in dialogs that are laid out only when opened). After
// opening, no thumb slides in on its own.
const url = process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// Clicks, then reports whether the thumb inside `scope` ran a transform transition and moved.
const slides = (scope, click) => page.evaluate(async ({ scope, click }) => {
  const root = document.querySelector(scope);
  const thumb = root.querySelector('.segmented-thumb');
  const before = thumb.getBoundingClientRect().left;
  const target = typeof click === 'number' ? root.querySelectorAll('[role="tab"], label')[click] : root.querySelector(click);
  target.click();
  let ran = false;
  const t0 = performance.now();
  const lefts = [];
  while (performance.now() - t0 < 300) {
    await new Promise(requestAnimationFrame);
    if (thumb.getAnimations().some((a) => a.transitionProperty === 'transform')) ran = true;
    lefts.push(Math.round(thumb.getBoundingClientRect().left));
  }
  const after = thumb.getBoundingClientRect().left;
  return { ran, moved: Math.round(after - before), frames: new Set(lefts).size, ready: thumb.classList.contains('is-ready') };
}, { scope, click });
// Right after a dialog opens: the thumb must not run a transition of its own (the dialog's
// own scale moves everything on screen, so screen positions are not compared).
const idleThumbs = (scope) => page.evaluate(async (scope) => {
  const thumb = document.querySelector(`${scope} .segmented-thumb`);
  const offset = () => thumb.getBoundingClientRect().left - thumb.parentElement.getBoundingClientRect().left;
  const scale = () => thumb.parentElement.getBoundingClientRect().width / thumb.parentElement.offsetWidth;
  let moved = false;
  const start = offset() / scale();
  const t0 = performance.now();
  while (performance.now() - t0 < 500) {
    await new Promise(requestAnimationFrame);
    if (thumb.getAnimations().length || Math.abs(offset() / scale() - start) > 1) moved = true;
  }
  return { moved };
}, scope);
try {
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem('seeknote:locale', 'zh-CN'));
  await page.reload();
  await page.waitForTimeout(2500);
  const results = [];
  const check = async (name, scope, click) => {
    const r = await slides(scope, click);
    results.push([name, r]);
    console.log(name, r);
    assert.ok(r.ready && r.ran && Math.abs(r.moved) > 10 && r.frames > 3, `${name}: the thumb slides`);
  };
  await check('results/library switch → library', '.browse-switch', 1);
  await check('results/library switch → results', '.browse-switch', 0);
  await check('language → EN', '.locale-toggle', 'label:last-of-type');
  await check('language → 中', '.locale-toggle', 'label:first-of-type');

  await page.locator('.runtime-head').click();
  await page.locator('dialog[open]').waitFor();
  assert.ok(!(await idleThumbs('dialog[open] .engine-tabs')).moved, 'engine tabs: no slide-in on open');
  await check('engine dialog tabs → models', 'dialog[open] .engine-tabs', 1);
  await check('engine dialog tabs → overview', 'dialog[open] .engine-tabs', 0);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(300);

  await page.locator('.topbar button:has(use[href="#i-palette"])').click();
  await page.locator('dialog[open]').waitFor();
  const motionScope = 'dialog[open] .setting:last-of-type';
  assert.ok(!(await idleThumbs(motionScope)).moved, 'motion setting: no slide-in on open');
  await check('appearance motion → full', motionScope, 1);
  await check('appearance motion → system', motionScope, 0);
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  console.log('segmented slide checks passed');
} finally {
  await browser.close();
}
