import test from 'node:test';
import assert from 'node:assert/strict';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { createStore, lexicalPlan } from '../../src/services/store.js';
import { rrf, applyRerank, toCards, relevanceLabel, FUNNEL } from '../../src/core/retrieval.js';
import { matryoshka } from '../../src/core/vectors.js';
import { modelConfig } from '../../src/config/model.js';

const sqlite3 = await sqlite3InitModule({ print: () => { }, printErr: () => { } });
const fresh = () => createStore(new sqlite3.oo1.DB(':memory:'));
const unit = (at) => matryoshka(Float32Array.from({ length: modelConfig.dimensions }, (_, i) => (i === at ? 1 : 0.001)));

function sampleDocument({ id = 'a.md:h1', hash = 'h1', fileName = 'a.md', precision = 'INT8', texts = ['Orion spectrometer budget is 73921 credits.', '该方案的预算是七万元，上述指标已确认。'] } = {}) {
  return {
    document: { id, hash, fileName, size: 10, format: 'md', addedAt: 1, meta: { pages: 1 } },
    precision,
    parents: [{ id: 'p0', ord: 0, sectionPath: ['Budget'], content: texts.join('\n\n'), source: { kind: 'pdf', page: 3 } }],
    children: texts.map((text, i) => ({ id: `p0c${i}`, parentId: 'p0', ord: i, sectionPath: ['Budget'], clean: text, indexed: `[${fileName} → Budget] ${text}`, source: { kind: 'pdf', page: 3, bbox: [0.1, 0.1 * i, 0.9, 0.1 * i + 0.05] }, embedding: unit(i) })),
  };
}

test('store: one transaction per document; duplicates found by id or hash; per-space isolation', () => {
  const store = fresh();
  store.commitDocument({ spaceId: 'A', ...sampleDocument() });
  assert.equal(store.documents('A').length, 1);
  assert.equal(store.documents('B').length, 0);
  assert.equal(store.findDuplicate('A', { id: 'other.md:h1', hash: 'h1' }).fileName, 'a.md', 'same content under another name');
  assert.equal(store.findDuplicate('B', { id: 'a.md:h1', hash: 'h1' }), undefined, 'other space is separate');
  // A broken child aborts the whole document: nothing of it remains.
  const broken = sampleDocument({ id: 'b.md:h2', hash: 'h2', fileName: 'b.md' });
  broken.children[1].embedding = null;
  assert.throws(() => store.commitDocument({ spaceId: 'A', ...broken }), { code: 'invalid_embedding' });
  assert.equal(store.documents('A').length, 1);
  assert.equal(store.lexicalSearch('A', 'Orion').hits.length, 1, 'FTS rows of the failed document were rolled back');
});

test('store: vector search ranks by dot product; lexical search uses porter and trigram', () => {
  const store = fresh();
  store.commitDocument({ spaceId: 'A', ...sampleDocument() });
  const [best] = store.vectorSearch('A', unit(1));
  assert.equal(store.children([best.rowid])[0].clean, '该方案的预算是七万元，上述指标已确认。');
  assert.equal(store.children(store.lexicalSearch('A', 'spectrometers').hits.map((h) => h.rowid))[0].clean.startsWith('Orion'), true, 'porter stemming');
  assert.equal(store.lexicalSearch('A', '预算是七万').hits.length, 1, 'CJK trigram');
  assert.equal(store.lexicalSearch('A', '指标').hits.length, 1, 'short CJK falls back to substring');
  assert.equal(store.lexicalSearch('A', '73921').hits.length, 1, 'numbers');
  assert.equal(store.lexicalSearch('B', 'Orion').hits.length, 0);
  assert.deepEqual(lexicalPlan('NEPTUNE-843 预算').terms, ['neptune-843', '预算']);
});

test('store: outline, PDF bytes, precision alignment and removal', () => {
  const store = fresh();
  const doc = sampleDocument({ precision: 'INT8' });
  store.commitDocument({ spaceId: 'A', ...doc, file: new Uint8Array([37, 80, 68, 70]) });
  const outline = store.outline('a.md:h1');
  assert.equal(outline[0].children.length, 2);
  assert.deepEqual(outline[0].children[1].source.bbox, [0.1, 0.1, 0.9, 0.15000000000000002]);
  assert.deepEqual(Array.from(store.file('a.md:h1')), [37, 80, 68, 70]);
  assert.deepEqual(store.document('a.md:h1').precisions, ['INT8']);
  assert.deepEqual(store.missing('FP16').map((d) => d.id), ['a.md:h1']);
  // Before alignment an FP16 search reads the INT8 vectors (same model) instead of failing.
  assert.equal(store.fallbackCount('A', 'FP16'), 2);
  assert.ok(store.vectorSearch('A', unit(1), 20, 'FP16')[0].score > 0.99);
  const rows = store.childTexts('a.md:h1').map(({ rowid }) => ({ rowid, embedding: unit(5) }));
  store.addEmbeddings('a.md:h1', 'FP16', rows);
  assert.deepEqual(store.missing('FP16'), []);
  assert.deepEqual(store.document('a.md:h1').precisions, ['FP16', 'INT8'], 'both vector sets kept');
  assert.equal(store.fallbackCount('A', 'FP16'), 0);
  assert.ok(store.vectorSearch('A', unit(5), 20, 'FP16')[0].score > 0.99, 'FP16 search uses the FP16 set');
  assert.ok(store.vectorSearch('A', unit(1), 20, 'INT8')[0].score > 0.99, 'INT8 set untouched');
  store.dropSpace('A');
  assert.equal(store.documents('A').length, 0);
  assert.equal(store.file('a.md:h1'), null);
  assert.equal(store.lexicalSearch('A', 'Orion').hits.length, 0);
});

test('RRF: 1/(60+rank) summed across lists; a missing list contributes 0', () => {
  const fused = rrf([[10, 20, 30], [30, 40]]);
  const byId = Object.fromEntries(fused.map((f) => [f.id, f.score]));
  assert.ok(Math.abs(byId[30] - (1 / 63 + 1 / 61)) < 1e-12);
  assert.ok(Math.abs(byId[10] - 1 / 61) < 1e-12);
  assert.equal(fused[0].id, 30, 'found by both lists ranks first');
  assert.deepEqual(fused.find((f) => f.id === 40).ranks, [null, 2]);
});

test('rerank: threshold 0.35, Top-5; cards merge hits that share a parent', () => {
  const candidates = Array.from({ length: 8 }, (_, i) => ({ rowid: i, parentId: i < 3 ? 'P1' : `P${i}`, clean: `c${i}`, fileName: 'f', sectionPath: [] }));
  const scores = [0.9, 0.2, 0.7, 0.5, 0.36, 0.34, 0.95, 0.6];
  // Default: within 0.25 of the best (0.95) → 0.95, 0.9, 0.7.
  assert.deepEqual(applyRerank(candidates, scores).map((k) => k.rowid), [6, 0, 2]);
  const kept = applyRerank(candidates, scores, { spread: 1 });
  assert.deepEqual(kept.map((k) => k.rowid), [6, 0, 2, 7, 3]);
  assert.equal(kept.length, FUNNEL.final);
  const cards = toCards(kept);
  assert.equal(cards.length, 4);
  assert.deepEqual(cards.find((c) => c.parentId === 'P1').hits.map((h) => h.clean), ['c0', 'c2']);
  assert.equal(relevanceLabel({ relevance: 0.95 }), 'high');
  assert.equal(relevanceLabel({ lexical: true }), 'keyword');
});

test('rerank: nothing above the threshold keeps the closest three above the floor, marked weak', () => {
  const candidates = Array.from({ length: 5 }, (_, i) => ({ rowid: i, parentId: `P${i}`, clean: `c${i}`, fileName: 'f', sectionPath: [] }));
  const kept = applyRerank(candidates, [0.2, 0.05, 0.3, 0.12, 0.25]);
  assert.deepEqual(kept.map((k) => k.rowid), [2, 4, 0]);
  assert.equal(kept.weak, true);
  assert.equal(applyRerank(candidates, [0.01, 0.02, 0.03, 0.04, 0.05]).length, 0);
  assert.equal(applyRerank(candidates, [0.9, 0, 0, 0, 0]).weak, undefined);
});

test('pdf: running headers, footers and page numbers are dropped', async () => {
  const { stripRunningLines } = await import('../../src/core/pdf.js').catch(() => ({}));
  if (!stripRunningLines) return; // pdf.js needs a browser-like environment
  const viewport = { width: 600, height: 800 };
  const line = (text, top) => ({ text, size: 10, box: [50, top, 300, top + 10] });
  const pages = [1, 2, 3].map((n) => ({ viewport, lines: [line(`Report 2026-11-28 ${n}`, 10), line(`Body text ${n}`, 400), line(`${n}`, 780)] }));
  stripRunningLines(pages);
  assert.deepEqual(pages.map((p) => p.lines.map((l) => l.text)), [['Body text 1'], ['Body text 2'], ['Body text 3']]);
});

test('store: an index with 384-dim vectors (schema 1 or 2) is cleared on open, then works empty', () => {
  // Schema 1: one 384-dim vector inside child_chunks.
  const v1 = new sqlite3.oo1.DB(':memory:');
  v1.exec(`CREATE TABLE documents (doc_id TEXT PRIMARY KEY, space_id TEXT NOT NULL, file_name TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER, format TEXT, embedding_precision TEXT NOT NULL, added_at INTEGER NOT NULL, child_count INTEGER NOT NULL, parent_count INTEGER NOT NULL, meta TEXT);
    CREATE TABLE child_chunks (id INTEGER PRIMARY KEY, child_id TEXT UNIQUE NOT NULL, doc_id TEXT NOT NULL, parent_id TEXT NOT NULL, space_id TEXT NOT NULL, ord INTEGER NOT NULL, section_path TEXT NOT NULL, clean_content TEXT NOT NULL, indexed_text TEXT NOT NULL, source TEXT, embedding BLOB NOT NULL);`);
  v1.exec({ sql: "INSERT INTO documents VALUES ('d', 'A', 'a.md', 'h', 1, 'md', 'FP16', 1, 1, 1, '{}')" });
  v1.exec({ sql: "INSERT INTO child_chunks VALUES (1, 'd#c0', 'd', 'd#p0', 'A', 0, '[]', 'x', 'x', null, ?)", bind: [new Uint8Array(new Float32Array(384).buffer)] });
  const fromV1 = createStore(v1);
  assert.equal(fromV1.cleared, true);
  assert.equal(fromV1.allDocuments().length, 0);
  assert.ok(!columns(v1, 'child_chunks').includes('embedding'), 'current schema');
  assert.equal(createStore(v1).cleared, false, 'second open: nothing to clear');

  // Schema 2: the embeddings table, 384-dim rows.
  const v2 = new sqlite3.oo1.DB(':memory:');
  const old = createStore(v2);
  old.commitDocument({ spaceId: 'A', ...sampleDocument() });
  v2.exec("UPDATE embeddings SET dims = 384; UPDATE meta SET value = '2' WHERE key = 'schema_version'");
  const fromV2 = createStore(v2);
  assert.equal(fromV2.cleared, true);
  assert.equal(fromV2.allDocuments().length, 0);
  // A current index is kept.
  const current = new sqlite3.oo1.DB(':memory:');
  createStore(current).commitDocument({ spaceId: 'A', ...sampleDocument() });
  const reopened = createStore(current);
  assert.equal(reopened.cleared, false);
  assert.equal(reopened.allDocuments().length, 1);
  assert.ok(reopened.vectorSearch('A', unit(1))[0].score > 0.99);
});
const columns = (db, table) => db.selectArrays(`PRAGMA table_info(${table})`).map((row) => row[1]);

test('balance: prose questions down-weight code; at most four passages per document', async () => {
  const { balance, isCodeQuery } = await import('../../src/core/retrieval.js');
  const row = (id, docId, score, kind) => ({ rowid: id, docId, score, source: kind ? { kind } : undefined });
  const rows = [row(1, 'code', 0.05, 'code'), row(2, 'report', 0.04), row(3, 'report', 0.039), ...[4, 5, 6, 7, 8].map((i) => row(i, 'long', 0.03 - i / 1000))];
  const prose = balance(rows, '实验结果如何');
  assert.equal(prose[0].docId, 'report', 'documents before code for a prose question');
  assert.equal(prose.filter((r) => r.docId === 'long').length, 4, 'per-document cap');
  assert.equal(balance(rows, 'def train_model(x)')[0].docId, 'code', 'code question keeps code first');
  assert.ok(isCodeQuery('parseConfig()') && !isCodeQuery('线性回归的损失函数'));
});
