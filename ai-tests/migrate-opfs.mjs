import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
// An index saved by the previous version (schema 1: vectors inside child_chunks) in the
// browser's own storage (OPFS) must open, migrate and keep its documents; new imports and
// searches must work afterwards. Reproduces "Unable to open database file".
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
try {
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  // Fresh storage, then a version-1 database with 30 documents written by a worker.
  await page.evaluate(async () => {
    localStorage.clear(); localStorage.setItem('seeknote:locale', 'zh-CN'); localStorage.setItem('seeknote:model-choice', 'INT8');
    const root = await navigator.storage.getDirectory();
    for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true }).catch(() => {});
  });
  await page.goto('about:blank');
  // A same-origin page that doesn't start the app (its worker would hold the storage).
  await page.goto((process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173') + '/models/gte-multilingual-base/config.json');
  const made = await page.evaluate(async () => {
    const code = `
      import sqlite3InitModule from '${location.origin}/node_modules/@sqlite.org/sqlite-wasm/index.mjs';
      const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: () => {} });
      const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'seeknote-index' });
      const db = new pool.OpfsSAHPoolDb('/seeknote.sqlite3');
      db.exec(\`CREATE TABLE documents (doc_id TEXT PRIMARY KEY, space_id TEXT NOT NULL, file_name TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER, format TEXT, embedding_precision TEXT NOT NULL, added_at INTEGER NOT NULL, child_count INTEGER NOT NULL, parent_count INTEGER NOT NULL, meta TEXT);
        CREATE INDEX documents_space ON documents(space_id); CREATE INDEX documents_hash ON documents(space_id, sha256);
        CREATE TABLE parent_chunks (parent_id TEXT PRIMARY KEY, doc_id TEXT NOT NULL, ord INTEGER NOT NULL, section_path TEXT NOT NULL, content TEXT NOT NULL, source TEXT);
        CREATE INDEX parent_doc ON parent_chunks(doc_id);
        CREATE TABLE child_chunks (id INTEGER PRIMARY KEY, child_id TEXT UNIQUE NOT NULL, doc_id TEXT NOT NULL, parent_id TEXT NOT NULL, space_id TEXT NOT NULL, ord INTEGER NOT NULL, section_path TEXT NOT NULL, clean_content TEXT NOT NULL, indexed_text TEXT NOT NULL, source TEXT, embedding BLOB NOT NULL);
        CREATE INDEX child_space ON child_chunks(space_id); CREATE INDEX child_doc ON child_chunks(doc_id);
        CREATE VIRTUAL TABLE child_fts_cjk USING fts5(indexed_text, tokenize='trigram');
        CREATE VIRTUAL TABLE child_fts_en USING fts5(indexed_text, tokenize='porter unicode61');
        CREATE TABLE files (doc_id TEXT PRIMARY KEY, bytes BLOB NOT NULL);\`);
      const vector = new Uint8Array(new Float32Array(384).fill(0.051).buffer);
      db.exec('BEGIN');
      let row = 0;
      for (let d = 0; d < 30; d++) {
        db.exec({ sql: 'INSERT INTO documents VALUES (?,?,?,?,?,?,?,?,?,?,?)', bind: ['doc' + d, 'default', 'old-' + d + '.md', 'h' + d, 100, 'md', 'INT8', d, 40, 1, '{}'] });
        db.exec({ sql: 'INSERT INTO parent_chunks VALUES (?,?,?,?,?,?)', bind: ['doc' + d + '#p0', 'doc' + d, 0, '[]', 'old text ' + d, null] });
        for (let c = 0; c < 40; c++) {
          row += 1;
          db.exec({ sql: 'INSERT INTO child_chunks VALUES (?,?,?,?,?,?,?,?,?,?,?)', bind: [row, 'doc' + d + '#c' + c, 'doc' + d, 'doc' + d + '#p0', 'default', c, '[]', 'old text ' + d + ' part ' + c, 'old text ' + d + ' part ' + c, null, vector] });
          db.exec({ sql: 'INSERT INTO child_fts_en (rowid, indexed_text) VALUES (?, ?)', bind: [row, 'old text ' + d + ' part ' + c] });
        }
        db.exec({ sql: 'INSERT INTO files VALUES (?, ?)', bind: ['doc' + d, new Uint8Array(200000)] });
      }
      db.exec('COMMIT');
      db.close();
      postMessage(row);`;
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), { type: 'module' });
    const rows = await new Promise((ok, fail) => { worker.onmessage = (e) => ok(e.data); worker.onerror = (e) => fail(String(e.message ?? 'worker failed')); });
    worker.terminate();
    return rows;
  });
  console.log('version-1 rows written', made);
  // Open the app on that storage.
  await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
  await page.waitForFunction(() => document.querySelector('.tab-count')?.textContent === '30', null, { timeout: 30000 });
  const storage = await page.evaluate(() => globalThis.__seeknoteEngine.getStatus().persistent);
  console.log('documents after migration: 30, persistent:', storage);
  assert.equal(storage, true, 'index stays persistent');
  await page.locator('input[type=file]').setInputFiles([resolve('ai-tests/fixtures/two-pages.pdf')]);
  await page.locator('.process-button').click();
  await page.waitForFunction(() => /完成：/.test(document.querySelector('.pipeline-note')?.textContent ?? ''), null, { timeout: 300000 });
  const status = await page.locator('.queued-file').first().getAttribute('class');
  console.log('new import', status, await page.locator('.queued-file').first().textContent());
  assert.ok(status.includes('is-done'), 'import works after migration');
  await page.locator('#search-input').fill('lunar archive access code');
  await page.locator('#search-input').press('Enter');
  await page.locator('.result-card').filter({ hasText: 'ORBIT-729' }).first().waitFor({ timeout: 60000 });
  assert.deepEqual(errors.filter((e) => !/favicon|ai-tests-blank|404/.test(e)), []);
  console.log('migration checks passed');
} finally {
  await browser.close();
}
