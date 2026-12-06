import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
// 1. Expand / collapse of a result excerpt moves only the box: the text keeps its position
//    inside the card in every frame, the box height eases, and the first match is visible
//    while collapsed.
// 2. The library toolbar keeps search + sort on one row and select-all + categories (or the
//    selection bar) on a second row, without overflow, in Chinese and English, desktop and phone.
const url = process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173';
const out = resolve('ai-tests/results/ux');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const idle = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 60000 });
try {
  await page.goto(url);
  await page.evaluate(async () => {
    localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8');
    const root = await navigator.storage.getDirectory();
    for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => { });
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  await page.locator('input[type=file]').setInputFiles(['C:/Users/zyx/Downloads/实验五_PCA实验报告_周轶翔.docx', 'C:/Users/zyx/Downloads/线性回归实验报告.pdf', ...['budget.docx', 'sample.md', 'metrics.xlsx', 'slides.pptx', 'orbit_tools.py', 'long.txt'].map((n) => resolve('ai-tests/fixtures/' + n))]);
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 400000 });
  await page.waitForTimeout(1500);

  // ---- 1. Excerpt ----
  let checked = 0;
  for (const q of ['主成分分析的步骤', '线性回归模型的损失函数', '协方差矩阵 特征值', '梯度下降']) {
    await page.locator('#search-input').fill(q);
    await page.locator('#search-input').press('Enter');
    await idle();
    await page.waitForTimeout(500);
    const cards = page.locator('.result-card');
    const n = await cards.count();
    for (let i = 0; i < n && checked < 3; i++) {
      const card = cards.nth(i);
      const toggle = card.locator('.result-actions button[aria-expanded]');
      if (!(await toggle.count())) continue;
      const info = await card.evaluate((el) => {
        const box = el.querySelector('.result-excerpt');
        const text = el.querySelector('.result-excerpt-text');
        const mark = text.querySelector('mark');
        const line = parseFloat(getComputedStyle(text).lineHeight);
        return { height: box.getBoundingClientRect().height, line, markTop: mark ? mark.offsetTop : null, transform: getComputedStyle(text).transform, starts: text.textContent.slice(0, 12) };
      });
      assert.ok(info.transform === 'none', 'excerpt text is never transformed');
      assert.ok(Math.abs(info.height - info.line * 5) < 1.5, `collapsed to five lines (${info.height} vs ${info.line * 5})`);
      if (info.markTop !== null) assert.ok(info.markTop < info.line * 4, `first match visible while collapsed (top ${info.markTop})`);
      for (const direction of ['expand', 'collapse']) {
        // Sample the text's offset inside the card on every animation frame during the motion.
        const samples = await card.evaluate(async (el) => {
          const box = el.querySelector('.result-excerpt');
          const text = el.querySelector('.result-excerpt-text');
          const button = el.querySelector('.result-actions button[aria-expanded]');
          const offsets = [];
          const heights = [];
          const start = performance.now();
          button.click();
          while (performance.now() - start < 420) {
            await new Promise(requestAnimationFrame);
            offsets.push(text.getBoundingClientRect().top - el.getBoundingClientRect().top);
            heights.push(Math.round(box.getBoundingClientRect().height));
          }
          return { offsets, heights, transitions: box.getAnimations().length };
        });
        const drift = Math.max(...samples.offsets) - Math.min(...samples.offsets);
        const distinct = new Set(samples.heights).size;
        console.log(q, `card ${i + 1}`, direction, { start: info.starts, drift: Math.round(drift * 100) / 100, frames: samples.heights.length, distinctHeights: distinct, from: samples.heights[0], to: samples.heights.at(-1) });
        assert.ok(drift < 0.5, `text does not move inside the card while ${direction}ing (drift ${drift})`);
        assert.ok(distinct > 4, `height eases over several frames while ${direction}ing`);
      }
      checked += 1;
    }
    if (checked >= 3) break;
  }
  assert.ok(checked > 0, 'found at least one long excerpt');
  await page.screenshot({ path: `${out}/60-excerpt.png` });
  // The category strip above the cards keeps its full height while the cards overflow the
  // pane (it once collapsed to a 4px white sliver).
  const strip = await page.evaluate(() => {
    const filter = document.querySelector('.live-results .category-filter');
    const pane = document.querySelector('.live-results .pane-body');
    return filter && { height: Math.round(filter.getBoundingClientRect().height), overflows: pane.scrollHeight > pane.clientHeight };
  });
  console.log('results category strip', strip);
  if (strip) assert.ok(strip.height >= 26, `category strip is not squeezed (${strip.height}px)`);

  // The motion stays in view. Per frame: the box's height, the list's scrollTop, where the card
  // and its button are in the list, and how much of the excerpt is visible.
  //   last card at the end, opening (3 rounds: scroll anchoring once jumped from the 2nd on):
  //     the list scrolls along with the height, never ahead of it, the head stays in view, and
  //     the opened text comes into view; a long passage takes more than a few frames.
  //   a long card closed after reading down to its button: the head comes back into view and
  //     the button stays near the pointer, instead of the card vanishing above the list.
  await page.locator('#search-input').fill('主成分分析的步骤');
  await page.locator('#search-input').press('Enter');
  await idle();
  await page.waitForTimeout(500);
  const motion = (setup) => page.evaluate(async (setup) => {
    const pane = document.querySelector('.live-results .pane-body');
    const cards = [...document.querySelectorAll('.result-card')].filter((el) => el.querySelector('.result-actions button[aria-expanded]'));
    const card = setup === 'last' ? cards.at(-1) : cards[0];
    const box = card.querySelector('.result-excerpt');
    const button = card.querySelector('.result-actions button[aria-expanded]');
    const frames = async (ms) => {
      const rows = [];
      const t0 = performance.now();
      while (performance.now() - t0 < ms) {
        await new Promise(requestAnimationFrame);
        const view = pane.getBoundingClientRect(); const head = card.getBoundingClientRect(); const ex = box.getBoundingClientRect();
        rows.push({ t: performance.now() - t0, h: ex.height, scroll: pane.scrollTop, head: head.top - view.top, button: button.getBoundingClientRect().top - view.top, visible: Math.max(0, Math.min(ex.bottom, view.bottom) - Math.max(ex.top, view.top)) });
      }
      return rows;
    };
    if (setup === 'last') pane.scrollTop = pane.scrollHeight;
    else {
      if (button.getAttribute('aria-expanded') !== 'true') { button.click(); await frames(800); }
      pane.scrollTop += button.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 2;
    }
    const before = (await frames(120)).at(-1);
    button.click();
    const rows = await frames(800);
    const after = rows.at(-1);
    let ahead = 0;
    for (let i = 1; i < rows.length; i++) ahead = Math.max(ahead, Math.abs(rows[i].scroll - rows[i - 1].scroll) - Math.abs(rows[i].h - rows[i - 1].h));
    const half = rows.find((row) => Math.abs(row.h - before.h) >= Math.abs(after.h - before.h) / 2)?.t ?? 0;
    if (setup === 'last') { button.click(); await frames(800); } // close again for the next round
    const r = (n) => Math.round(n);
    return { from: r(before.h), to: r(after.h), half: r(half), scrolled: r(after.scroll - before.scroll), ahead: r(ahead), head: [r(before.head), r(after.head)], button: [r(before.button), r(after.button)], visible: [r(before.visible), r(after.visible)], pane: r(pane.clientHeight) };
  }, setup);
  for (let round = 1; round <= 3; round++) {
    const m = await motion('last');
    console.log('open the last card at the end of the list', round, m);
    assert.ok(m.to > m.from + 100, 'the last card opens');
    assert.ok(m.scrolled > 20 && m.ahead <= 2, `the list scrolls along with the opening, never ahead of it (scrolled ${m.scrolled}, ahead ${m.ahead})`);
    assert.ok(m.head[1] >= 0, `the card's head stays in view (${m.head[1]})`);
    assert.ok(m.visible[1] > m.visible[0] + 100, `the opened text comes into view (${m.visible.join(' → ')})`);
    assert.ok(m.half >= 80, `a long passage eases open (half height at ${m.half} ms)`);
  }
  const close = await motion('first');
  console.log('close a long card after reading down to its button', close);
  assert.ok(close.head[0] < 0 && close.head[1] >= 0, `the head comes back into view (${close.head.join(' → ')})`);
  assert.ok(Math.abs(close.button[1] - close.button[0]) <= close.pane / 3, `the button stays near the pointer (${close.button.join(' → ')})`);
  assert.ok(close.ahead <= 2, `the list scrolls with the closing, never ahead (${close.ahead})`);

  // ---- 2. Library toolbar ----
  async function toolbar(target, name) {
    await target.locator('.browse-switch [role="tab"]').nth(1).click();
    await target.locator('.library-toolbar').waitFor();
    await target.waitForTimeout(400);
    const measure = () => target.evaluate(() => {
      const bar = document.querySelector('.library-toolbar');
      const rows = [...bar.querySelectorAll('.library-row')];
      const rect = (el) => el?.getBoundingClientRect();
      const search = rect(bar.querySelector('.library-search'));
      const sort = rect(bar.querySelector('.library-sort'));
      return {
        height: Math.round(rect(bar).height),
        rows: rows.map((row) => ({ top: Math.round(rect(row).top), overflow: row.scrollWidth > row.clientWidth + 1 })),
        searchWidth: Math.round(search.width),
        sameRow: Math.abs(search.top + search.height / 2 - (sort.top + sort.height / 2)) < 2,
        sortInside: sort.right <= rect(bar).right + 0.5,
        strip: (() => { const s = bar.querySelector('.category-filter'); return s ? { scroll: s.scrollWidth, width: s.clientWidth } : null; })(),
        pageOverflow: document.querySelector('.content-viewport').scrollWidth > innerWidth + 1,
      };
    });
    const before = await measure();
    await target.screenshot({ path: `${out}/61-toolbar-${name}.png` });
    await target.locator('.doc-check').nth(0).click();
    await target.waitForTimeout(250);
    const selecting = await measure();
    const bar = await target.locator('.library-selection').textContent();
    await target.screenshot({ path: `${out}/62-toolbar-${name}-selected.png` });
    await target.locator('.library-check input').click();
    const all = await target.evaluate(() => ({ checked: document.querySelector('.library-check input').checked, rows: document.querySelectorAll('.doc-row.is-selected').length, total: document.querySelectorAll('.doc-row').length }));
    await target.locator('.library-cancel').click();
    await target.waitForTimeout(250);
    const after = await target.evaluate(() => ({ selected: document.querySelectorAll('.doc-row.is-selected').length, formats: Boolean(document.querySelector('.library-formats')) }));
    console.log('toolbar', name, { before, selectingHeight: selecting.height, bar, all, after });
    assert.ok(before.rows.length === 2 && before.rows[1].top > before.rows[0].top, `${name}: two rows`);
    assert.ok(before.sameRow && before.sortInside && before.searchWidth >= 160, `${name}: search and sort share row 1`);
    assert.ok(!before.rows.some((row) => row.overflow) && !before.pageOverflow, `${name}: nothing overflows`);
    assert.equal(selecting.height, before.height, `${name}: the selection bar keeps the toolbar height`);
    assert.ok(!selecting.rows.some((row) => row.overflow), `${name}: selection bar fits`);
    assert.ok(all.checked && all.rows === all.total, `${name}: select all`);
    assert.ok(after.selected === 0 && after.formats, `${name}: cancel restores the categories`);
  }
  await toolbar(page, 'zh-desktop');
  await page.evaluate(() => localStorage.setItem('seeknote:locale', 'en'));
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '8', null, { timeout: 30000 });
  await toolbar(page, 'en-desktop');
  // Phone width on the same page (a new browser context would have an empty library, and a second
  // tab cannot share the OPFS database).
  await page.setViewportSize({ width: 390, height: 844 });
  for (const locale of ['en', 'zh-CN']) {
    await page.evaluate((value) => localStorage.setItem('seeknote:locale', value), locale);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '8', null, { timeout: 30000 });
    await toolbar(page, `${locale}-phone`);
  }
  assert.deepEqual(errors, []);
  console.log('excerpt and toolbar checks passed');
} finally {
  await browser.close();
}
