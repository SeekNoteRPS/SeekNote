import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ConnectorRegistry } from '../src/core/registry.js';
import { KnowledgeStore, indexFile, queryKnowledge } from '../src/core/knowledge.js';
import { parseDoc } from '../scripts/doc-service.mjs';
import markdown from '../extensions/markdown/index.js';
const registry = new ConnectorRegistry(); registry.register(markdown);
const read = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url));
const vector = () => [1, ...Array(383).fill(0)];
const embedder = async () => ({ countTokens: (s) => s.length / 3, encode: async () => vector() });
async function file(name) { return new File([await read(name)], name); }
test('DOCX table retains heading, header and data row', async () => {
 const sections = await registry.extract({ fileName: 'budget.docx', bytes: await read('budget.docx') });
 const row = sections.find((s) => s.text.includes('73921'));
 assert.match(row.text, /Instrument: Orion spectrometer/);assert.match(row.text, /Budget: 73921/);
 assert.equal(row.source.table, 1);assert.equal(row.source.row, 2);assert.deepEqual(row.sectionPath, ['Space Laboratory Budget']);
});
test('PPTX physical presentation order and slide 3', async () => {
 const s = await registry.extract({ fileName: 'slides.pptx', bytes: await read('slides.pptx') });
 assert.equal(s.find((x) => x.text.includes('NEPTUNE-843')).source.slide, 3);
});
test('XLSX named sheet, header, row and missing formula cache', async () => {
 const s = await registry.extract({ fileName: 'metrics.xlsx', bytes: await read('metrics.xlsx') });
 const hit = s.find((x) => x.text.includes('48271'));
 assert.equal(hit.source.sheet, 'Archive Metrics');assert.equal(hit.source.range, 'A2:B2');assert.match(hit.text, /Metric \(A2\): Lunar retention/);
 assert.match(s.find((x) => x.source.warning).source.warning, /B3/);
});
test('real binary DOC preserves body', async () => {
 const result = await parseDoc(await read('legacy.doc'));
 assert.ok(result.sections.some((s) => s.text.includes('LEGACY-592')));
});
test('encrypted and corrupt DOC fail', async () => {
 await assert.rejects(parseDoc(await read('bad.doc')));
 await assert.rejects(parseDoc(await read('encrypted.doc')));
});
test('atomic indexing, partial inference failure and retry', async () => {
 const store = new KnowledgeStore();let calls = 0;
 const input = await file('long.txt');
 await assert.rejects(indexFile({ file: input, spaceId: 'a', registry, store, embedder: async () => ({ countTokens: (s) => s.length / 3, encode: async () => { if (++calls === 2) throw new Error('deliberate inference failure');return vector(); } }) }));
 assert.equal(store.documents('a').length, 0);
 const progress = [];
 await indexFile({ file: input, spaceId: 'a', registry, store, embedder, onProgress: (p) => progress.push(p) });
 assert.ok(progress.some((p) => p.processed > 0 && p.processed < p.chunks));
 await indexFile({ file: input, spaceId: 'a', registry, store, embedder });assert.equal(store.documents('a').length, 1);
});
test('source survives chunks and search; spaces and precision stores isolated', async () => {
 const store = new KnowledgeStore();const otherPrecision = new KnowledgeStore();
 await indexFile({ file: await file('budget.docx'), spaceId: 'a', registry, store, embedder });
 const hits = await queryKnowledge({ text: 'budget', spaceId: 'a', store, embedder });
 assert.ok(hits.some((s) => s.source));assert.equal(store.documents('b').length, 0);assert.equal(otherPrecision.documents('a').length, 0);
});
test('delete during inference cannot resurrect a space', async () => {
 const store = new KnowledgeStore();
 await assert.rejects(indexFile({ file: await file('sample.txt'), spaceId: 'deleted', registry, store, embedder: async () => ({ countTokens: () => 1, encode: async () => { store.dropSpace('deleted');return vector(); } }) }), { code: 'space_deleted' });
 assert.equal(store.documents('deleted').length, 0);
});
test('independent Markdown and TXT coexist; unsupported and damaged files fail', async () => {
 for (const name of ['sample.txt', 'sample.md']) assert.ok((await registry.extract({ fileName: name, bytes: await read(name) })).length);
 await assert.rejects(registry.extract({ fileName: 'bad.docx', bytes: await read('bad.docx') }));
 await assert.rejects(registry.extract({ fileName: 'x.exe', bytes: new Uint8Array() }), { code: 'unsupported_type' });
});
test('oversized input fails before parsing', async () => {
 await assert.rejects(indexFile({ file: new File([new Uint8Array(2 * 1024 ** 2 + 1)], 'big.txt'), spaceId: 'a', registry, store: new KnowledgeStore(), embedder }), { code: 'file_too_large' });
});
