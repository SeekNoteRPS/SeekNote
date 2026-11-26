import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('real local E5: TXT ranking, Markdown source, plugin toggle, spaces and reload', async ({ page }, info) => {
  const failures = [], external = [];
  page.on('pageerror', (e) => { failures.push(e.message); console.log('PAGE ERROR', e.message); });
  page.on('console', (msg) => { if (msg.type() === 'error') console.log('BROWSER', msg.text()); });
  page.on('request', (req) => { if (/^https?:/.test(req.url()) && !req.url().startsWith(new URL(info.project.use.baseURL).origin)) external.push(req.url()); });
  await page.goto('/');
  await expect(page.getByLabel('启用 Markdown 扩展')).toBeEnabled();
  await page.getByLabel('启用 Markdown 扩展').uncheck();
  await expect(page.locator('input[type=file]')).toHaveAttribute('accept', '.txt');
  await page.locator('input[type=file]').setInputFiles([
    { name: '借阅规则.txt', mimeType: 'text/plain', buffer: Buffer.from('借阅期限为三十天。逾期前可在服务台续借。') },
    { name: '天气.txt', mimeType: 'text/plain', buffer: Buffer.from('今天气温二十五度，明天可能下雨。') },
    { name: '乐器.txt', mimeType: 'text/plain', buffer: Buffer.from('小提琴属于弦乐器，通常使用琴弓演奏。') },
    { name: '食谱.txt', mimeType: 'text/plain', buffer: Buffer.from('西红柿切块后与鸡蛋一起翻炒，加盐调味。') },
  ]);
  await page.getByRole('button', { name: /处理 4 份文档/ }).click();
  await expect(page.locator('.queue-list .queued-file')).toHaveCount(0, { timeout: 180000 });
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('4');
  await page.getByRole('searchbox').fill('借书多久要还？');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page.locator('.result-card').first()).toContainText('借阅规则.txt', { timeout: 60000 });
  await expect(page.locator('.result-card').first()).toContainText('借阅期限为三十天');
  console.log('TXT rank1:', await page.locator('.result-card').first().innerText());
  await page.getByLabel('启用 Markdown 扩展').check();
  await expect(page.locator('input[type=file]')).toHaveAttribute('accept', '.txt,.md,.markdown');
  await page.locator('input[type=file]').setInputFiles([{ name: '04-vue-computed.md', mimeType: 'text/markdown', buffer: await readFile('data/zh/04-vue-computed.md') }]);
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await expect(page.locator('.queue-list .queued-file')).toHaveCount(0, { timeout: 180000 });
  await page.getByRole('searchbox').fill('计算属性为什么不必每次重新执行？');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page.locator('.result-card').first()).toContainText('04-vue-computed.md', { timeout: 60000 });
  const target = page.locator('.result-card').filter({ hasText: '基于其响应式依赖被缓存' });
  await expect(target).toHaveCount(1);
  await expect(target).toContainText('计算属性缓存 vs 方法');
  const cards = await page.locator('.result-card').allTextContents();
  console.log('MD target rank:', cards.findIndex((text) => text.includes('基于其响应式依赖被缓存')) + 1);
  await target.getByRole('button', { name: '查看原文' }).click();
  await expect(page.locator('.source-body')).toContainText('基于其响应式依赖被缓存');
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.locator('.dialog--source')).not.toBeVisible();
  await page.screenshot({ path: info.outputPath('search.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: '新建知识空间', exact: true }).click();
  await page.getByPlaceholder('例如：项目资料').fill('隔离空间');
  await page.getByRole('button', { name: '创建空间', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '新建知识空间' })).not.toBeVisible();
  await expect(page.locator('.topbar')).toContainText('隔离空间');
  await page.getByRole('searchbox').fill('借书多久要还？');
  await expect(page.getByRole('searchbox')).toHaveValue('借书多久要还？');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page.locator('.result-card')).toHaveCount(0);
  await expect(page.locator('.live-results')).toContainText('没有可显示的结果');
  await page.reload();
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('0');
  expect(external).toEqual([]);
  expect(failures).toEqual([]);
});

test('failed model load preserves file for retry; empty body reports an error', async ({ page }) => {
  await page.goto('/');
  await page.route('**/models/**/onnx/model_quantized.onnx', (route) => route.abort());
  await page.locator('input[type=file]').setInputFiles([{ name: 'retry.txt', mimeType: 'text/plain', buffer: Buffer.from('借阅期限为三十天。') }]);
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await expect(page.locator('.file-error')).toContainText('本机模型加载或推理失败', { timeout: 60000 });
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('0');
  await page.unroute('**/models/**/onnx/model_quantized.onnx');
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('1', { timeout: 120000 });
  await page.locator('input[type=file]').setInputFiles([{ name: 'empty.md', mimeType: 'text/markdown', buffer: Buffer.from('# 只有标题') }]);
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await expect(page.locator('.file-error')).toContainText('没有可处理的正文');
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('1');
});

test('mobile layout and English locale remain usable', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('searchbox')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.locator('.intake')).toBeVisible();
  await page.screenshot({ path: info.outputPath('mobile.png'), fullPage: true, animations: 'disabled' });
  await page.evaluate(() => localStorage.setItem('seeknote:locale', 'en'));
  await page.reload();
  await expect(page.getByLabel('Enable Markdown extension')).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeVisible();
});

test('manifest-disabled Markdown is unchecked and TXT remains usable', async ({ page }) => {
  await page.route('**/extensions/extensions.json', (route) => route.fulfill({ json: [
    { id: 'markdown', apiVersion: 1, enabled: false, entry: './markdown/index.js' },
  ] }));
  await page.goto('/');
  await expect(page.locator('input[type=file]')).toHaveAttribute('accept', '.txt');
  await expect(page.getByLabel('启用 Markdown 扩展')).not.toBeChecked();
  await expect(page.getByLabel('启用 Markdown 扩展')).toBeDisabled();
  await page.locator('input[type=file]').setInputFiles([{ name: 'disabled.md', mimeType: 'text/markdown', buffer: Buffer.from('# 章节\n正文') }]);
  await expect(page.locator('.queued-file')).toHaveCount(0);
  await page.locator('input[type=file]').setInputFiles([{ name: 'enabled.txt', mimeType: 'text/plain', buffer: Buffer.from('借阅期限为三十天。') }]);
  await expect(page.locator('.queued-file')).toHaveCount(1);
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('1', { timeout: 120000 });
});

test('incompatible Markdown module reports failure without breaking TXT processing', async ({ page }) => {
  await page.route('**/extensions/markdown/index.js', (route) => route.fulfill({ contentType: 'text/javascript', body:
    "export default {id:'markdown',apiVersion:2,extensions:['.md'],async extract(){return {sections:[]}}};" }));
  await page.goto('/');
  await expect(page.locator('.connector-controls')).toContainText('扩展 markdown 加载失败');
  await expect(page.getByLabel('启用 Markdown 扩展')).not.toBeChecked();
  await expect(page.locator('input[type=file]')).toHaveAttribute('accept', '.txt');
  await page.locator('input[type=file]').setInputFiles([{ name: 'still-works.txt', mimeType: 'text/plain', buffer: Buffer.from('借阅期限为三十天。') }]);
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('1', { timeout: 120000 });
});

test('switching spaces during processing keeps the original destination and reimports deduplicate', async ({ page }) => {
  let releaseModel, markRequested;
  const gate = new Promise((resolve) => { releaseModel = resolve; });
  const requested = new Promise((resolve) => { markRequested = resolve; });
  await page.route('**/models/**/onnx/model_quantized.onnx', async (route) => {
    markRequested(); await gate; await route.continue();
  });
  await page.goto('/');
  await expect(page.getByLabel('启用 Markdown 扩展')).toBeEnabled();
  const original = { name: '同名规则.txt', mimeType: 'text/plain', buffer: Buffer.from('借阅期限为三十天。') };
  await page.locator('input[type=file]').setInputFiles([original]);
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await requested;
  try {
    await page.getByRole('button', { name: '新建知识空间', exact: true }).click();
    await page.getByPlaceholder('例如：项目资料').fill('处理中的另一个空间');
    await page.getByRole('button', { name: '创建空间', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '新建知识空间' })).not.toBeVisible();
    await expect(page.locator('.topbar')).toContainText('处理中的另一个空间');
    await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('0');
  } finally { releaseModel(); }
  const firstSpace = page.locator('.space-card').filter({ hasText: '默认笔记空间' });
  await expect(firstSpace).toContainText('1 份文档', { timeout: 120000 });
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('0');
  const other = { ...original, buffer: Buffer.from('借阅期限为七天。') };
  await page.locator('input[type=file]').setInputFiles([other]);
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('1', { timeout: 120000 });
  await page.getByRole('searchbox').fill('借书多久要还？');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page.locator('.result-card').first()).toContainText('借阅期限为七天');
  await expect(page.locator('.live-results')).not.toContainText('三十天');
  await firstSpace.click();
  await expect(page.locator('.topbar')).toContainText('默认笔记空间');
  await page.getByRole('searchbox').fill('借书多久要还？');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page.locator('.result-card').first()).toContainText('借阅期限为三十天');
  await expect(page.locator('.live-results')).not.toContainText('七天');
  await page.locator('input[type=file]').setInputFiles([original]);
  await page.getByRole('button', { name: /处理 1 份文档/ }).click();
  await expect(page.locator('.queued-file')).toHaveCount(0, { timeout: 120000 });
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('1');
  await page.getByRole('tab', { name: /文档库/ }).click();
  await page.locator('.library-list').getByRole('button', { name: '删除文档', exact: true }).click();
  await expect(page.getByRole('tab', { name: /文档库/ })).toContainText('0');
});
