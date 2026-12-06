import { chromium } from '@playwright/test';
// Startup timeline after a reload (existing index, models on disk): when the app paints,
// when the index answers, when each model is ready, and when the status chip leaves
// "初始化中". Reads the engine's own status and the performance log.
//   node ai-tests/startup-timeline.mjs [auto|INT8|FP16]
const choice = process.argv[2] ?? 'auto';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
await page.evaluate((c) => localStorage.setItem('seeknote:model-choice', c), choice);
await page.waitForTimeout(3000);
for (let run = 0; run < 2; run++) {
  await page.reload();
  const events = await page.evaluate(() => new Promise((done) => {
    const t0 = performance.timeOrigin;
    const out = {};
    const mark = (key) => { if (!(key in out)) out[key] = Math.round(performance.now()); };
    const tick = () => {
      if (document.querySelector('.hero')) mark('appPainted');
      if (document.querySelector('.tab-count')) mark('tabs');
      const e = globalThis.__seeknoteEngine?.getStatus();
      if (e?.persistent !== null && e?.persistent !== undefined) mark('indexOpen');
      if (e?.state === 'loading') mark('modelLoading');
      if (e?.state === 'ready') mark('embeddingReady');
      const chip = document.querySelector('.hero-chip--status')?.textContent ?? '';
      if (chip && !/初始化|检测/.test(chip)) mark('chipReady');
      if (out.chipReady && out.indexOpen && performance.now() > 20000) { done(out); return; }
      if (performance.now() > 60000) { done(out); return; }
      requestAnimationFrame(tick);
    };
    tick();
    void t0;
  }));
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem('seeknote:perf-log') ?? '[]').filter((e) => e.stage === 'model.load').slice(0, 2).map((e) => `${e.precision} ${Math.round(e.ms)}ms`));
  console.log(`run ${run + 1}`, JSON.stringify(events), 'model.load', log.join(', '));
}
await browser.close();
