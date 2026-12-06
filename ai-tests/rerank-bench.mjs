import { chromium } from '@playwright/test';
// Reranker latency for one search (15 candidates of ~250 tokens) under different settings.
//   node ai-tests/rerank-bench.mjs [FP16|INT8]
const precision = process.argv[2] ?? 'FP16';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
const out = await page.evaluate(async (precision) => {
  const { withReranker } = await import('/src/core/embedding.js');
  const base = '线性回归通过最小化残差平方和来估计回归系数，岭回归在损失函数中加入 L2 正则项以缓解多重共线性。The ridge estimator shrinks coefficients toward zero. ';
  const passages = Array.from({ length: 15 }, (_, i) => `[报告 → 第${i}节] ` + base.repeat(1 + (i % 4)).slice(0, 180 + i * 37));
  const query = '线性回归的损失函数是什么';
  const rows = [];
  for (const options of [{ maxLength: 320, count: 10 }, { maxLength: 320, count: 10, padding: 'max_length' }, { maxLength: 256, count: 10, padding: 'max_length' }, { maxLength: 320, count: 8, padding: 'max_length' }]) {
    const list = passages.slice(0, options.count ?? 15);
    const times = [];
    for (let run = 0; run < 6; run++) {
      const t = performance.now();
      await withReranker(precision, (r) => r.score(query + run, list, options));
      times.push(Math.round(performance.now() - t));
    }
    rows.push({ ...options, times: times.join(', ') });
  }
  return rows;
}, precision);
console.table(out);
await browser.close();
