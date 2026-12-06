import { chromium } from '@playwright/test';
// Does vector generation get faster with two model sessions working at once? Encodes 192
// passages of ~250 tokens with one engine worker, then the same 192 split over two engine
// workers running at the same time.   node ai-tests/embed-parallel.mjs [FP16|INT8]
const precision = process.argv[2] ?? 'FP16';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
const result = await page.evaluate(async (precision) => {
  const { createEngine } = await import('/src/services/engine.js');
  const base = '线性回归通过最小化残差平方和来估计回归系数，岭回归在损失函数中加入正则项以缓解多重共线性。The ridge estimator shrinks the coefficients. ';
  const texts = Array.from({ length: 192 }, (_, i) => `[报告 → 第${i}节] ${base.repeat(3)}`);
  const a = createEngine();
  const b = createEngine();
  await Promise.all([a.request('encodeMany', { precision, texts: texts.slice(0, 8) }), b.request('encodeMany', { precision, texts: texts.slice(0, 8) })]);
  let t = performance.now();
  await a.request('encodeMany', { precision, texts });
  const one = performance.now() - t;
  t = performance.now();
  await Promise.all([a.request('encodeMany', { precision, texts: texts.slice(0, 96) }), b.request('encodeMany', { precision, texts: texts.slice(96) })]);
  const two = performance.now() - t;
  return { precision, oneSession: Math.round(one), twoSessions: Math.round(two), speedup: +(one / two).toFixed(2) };
}, precision);
console.log(JSON.stringify(result));
await browser.close();
