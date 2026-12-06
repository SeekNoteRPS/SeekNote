import { chromium } from '@playwright/test';
// CPU profile of the page's main thread during searches (after a small import). Prints the functions with the most self time.
//   node ai-tests/render-profile.mjs
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const page = await context.newPage();
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
await page.locator('input[type=file]').setInputFiles(['budget.docx', 'two-pages.pdf', 'sample.md', 'slides.pptx', 'metrics.xlsx', 'long.txt'].map((n) => 'ai-tests/fixtures/' + n));
await page.locator('.process-button').click();
await page.waitForFunction(() => { const rows = [...document.querySelectorAll('.queued-file')]; return rows.length && rows.every((r) => /is-(done|duplicate|error)/.test(r.className)); }, null, { timeout: 300000 });
await page.waitForTimeout(6000);
const cdp = await context.newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
for (const q of ['Orion spectrometer budget', 'lunar archive', '季度预算', 'telescope']) {
  await page.locator('#search-input').fill(q);
  await page.locator('#search-input').press('Enter');
  await page.waitForTimeout(1200);
}
const { profile } = await cdp.send('Profiler.stop');
const self = new Map();
const dt = profile.timeDeltas;
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
profile.samples.forEach((id, i) => {
  const n = byId.get(id);
  const f = n.callFrame;
  const key = `${f.functionName || '(anon)'} ${f.url.split('/').slice(-2).join('/').split('?')[0]}:${f.lineNumber}`;
  self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
});
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const callers = new Map();
profile.samples.forEach((id, i) => {
  if (!/jsxDEV|jsxDEVImpl/.test(byId.get(id).callFrame.functionName)) return;
  let p = parent.get(id);
  while (p && /jsx|^$/.test(byId.get(p).callFrame.functionName)) p = parent.get(p);
  const f = p ? byId.get(p).callFrame : { functionName: '?', url: '', lineNumber: 0 };
  const key = ` ${f.url.split('/').slice(-2).join('/').split('?')[0]}:${f.lineNumber}`;
  callers.set(key, (callers.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
});
console.log('jsx callers:');
for (const [key, ms] of [...callers].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(String(Math.round(ms)).padStart(6), key);
const total = [...self.values()].reduce((a, b) => a + b, 0);
console.log('sampled ms', Math.round(total));
for (const [key, ms] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(String(Math.round(ms)).padStart(6), key);
await browser.close();
