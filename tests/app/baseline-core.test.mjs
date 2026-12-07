import test from 'node:test';
import assert from 'node:assert/strict';
import markdown from '../../extensions/markdown/index.js';
import { ConnectorRegistry, loadRegistry } from '../../src/core/registry.js';
import { chunkText } from '../../src/core/chunking.js';
import { KnowledgeStore, indexFile, queryKnowledge, normalizeVector } from '../../src/core/knowledge.js';

const vec = (at = 0) => Array.from({ length: 384 }, (_, i) => i === at ? 1 : 0);
const file = (name, text) => new File([text], name);
const fake = async () => ({ countTokens: (s) => s.length, encode: async () => vec() });
const registered = () => { const registry = new ConnectorRegistry(); registry.register(markdown); return registry; };

test('zero overlap preserves every input character and the final block', () => {
  const input = 'A'.repeat(2352) + 'B'.repeat(48) + 'C'.repeat(200);
  const parts = chunkText(input, { maxChars: 2400, overlapChars: 0, maxTokens: 9999 });
  assert.deepEqual(parts.map((p) => p.text.length), [2400, 200]);
  assert.equal(parts.map((p) => p.text).join(''), input);
});
test('token-aware split reserves prefix space and preserves Unicode text', () => {
  const input = '😀中文abc\n'.repeat(100);
  const countTokens = (s) => [...s].length * 2 + 5;
  const parts = chunkText(input, { countTokens, maxTokens: 55 });
  assert.equal(parts.map((p) => p.text).join(''), input);
  assert.ok(parts.every((p) => countTokens(p.text) <= 55));
  assert.throws(() => chunkText(input, { maxChars: 4, overlapChars: 4 }));
});
test('Markdown preserves hierarchy, strips anchors, and ignores fenced headings', async () => {
  const result = await markdown.extract({ bytes: new TextEncoder().encode('# 实验 {#lab}\n## 方法 {#method}\n每组 20 人。\n```js\n# 不是标题\n```\n### 结果\n有效。') });
  assert.deepEqual(result.sections[0].sectionPath, ['实验', '方法']);
  assert.match(result.sections[0].text, /# 不是标题/);
  assert.deepEqual(result.sections[1].sectionPath, ['实验', '方法', '结果']);
});
test('blank TXT, heading-only Markdown and invalid UTF-8 fail explicitly', async () => {
  const registry = registered();
  await assert.rejects(registry.extract({ fileName: 'empty.txt', bytes: new TextEncoder().encode(' \n') }), { code: 'empty_document' });
  await assert.rejects(registry.extract({ fileName: 'empty.md', bytes: new TextEncoder().encode('# 只有标题') }), { code: 'empty_document' });
  await assert.rejects(registry.extract({ fileName: 'bad.txt', bytes: new Uint8Array([255]) }), { code: 'parse_failed' });
});
test('standalone extension enable/disable does not change host or TXT behavior', async () => {
  const manifest = [{ id: 'markdown', apiVersion: 1, enabled: false, entry: './markdown/index.js' }];
  const disabled = await loadRegistry({ manifest, loadModule: async () => ({ default: markdown }) });
  assert.deepEqual(disabled.registry.extensions(), new ConnectorRegistry().extensions());
  await assert.rejects(disabled.registry.extract({ fileName: 'note.md', bytes: new Uint8Array() }), { code: 'unsupported_type' });
  const enabled = await loadRegistry({ manifest: manifest.map((m) => ({ ...m, enabled: true })), loadModule: async () => ({ default: markdown }) });
  assert.deepEqual((await enabled.registry.extract({ fileName: 'note.md', bytes: new TextEncoder().encode('# 章节\n内容') }))[0], { sectionPath: ['章节'], text: '内容' });
  assert.equal((await disabled.registry.extract({ fileName: 'note.txt', bytes: new TextEncoder().encode('TXT remains usable') }))[0].text, 'TXT remains usable');
});
test('version mismatch, missing module and suffix conflict isolate failed plugins', async () => {
  for (const loadModule of [async () => ({ default: { ...markdown, apiVersion: 2 } }), async () => { throw new Error('404'); }, async () => ({ default: { ...markdown, extensions: ['.txt'] } })]) {
    const result = await loadRegistry({ manifest: [{ id: 'markdown', apiVersion: 1, enabled: true, entry: './markdown/index.js' }], loadModule });
    assert.equal(result.failures.length, 1);
    assert.deepEqual(result.registry.extensions(), new ConnectorRegistry().extensions());
  }
});
test('remote module URL is rejected without importing it', async () => {
  let called = false;
  const result = await loadRegistry({ manifest: [{ id: 'evil', enabled: true, entry: 'https://example.org/module.js' }], loadModule: async () => { called = true; } });
  assert.equal(called, false); assert.equal(result.failures.length, 1);
});
test('parser throws or returns malformed sections without damaging TXT', async () => {
  const registry = new ConnectorRegistry();
  registry.register({ id: 'bad', apiVersion: 1, extensions: ['.bad'], extract: async () => { throw new Error('broken'); } });
  registry.register({ id: 'invalid', apiVersion: 1, extensions: ['.invalid'], extract: async () => ({ sections: [{}] }) });
  for (const fileName of ['x.bad', 'x.invalid']) await assert.rejects(registry.extract({ fileName, bytes: new Uint8Array() }), { code: 'parse_failed' });
  assert.equal((await registry.extract({ fileName: 'x.txt', bytes: new TextEncoder().encode('hello') }))[0].text, 'hello');
});
test('atomic import, retry deduplication and exact source roundtrip', async () => {
  const store = new KnowledgeStore();
  const input = file('note.md', '# 实验\n## 方法\n每组 20 人。');
  const params = { file: input, spaceId: 'A', registry: registered(), embedder: fake, store };
  await indexFile(params); await indexFile(params);
  assert.equal(store.documents('A').length, 1);
  const hits = await queryKnowledge({ text: '人数', spaceId: 'A', store, embedder: fake });
  assert.equal(hits[0].text, '每组 20 人。');
  assert.deepEqual(hits[0].sectionPath, ['实验', '方法']);
  assert.equal(hits[0].fileName, 'note.md'); assert.equal(hits[0].spaceId, 'A');
});
test('failed late embedding never commits a partial document and can retry', async () => {
  const store = new KnowledgeStore(); let calls = 0;
  const params = { file: file('long.txt', 'a'.repeat(2000)), spaceId: 'A', registry: registered(), store };
  await assert.rejects(indexFile({ ...params, embedder: async () => ({ countTokens: (s) => s.length, encode: async () => { if (++calls === 2) throw new Error('model unavailable'); return vec(); } }) }));
  assert.equal(store.documents('A').length, 0);
  await indexFile({ ...params, embedder: fake });
  assert.equal(store.documents('A').length, 1);
});
test('in-flight task retains its origin space and deleted space cannot resurrect', async () => {
  const store = new KnowledgeStore(); let resume;
  const blocked = new Promise((resolve) => { resume = resolve; });
  const params = { file: file('same.txt', 'A正文'), spaceId: 'A', registry: registered(), store, embedder: async () => { await blocked; return (await fake()); } };
  const running = indexFile(params);
  await indexFile({ ...params, file: file('same.txt', 'B正文'), spaceId: 'B', embedder: fake });
  resume(); await running;
  assert.equal(store.documents('A')[0].chunks[0].text, 'A正文');
  assert.equal(store.documents('B')[0].chunks[0].text, 'B正文');
  store.dropSpace('A');
  await assert.rejects(indexFile({ ...params, embedder: fake }), { code: 'space_deleted' });
  assert.equal(store.documents('A').length, 0);
});
test('fixed-vector ranking and space isolation use cosine similarity', () => {
  const store = new KnowledgeStore();
  const mk = (id, at) => ({ id, chunks: [{ chunkId: id, text: id, embedding: vec(at) }] });
  store.commit('A', mk('unrelated', 1)); store.commit('A', mk('target', 0)); store.commit('B', mk('other-space', 0));
  assert.deepEqual(store.search('A', vec()).map((hit) => hit.text), ['target', 'unrelated']);
  store.removeDocument('A', 'target'); assert.equal(store.documents('A').length, 1);
  assert.throws(() => normalizeVector([1]), { code: 'invalid_embedding' });
  assert.throws(() => normalizeVector(Array(384).fill(0)), { code: 'invalid_embedding' });
});
test('empty index skips inference; invalid query and oversized file fail', async () => {
  const store = new KnowledgeStore();
  const embedder = async () => { throw new Error('must not load'); };
  assert.deepEqual(await queryKnowledge({ text: 'test', spaceId: 'A', store, embedder }), []);
  await assert.rejects(queryKnowledge({ text: ' ', spaceId: 'A', store, embedder }), { code: 'empty_query' });
  await assert.rejects(queryKnowledge({ text: 'a'.repeat(1001), spaceId: 'A', store, embedder }), { code: 'query_too_long' });
  await assert.rejects(indexFile({ file: file('big.txt', 'x'.repeat(2097153)), spaceId: 'A', store, registry: registered(), embedder }), { code: 'file_too_large' });
});

test('progress reports actual chunks and saves none until the entire document succeeds', async () => {
  const store = new KnowledgeStore();
  const progress = [];
  await indexFile({ file: file('progress.txt', 'a'.repeat(1100)), spaceId: 'A', registry: registered(), store,
    embedder: fake, onProgress: (event) => {
      progress.push(event);
      if (event.saved === 0) assert.equal(store.documents('A').length, 0);
    } });
  assert.ok(progress[0].chunks > 1);
  assert.equal(progress[0].processed, 0);
  const completed = progress.at(-1);
  assert.equal(completed.processed, completed.chunks);
  assert.equal(completed.saved, completed.chunks);
  assert.equal(store.documents('A').length, 1);
  assert.deepEqual(progress.filter((event) => !event.saved).map((event) => event.processed),
    Array.from({ length: completed.chunks + 1 }, (_, index) => index));
});
