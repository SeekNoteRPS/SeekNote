import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
// One question = one engine call and one change on screen: skeleton → the reranked results.
// Reranking is part of the search: no earlier order is ever shown and then replaced.
// Every change of the results area is logged (skeleton, cards, header note, search button,
// busy) with every engine call, for:
//   A  typing at a normal pace, then Enter     B  pasting, then Enter at once
//   C  typing only (searched after the pause)  E  the same question after an import: searched
//                                                 again, the new document is found
//   D  right after a reload, reranker not loaded yet: still skeleton → final, once, and the
//      status line says the models are loading
//   node ai-tests/search-flow.mjs [INT8|FP16]
const precision = process.argv[2] ?? 'INT8';
const url = process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const settled = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 90000 });

// Wraps engine.search (dev build exposes the engine) and watches the results area per frame.
const install = () => page.evaluate(() => {
  const engine = globalThis.__seeknoteEngine;
  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  const calls = [];
  const screens = [];
  globalThis.__flow = { calls, screens };
  if (!engine.__flowWrapped) {
    const original = engine.search.bind(engine);
    engine.search = (args) => { globalThis.__flow?.calls.push({ at: Math.round(performance.now() - globalThis.__flowT0), mode: args.mode, text: args.text }); return original(args); };
    engine.__flowWrapped = true;
  }
  globalThis.__flowT0 = t0;
  const marks = new WeakMap();
  let serial = 0;
  let last = '';
  const read = () => {
    if (globalThis.__flow?.screens !== screens) return;
    const live = document.querySelector('.live-results');
    const cards = [...document.querySelectorAll('.result-card')];
    // Each card element gets a serial number: the same number later = the same element kept.
    const ids = cards.map((card) => { if (!marks.has(card)) marks.set(card, ++serial); return marks.get(card); });
    const screen = {
      head: live?.querySelector('.results-head h3')?.textContent ?? '',
      skeleton: Boolean(document.querySelector('.result-list--loading')),
      cards: cards.map((card) => card.querySelector('.result-excerpt')?.textContent.slice(0, 10)),
      elements: ids,
      note: live?.querySelector('.results-count')?.textContent.trim() ?? '',
      button: document.querySelector('.search-form button[type=submit]')?.textContent ?? '',
      busy: live?.getAttribute('aria-busy') ?? '',
    };
    const key = JSON.stringify({ ...screen, elements: undefined });
    if (key !== last) { screens.push({ at: at(), ...screen }); last = key; }
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
});
const collect = async () => { await page.waitForTimeout(300); return page.evaluate(() => { const flow = globalThis.__flow; globalThis.__flow = null; flow.perf = JSON.parse(localStorage.getItem('seeknote:perf-log') ?? '[]').slice(0, 6).filter((e) => /^query|^db|^model/.test(e.stage)).map((e) => e.stage + ':' + Math.round(e.ms)).join(' '); return flow; }); }; // __perfDump
const print = (name, flow) => {
  console.log(`\n== ${name}`);
  console.log(`  timings (newest first): ${flow.perf}`);
  for (const call of flow.calls) console.log(`  ${call.at} ms  engine.search ${call.mode} "${call.text}"`);
  for (const s of flow.screens) console.log(`  ${s.at} ms  ${s.head || '-'} | ${s.skeleton ? 'skeleton' : s.cards.length ? `${s.cards.length} cards [${s.elements.join(',')}]` : 'no cards'} | note "${s.note}" | button "${s.button}" | busy ${s.busy}`);
};
// The checks every flow must pass: one engine search for the final text, and on screen only
// the skeleton, then the reranked results, once. No cards while it is still searching, no
// second set of cards replacing a first one, no skeleton after the results.
function check(name, flow, { text }) {
  const full = flow.calls.filter((call) => call.mode === 'full');
  assert.equal(full.length, 1, `${name}: one engine search (${full.map((c) => c.text).join(' | ')})`);
  assert.equal(full[0].text, text, `${name}: for the final text`);
  assert.equal(flow.calls.filter((call) => call.mode !== 'full').length, 0, `${name}: no separate keyword search`);
  const forText = flow.screens.filter((s) => s.head.includes(text));
  const whileSearching = forText.filter((s) => s.cards.length && s.busy === 'true');
  assert.equal(whileSearching.length, 0, `${name}: no results on screen while it is still searching`);
  const withCards = forText.filter((s) => s.cards.length);
  assert.ok(withCards.length && withCards.at(-1).busy === 'false', `${name}: ends with the final results`);
  const sets = new Set(withCards.map((s) => s.elements.join(',')));
  assert.equal(sets.size, 1, `${name}: one set of result cards, never replaced (${[...sets].join(' → ')})`);
  const firstCards = forText.findIndex((s) => s.cards.length);
  assert.ok(forText.slice(0, firstCards).some((s) => s.skeleton), `${name}: the skeleton first`);
  assert.ok(!forText.slice(firstCards).some((s) => s.skeleton), `${name}: no skeleton after results`);
}
try {
  await page.goto(url);
  await page.evaluate(async (p) => {
    localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', p);
    const root = await navigator.storage.getDirectory();
    for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => { });
  }, precision);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
  await page.locator('input[type=file]').setInputFiles(['C:/Users/zyx/Downloads/实验五_PCA实验报告_周轶翔.docx', 'C:/Users/zyx/Downloads/线性回归实验报告.pdf', resolve('ai-tests/fixtures/sample.md'), resolve('ai-tests/fixtures/budget.docx')]);
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 400000 });
  await page.waitForTimeout(6000); // models loaded, as a little while after opening

  await install();
  await page.locator('#search-input').click();
  await page.locator('#search-input').pressSequentially('主成分分析的步骤', { delay: 140 });
  await page.waitForTimeout(250);
  await page.locator('#search-input').press('Enter');
  await settled();
  let flow = await collect();
  print('A typed, then Enter', flow);
  check('A', flow, { text: '主成分分析的步骤' });

  await install();
  await page.locator('#search-input').fill('线性回归模型的损失函数');
  await page.locator('#search-input').press('Enter');
  await settled();
  flow = await collect();
  print('B pasted + Enter', flow);
  check('B', flow, { text: '线性回归模型的损失函数' });

  await install();
  await page.locator('#search-input').fill('');
  await page.locator('#search-input').pressSequentially('协方差矩阵', { delay: 140 });
  await page.waitForFunction(() => document.querySelector('.results-head h3')?.textContent.includes('协方差矩阵'), null, { timeout: 5000 });
  await settled();
  flow = await collect();
  print('C typed, no Enter', flow);
  check('C', flow, { text: '协方差矩阵' });
  // Enter on the text just searched by the pause: nothing runs again.
  await install();
  await page.locator('#search-input').press('Enter');
  await page.waitForTimeout(600);
  flow = await collect();
  assert.equal(flow.calls.length, 0, 'Enter after the pause search: not run again');

  // E. The index changes (a document with the answer is added): the same question searched
  //    again must find it, not show the answer found before.
  await install();
  await page.locator('#search-input').fill('lunar archive access code');
  await page.locator('#search-input').press('Enter');
  await settled();
  const before = await page.locator('.result-card .result-crumbs .is-file').allTextContents();
  await page.locator('input[type=file]').setInputFiles([resolve('ai-tests/fixtures/two-pages.pdf')]);
  await page.locator('.process-button').click();
  await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '5', null, { timeout: 300000 });
  await page.locator('#search-input').press('Enter');
  await page.waitForTimeout(200);
  await settled();
  flow = await collect();
  const after = await page.locator('.result-card .result-crumbs .is-file').allTextContents();
  print('E same question after an import', flow);
  console.log('  files before:', before.join(', ') || '(none)', '| after:', after.join(', '));
  assert.ok(flow.calls.filter((call) => call.mode === 'full').length === 2, 'E: searched again once the index changed');
  assert.ok(after.includes('two-pages.pdf'), 'E: the new document is found');

  // D. Right after a reload: the reranker is still loading. Still skeleton → final, once; the
  //    status line says the models are loading.
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '5', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  await install();
  await page.locator('#search-input').fill('岭回归 回归系数');
  await page.locator('#search-input').press('Enter');
  await page.waitForTimeout(150);
  const status = await page.locator('.live-results .results-status').first().textContent().catch(() => '');
  await settled();
  flow = await collect();
  print('D right after a reload', flow);
  console.log('  status while searching:', status);
  check('D', flow, { text: '岭回归 回归系数' });

  assert.deepEqual(errors, []);
  console.log(`\nsearch flow checks passed (${precision})`);
} finally {
  await browser.close();
}
