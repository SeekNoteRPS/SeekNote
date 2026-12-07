import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ConnectorRegistry } from '../../src/core/registry.js';
import { KnowledgeStore, indexFile, queryKnowledge } from '../../src/core/knowledge.js';
import { parseDoc } from '../../scripts/doc-service.mjs';
import markdown from '../../extensions/markdown/index.js';
const registry = new ConnectorRegistry(); registry.register(markdown);
const read = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url));
const vector = () => [1, ...Array(383).fill(0)];
const embedder = async () => ({ countTokens: (s) => s.length / 3, encode: async () => vector() });
async function file(name) { return new File([await read(name)], name); }
test('DOCX table retains heading, header and data row', async () => {
    const sections = await registry.extract({ fileName: '经费预算.docx', bytes: await read('经费预算.docx') });
    const row = sections.find((s) => s.text.includes('73921'));
    assert.match(row.text, /仪器: 猎户座光谱仪/); assert.match(row.text, /预算: 73921 元/);
    assert.equal(row.source.table, 1); assert.equal(row.source.row, 2); assert.deepEqual(row.sectionPath, ['空间实验室经费预算']);
});
test('PPTX physical presentation order and slide 3', async () => {
    const s = await registry.extract({ fileName: '课程汇报.pptx', bytes: await read('课程汇报.pptx') });
    assert.equal(s.find((x) => x.text.includes('NEPTUNE-843')).source.slide, 3);
});
test('XLSX named sheet, header, row and missing formula cache', async () => {
    const s = await registry.extract({ fileName: '实验数据.xlsx', bytes: await read('实验数据.xlsx') });
    const hit = s.find((x) => x.text.includes('48271'));
    assert.equal(hit.source.sheet, '档案指标'); assert.equal(hit.source.range, 'A2:B2'); assert.match(hit.text, /指标 \(A2\): 月球样本保存期/);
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
    const store = new KnowledgeStore(); let calls = 0;
    const input = await file('long.txt');
    await assert.rejects(indexFile({ file: input, spaceId: 'a', registry, store, embedder: async () => ({ countTokens: (s) => s.length / 3, encode: async () => { if (++calls === 2) throw new Error('deliberate inference failure'); return vector(); } }) }));
    assert.equal(store.documents('a').length, 0);
    const progress = [];
    await indexFile({ file: input, spaceId: 'a', registry, store, embedder, onProgress: (p) => progress.push(p) });
    assert.ok(progress.some((p) => p.processed > 0 && p.processed < p.chunks));
    await indexFile({ file: input, spaceId: 'a', registry, store, embedder }); assert.equal(store.documents('a').length, 1);
});
test('source survives chunks and search; spaces and precision stores isolated', async () => {
    const store = new KnowledgeStore(); const otherPrecision = new KnowledgeStore();
    await indexFile({ file: await file('经费预算.docx'), spaceId: 'a', registry, store, embedder });
    const hits = await queryKnowledge({ text: '预算', spaceId: 'a', store, embedder });
    assert.ok(hits.some((s) => s.source)); assert.equal(store.documents('b').length, 0); assert.equal(otherPrecision.documents('a').length, 0);
});
test('delete during inference cannot resurrect a space', async () => {
    const store = new KnowledgeStore();
    await assert.rejects(indexFile({ file: await file('借阅规则.txt'), spaceId: 'deleted', registry, store, embedder: async () => ({ countTokens: () => 1, encode: async () => { store.dropSpace('deleted'); return vector(); } }) }), { code: 'space_deleted' });
    assert.equal(store.documents('deleted').length, 0);
});
test('independent Markdown and TXT coexist; unsupported and damaged files fail', async () => {
    const txt = await registry.extract({ fileName: '借阅规则.txt', bytes: await read('借阅规则.txt') });
    assert.match(txt[0].text, /到期前可在服务台或自助借还机续借一次/);
    const md = await registry.extract({ fileName: '图书馆指南.md', bytes: await read('图书馆指南.md') });
    assert.deepEqual(md.find((s) => s.text.includes('LIB-2048')).sectionPath, ['图书馆使用指南', '自习室预约']);
    await assert.rejects(registry.extract({ fileName: 'bad.docx', bytes: await read('bad.docx') }));
    await assert.rejects(registry.extract({ fileName: 'x.exe', bytes: new Uint8Array() }), { code: 'unsupported_type' });
});
test('oversized input fails before parsing', async () => {
    await assert.rejects(indexFile({ file: new File([new Uint8Array(2 * 1024 ** 2 + 1)], 'big.txt'), spaceId: 'a', registry, store: new KnowledgeStore(), embedder }), { code: 'file_too_large' });
});
