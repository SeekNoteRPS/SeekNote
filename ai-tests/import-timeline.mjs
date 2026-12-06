import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
// Import timeline on a fresh index: when does each file start / finish parsing and embedding?
// Shows whether parsing really overlaps and where the time goes.
//   node ai-tests/import-timeline.mjs [auto|INT8|FP16] [file …]
const [choice = 'auto', ...extra] = process.argv.slice(2);
const defaults = ['budget.docx', 'two-pages.pdf', 'mixed.pdf', 'slides.pptx', 'metrics.xlsx', 'long.txt', 'orbit_tools.py'].map((n) => resolve('ai-tests/fixtures/' + n));
const files = (extra.length ? extra : defaults).filter((path) => existsSync(path));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
await page.evaluate(async (c) => {
  localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', c);
  const root = await navigator.storage.getDirectory();
  for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => { });
}, choice);
await page.reload();
await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
await page.locator('input[type=file]').setInputFiles(files);
const t0 = Date.now();
await page.locator('.process-button').click();
const last = new Map();
const events = [];
for (; ;) {
  const rows = await page.locator('.queued-file').evaluateAll((list) => list.map((r) => [r.querySelector('strong').textContent, r.className.split(' ').find((c) => c.startsWith('is-')), r.querySelector('.queued-file-meta span:last-child')?.textContent]));
  for (const [name, status, line] of rows) {
    const key = `${status} ${line}`;
    if (last.get(name) !== key) { last.set(name, key); events.push([Date.now() - t0, name, status, line]); }
  }
  if (rows.length && rows.every(([, s]) => /is-(done|duplicate|error|cancelled)/.test(s))) break;
  if (Date.now() - t0 > 600000) break;
  await page.waitForTimeout(100);
}
for (const [ms, name, status, line] of events) console.log(String(ms).padStart(7), 'ms', name.padEnd(28), status.padEnd(14), line);
console.log('total', Date.now() - t0, 'ms');
// Optional query check (QUERIES="a|b|c"): fused order vs. reranked cards, with timings.
for (const text of (process.env.QUERIES ?? '').split('|').filter(Boolean)) {
  const out = await page.evaluate(async (text) => {
    const engine = globalThis.__seeknoteEngine;
    const spaceId = JSON.parse(localStorage.getItem('seeknote:spaces') ?? '{}').active ?? 'default';
    const precision = engine.getStatus().precision;
    const t = performance.now();
    const fused = await engine.request('search', { spaceId, text, mode: 'full', precision });
    const fusedMs = performance.now() - t;
    const t2 = performance.now();
    const full = await engine.search({ spaceId, text, mode: 'full', precision }).promise;
    return { spaceId, fusedMs: Math.round(fusedMs), fullMs: Math.round(performance.now() - t2), fused: (fused.rows ?? []).slice(0, 5).map((r) => `${r.fileName} · ${r.clean.slice(0, 40).replace(/\s+/g, ' ')}`), cards: full.cards.map((c) => `${c.relevance?.toFixed(2)} ${c.fileName} · ${c.hits[0].clean.slice(0, 40).replace(/\s+/g, ' ')}`), below: full.belowThreshold };
  }, text);
  console.log(`\nQ: ${text}  fused ${out.fusedMs} ms, full ${out.fullMs} ms, below threshold ${out.below}`);
  out.fused.forEach((line, i) => console.log(`  fused ${i + 1}. ${line}`));
  out.cards.forEach((line, i) => console.log(`  card  ${i + 1}. ${line}`));
}
const log = await page.evaluate(() => JSON.parse(localStorage.getItem('seeknote:perf-log') ?? '[]'));
const by = {};
for (const e of log) (by[e.stage] ??= []).push(`${Math.round(e.ms)}${e.items ? `/${e.items}` : ''}`);
for (const [stage, list] of Object.entries(by)) console.log(stage.padEnd(16), list.reverse().join(', '));
await browser.close();
