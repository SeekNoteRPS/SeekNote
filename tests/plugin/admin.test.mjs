import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { loadPlugin, pluginFile } from './plugin-root.mjs';

const { openDocumentIndex } = await loadPlugin('index.js');
const { openRuntime } = await loadPlugin('src/runtime.js');
const { createStore } = await loadPlugin('src/services/store.js');
const { openSqlite } = await loadPlugin('src/sqlite.js');

const exec = promisify(execFile);
const entry = fileURLToPath(pluginFile('scripts/admin.mjs'));

async function temporaryDirectory(t) {
  const temp = await realpath(tmpdir());
  const directory = await mkdtemp(join(temp, 'seeknote-admin-test-'));
  t.after(async () => {
    assert.equal(dirname(await realpath(directory)), temp);
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

const run = (directory, ...args) => exec(process.execPath, [entry, ...args, '--data-dir', directory]);
const command = async (directory, ...args) => JSON.parse((await run(directory, ...args)).stdout);

function seed(store, spaceId, id, text, embedding) {
  store.commitDocument({
    spaceId, precision: 'INT8', file: new Uint8Array([17]),
    document: { id, fileName: id + '.txt', hash: id, size: 1, format: 'txt', addedAt: 123 },
    parents: [{ id: 'p', ord: 0, sectionPath: [], content: text }],
    children: [{ id: 'c', parentId: 'p', ord: 0, sectionPath: [], clean: text, indexed: text, embedding }],
  });
}

test('The management CLI lists a space and removes its document and related index rows', async (t) => {
  const directory = await temporaryDirectory(t);
  const path = join(directory, 'index.sqlite');
  const embedding = new Float32Array(768);
  embedding[0] = 1;
  const source = openSqlite(path);
  try {
    const store = createStore(source);
    seed(store, 'local', 'doc_1', 'example document 示例文档', embedding);
    seed(store, 'shared', 'doc_2', 'different document 其他文档', embedding);
    assert.equal(store.vectorSearch('local', embedding).length, 1);
    assert.equal(store.lexicalSearch('local', 'example').hits.length, 1);
  } finally { source.close(); }

  assert.deepEqual(await command(directory, 'list', '--space', 'local'), {
    spaceId: 'local', documents: [
      { documentId: 'doc_1', fileName: 'doc_1.txt', size: 1, format: 'txt', chunks: 1, addedAt: 123 },
    ],
  });
  assert.equal((await command(directory, 'delete', '--space', 'shared', '--id', 'doc_1')).deleted, false);
  assert.equal((await command(directory, 'list', '--space', 'local')).documents.length, 1);
  assert.equal((await command(directory, 'delete', '--space', 'local', '--id', 'doc_1')).deleted, true);
  assert.equal((await command(directory, 'delete', '--space', 'local', '--id', 'doc_1')).deleted, false);
  assert.deepEqual((await command(directory, 'list', '--space', 'local')).documents, []);
  assert.equal((await command(directory, 'list', '--space', 'shared')).documents[0].documentId, 'doc_2');

  const reopened = openSqlite(path);
  try {
    const store = createStore(reopened);
    assert.deepEqual(store.vectorSearch('local', embedding), []);
    assert.deepEqual(store.lexicalSearch('local', 'example').hits, []);
    assert.equal(store.vectorSearch('shared', embedding).length, 1);
    for (const table of ['documents', 'parent_chunks', 'child_chunks', 'embeddings', 'files', 'child_fts_cjk', 'child_fts_en']) {
      assert.equal(reopened.selectValue('SELECT count(*) FROM ' + table), 1, table);
    }
  } finally { reopened.close(); }
  await assert.rejects(access(join(directory, 'tasks.sqlite')), { code: 'ENOENT' });
});

test('The management CLI uses an existing index and respects the service data lock', async (t) => {
  const directory = await temporaryDirectory(t);
  await assert.rejects(run(directory, 'list', '--space', 'local'), (error) =>
    /index.sqlite|找不到索引数据库/u.test(error.stderr));
  await assert.rejects(access(join(directory, 'index.sqlite')), { code: 'ENOENT' });

  const runtime = await openRuntime(directory);
  try {
    await assert.rejects(run(directory, 'list', '--space', 'local'), (error) =>
      error.stderr.includes('Cannot acquire exclusive SeekNote data directory lock'));
  } finally { await runtime.close(); }
  assert.deepEqual((await command(directory, 'list', '--space', 'local')).documents, []);
});
test('An index written with 384-dimension vectors is cleared when opened and then works empty', async (t) => {
  const directory = await temporaryDirectory(t);
  const path = join(directory, 'index.sqlite');
  const old = openSqlite(path);
  try {
    old.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE embeddings (child INTEGER NOT NULL, model TEXT NOT NULL, precision TEXT NOT NULL, dims INTEGER NOT NULL, vector BLOB NOT NULL);`);
    old.exec({ sql: "INSERT INTO meta (key, value) VALUES ('schema_version', '2')", bind: [] });
    old.exec({ sql: "INSERT INTO embeddings VALUES (1, 'gte-multilingual-base', 'INT8', 384, ?)", bind: [new Uint8Array(384 * 4)] });
  } finally {
    old.close();
  }
  const index = await openDocumentIndex({ databasePath: path, manifestPath: null });
  try {
    assert.equal(index.indexCleared, true);
    assert.deepEqual(await index.listDocuments({ spaceId: 'local' }), []);
  } finally {
    await index.close();
  }
  const reopened = await openDocumentIndex({ databasePath: path, manifestPath: null });
  try {
    assert.equal(reopened.indexCleared, false, 'second open: nothing to clear');
  } finally {
    await reopened.close();
  }
});