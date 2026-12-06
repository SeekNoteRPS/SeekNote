import { chromium } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const out = resolve('ai-tests/results'); await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const errors = []; page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGE ERROR', e.message); });
try {
    await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
    await page.waitForFunction(() => document.querySelector('input[type=file]') && !document.querySelector('input[type=file]').disabled);
    console.log('UI ready');
    await page.locator('input[type=file]').setInputFiles(['budget.docx', 'legacy.doc', 'two-pages.pdf', 'slides.pptx', 'metrics.xlsx', 'sample.txt', 'sample.md', 'bad.doc'].map((n) => resolve(`ai-tests/fixtures/${n}`)));
    console.log('Files queued'); await page.locator('.process-button').click(); console.log('Started');
    // The batch is over when the stage note reports the totals (a failed file keeps the button
    // enabled for retry even while the others are still being indexed).
    await page.waitForFunction(() => document.querySelector('.file-error') && /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 240000 });
    console.log('Batch completed');
    await page.locator('#search-input').fill('What is the Orion spectrometer budget?'); await page.locator('#search-input').press('Enter');
    await page.locator('.result-card').filter({ hasText: '73921' }).waitFor({ timeout: 120000 });
    console.log('Search complete'); await page.screenshot({ path: out + '/ui-search.png', fullPage: true });
    for (const [query, target] of [
        ['What is the legacy access sentence?', 'LEGACY-592'],
        ['What is the lunar archive access code?', 'ORBIT-729'],
        ['What is the Neptune telescope passphrase?', 'NEPTUNE-843'],
        ['What is the lunar retention metric?', '48271'],
    ]) {
        await page.locator('#search-input').fill(query); await page.locator('#search-input').press('Enter');
        await page.locator('.result-card').filter({ hasText: target }).waitFor({ timeout: 30000 }).catch(async (error) => { console.log('STUCK', query, await page.locator('.live-results').textContent().catch(() => 'none')); throw error; });
    }
    console.log('All mixed-batch format queries passed');
    await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelector('.content-viewport').scrollTo({ top: 0, behavior: 'instant' }));
    await page.locator('.model-select').click(); await page.getByRole('option', { name: /^FP16/ }).click();
    // One index for all precisions: documents stay searchable right after the switch (older
    // vectors are re-encoded in idle time).
    await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '7');
    await page.locator('#search-input').fill('What is the Orion spectrometer budget?'); await page.locator('#search-input').press('Enter');
    await page.locator('.result-card').filter({ hasText: '73921' }).waitFor({ timeout: 120000 });
    await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelector('.content-viewport').scrollTo({ top: 0, behavior: 'instant' }));
    await page.locator('.model-select').click(); await page.getByRole('option', { name: /^INT8/ }).click();
    await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '7');
    await page.waitForTimeout(700);
    await page.locator('.side-label-add').click(); await page.locator('#space-name').fill('AI verification space B'); await page.locator('.space-form').evaluate((f) => f.requestSubmit());
    await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '0');
    await page.waitForFunction(() => !document.querySelector('.dialog--space').open);
    await page.locator('.space-card').filter({ hasText: '默认笔记空间' }).click();
    await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '7');
    assert.equal(errors.length, 0);
    console.log('UI precision and knowledge-space switch isolation passed');
    await writeFile(out + '/ui.json', JSON.stringify({ errors, body: await page.locator('body').innerText() }, null, 2));
} catch (e) { await page.screenshot({ path: out + '/ui-failure.png', fullPage: true }); await writeFile(out + '/ui-failure.txt', e.stack + '\n' + errors.join('\n') + '\n' + await page.locator('body').innerText()); throw e; }
finally { await browser.close(); }
