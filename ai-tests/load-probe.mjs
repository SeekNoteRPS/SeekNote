import { chromium } from '@playwright/test';
const precision = process.argv[2] ?? 'FP16';
const browser = await chromium.launch({ channel: 'msedge', headless: process.argv[3] !== 'headed' });
const page = await browser.newPage();
page.on('console', (m) => console.log('[page]', m.text()));
await page.goto('http://127.0.0.1:5173');
const out = await page.evaluate(async (precision) => {
  const file = precision === 'FP16' ? 'model_fp16.onnx' : 'model_int8.onnx';
  const t = performance.now();
  const buf = await (await fetch(`/models/gte-multilingual-base/onnx/${file}`)).arrayBuffer();
  const fetchMs = performance.now() - t;
  const adapter = await navigator.gpu?.requestAdapter();
  const info = adapter ? (adapter.info ?? {}) : null;
  const { withEmbedder } = await import('/src/core/embedding.js');
  const t2 = performance.now();
  const dev = await withEmbedder(precision, async (get) => (await get()).device);
  const loadMs = performance.now() - t2;
  const t3 = performance.now();
  await withEmbedder(precision, async (get) => (await get()).encodeBatch(['hello world 你好']));
  return { fetchMs, bytes: buf.byteLength, loadMs, encodeMs: performance.now() - t3, dev, gpu: info && { vendor: info.vendor, arch: info.architecture, desc: info.description }, features: adapter ? [...adapter.features].join(',') : null, iso: crossOriginIsolated };
}, precision);
console.log(JSON.stringify(out, null, 1));
await browser.close();

