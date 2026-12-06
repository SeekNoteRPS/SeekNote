import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
// Temporary probe: every motion the user sees, with what runs in it.
// Per interaction: frame gaps (main thread), long animation frames (LoAF, with the scripts in
// them), and every animation / transition that starts (element, properties, duration, delay,
// start time relative to the click). Sidebar: the sidebar's right edge vs the content's left
// edge per frame, and whether each moves on the compositor or by layout.
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-features=LongAnimationFrameTiming'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
page.on('pageerror', (e) => console.log('pageerror', e.message));
const describe = `(el) => { if (!el || !el.tagName) return String(el); const cls = typeof el.className === 'string' ? el.className.split(/\\s+/).filter(Boolean).slice(0, 2).join('.') : ''; return el.tagName.toLowerCase() + (cls ? '.' + cls : ''); }`;
async function measure(name, action, { ms = 700, extra = null } = {}) {
  await page.evaluate(({ describeSrc, extraSrc }) => {
    const describe = eval(describeSrc);
    const extra = extraSrc ? eval(extraSrc) : null;
    const state = globalThis.__motion = { frames: [], loaf: [], started: [], seen: new Set(), samples: [], t0: performance.now() };
    state.observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) state.loaf.push({ start: Math.round(entry.startTime - state.t0), duration: Math.round(entry.duration), blocking: Math.round(entry.blockingDuration ?? 0), scripts: (entry.scripts ?? []).slice(0, 3).map((s) => `${s.invokerType}:${s.invoker}:${Math.round(s.duration)}ms ${String(s.sourceURL ?? '').split('/').pop()}:${s.sourceFunctionName ?? ''}`) });
    });
    try { state.observer.observe({ type: 'long-animation-frame', buffered: false }); } catch { state.noLoaf = true; }
    const tick = () => {
      if (!globalThis.__motion || globalThis.__motion !== state) return;
      const now = performance.now();
      state.frames.push(now);
      for (const animation of document.getAnimations()) {
        if (state.seen.has(animation)) continue;
        state.seen.add(animation);
        const effect = animation.effect;
        const timing = effect?.getTiming?.() ?? {};
        const target = effect?.target;
        const props = animation.transitionProperty ? [animation.transitionProperty] : [...new Set((effect?.getKeyframes?.() ?? []).flatMap((k) => Object.keys(k).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p))))];
        state.started.push({ at: Math.round(now - state.t0), kind: animation.constructor.name.replace('Animation', '') || 'WAAPI', name: animation.animationName ?? '', target: describe(target) + (effect?.pseudoElement ?? ''), props: props.join(','), duration: Math.round(Number(timing.duration) || 0), delay: Math.round(timing.delay || 0) });
      }
      if (extra) state.samples.push({ t: Math.round(now - state.t0), ...extra() });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, { describeSrc: describe, extraSrc: extra });
  const clickAt = await page.evaluate(() => Math.round(performance.now() - globalThis.__motion.t0));
  await action();
  await page.waitForTimeout(ms);
  const result = await page.evaluate((clickAt) => {
    const state = globalThis.__motion;
    globalThis.__motion = null;
    state.observer.disconnect();
    const gaps = state.frames.slice(1).map((t, i) => t - state.frames[i]).filter((_, i) => state.frames[i + 1] - state.t0 >= clickAt);
    return {
      maxGap: Math.round(Math.max(0, ...gaps)), slowFrames: gaps.filter((g) => g > 34).length, frames: gaps.length,
      loaf: state.loaf.filter((l) => l.start >= clickAt - 20), noLoaf: state.noLoaf,
      started: state.started.filter((s) => s.at >= clickAt - 20).map((s) => ({ ...s, at: s.at - clickAt })),
      samples: state.samples,
    };
  }, clickAt);
  console.log(`\n== ${name}: max frame gap ${result.maxGap} ms, ${result.slowFrames}/${result.frames} frames > 34 ms${result.noLoaf ? ' (no LoAF)' : ''}`);
  for (const l of result.loaf) console.log(`   long frame at ${l.start} ms: ${l.duration} ms (blocking ${l.blocking}) ${l.scripts.join(' | ')}`);
  for (const s of result.started) console.log(`   +${s.at}ms ${s.kind} ${s.name} ${s.target} [${s.props}] ${s.duration}ms${s.delay ? ` delay ${s.delay}` : ''}`);
  return result;
}
const idle = () => page.waitForFunction(() => document.querySelector('.live-results')?.getAttribute('aria-busy') === 'false', null, { timeout: 60000 });
try {
  await page.goto('http://127.0.0.1:5173');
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
  await page.locator('#search-input').fill('主成分分析的步骤');
  await page.locator('#search-input').press('Enter');
  await idle();
  await page.waitForTimeout(1500);

  const toggle = page.locator('.topbar button[aria-controls="sidebar"]');
  const edges = `() => { const s = document.querySelector('.sidebar').getBoundingClientRect(); const m = document.querySelector('.main').getBoundingClientRect(); return { sidebar: Math.round(s.right), main: Math.round(m.left) }; }`;
  for (const step of ['collapse', 'expand']) {
    const r = await measure(`sidebar ${step}`, () => toggle.click(), { extra: edges, ms: 600 });
    const moving = r.samples.filter((s, i) => i && (s.sidebar !== r.samples[i - 1].sidebar || s.main !== r.samples[i - 1].main));
    console.log('   edges sidebar/main per frame:', moving.slice(0, 14).map((s) => `${s.t}:${s.sidebar}/${s.main}`).join(' '));
  }

  const dialogs = [
    ['engine dialog', page.locator('.runtime-head')],
    ['appearance dialog', page.locator('.topbar button:has(use[href="#i-palette"])')],
    ['new space dialog', page.locator('.side-label-add')],
  ];
  const box = `() => { const d = document.querySelector('dialog[open]'); if (!d) return { open: false }; const cs = getComputedStyle(d); return { open: true, opacity: Number(cs.opacity).toFixed(2), transform: cs.transform === 'none' ? 'none' : cs.transform.replace(/matrix\\(([^,]+).*/, '$1') }; }`;
  for (const [name, opener] of dialogs) {
    for (const round of [1, 2]) {
      const r = await measure(`${name} open #${round}`, () => opener.click(), { extra: box, ms: 500 });
      console.log('   box per frame:', r.samples.filter((s) => s.open).slice(0, 10).map((s) => `${s.t}:${s.opacity}/${s.transform}`).join(' '));
      await measure(`${name} close #${round}`, () => page.keyboard.press('Escape'), { ms: 400 });
    }
  }
  // Reader open / close
  const card = page.locator('.result-card').first();
  for (const round of [1, 2]) {
    await measure(`reader open #${round}`, () => card.getByRole('button').first().click(), { ms: 1600 });
    await measure(`reader close #${round}`, () => page.keyboard.press('Escape'), { ms: 400 });
  }
  // Tabs and suggestions
  await measure('library tab', () => page.locator('.browse-switch [role="tab"]').nth(1).click());
  await measure('results tab', () => page.locator('.browse-switch [role="tab"]').nth(0).click());
  await page.locator('.content-viewport').evaluate((el) => { el.scrollTop = 0; });
  if (await page.locator('.suggest-refresh').count()) await measure('suggestion refresh', () => page.locator('.suggest-refresh').click());

  // Phone: drawer and bottom sheet
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await measure('phone drawer open', () => page.locator('.topbar button[aria-controls="sidebar"]').click(), { ms: 700 });
  await measure('phone engine sheet open', () => page.locator('.runtime-head').click(), { extra: box, ms: 500 });
  await measure('phone engine sheet close', () => page.keyboard.press('Escape'), { ms: 400 });
} finally {
  await browser.close();
}
