import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPlugin, pluginFile } from './plugin-root.mjs';

const { openDocumentIndex } = await loadPlugin('index.js');
const { loadNodeRegistry } = await loadPlugin('src/registry.js');

const fixture = (name) => readFile(new URL('./fixtures/' + name, import.meta.url));
const manifest = pluginFile('extensions/extensions.json');

test('Standalone parsers preserve the PDF page, Word paragraph, slide and worksheet range', async () => {
  const { registry, failures } = await loadNodeRegistry(fileURLToPath(manifest));
  assert.deepEqual(failures, []);
  const expected = [
    ['two-pages.pdf', 'pdf', 'page'],
    ['legacy.doc', 'doc', 'paragraph'],
    ['budget.docx', 'docx', 'paragraph'],
    ['slides.pptx', 'pptx', 'slide'],
    ['metrics.xlsx', 'xlsx', 'range'],
  ];
  for (const [fileName, kind, field] of expected) {
    const sections = await registry.extract({ fileName, bytes: await fixture(fileName) });
    assert.ok(sections.some(({ source }) => source?.kind === kind && source[field]));
  }
  const pages = await registry.extract({ fileName: 'two-pages.pdf', bytes: await fixture('two-pages.pdf') });
  assert.ok(pages.some(({ text, source }) => text.includes('ORBIT-729') && source.page === 2));
});

test('Standalone Notebook import preserves headings, outputs and cell sources', async () => {
  const { registry } = await loadNodeRegistry(null);
  assert.ok(registry.supports('lesson.ipynb'));
  const bytes = Buffer.from(JSON.stringify({
    nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { language: 'python' } },
    cells: [
      { cell_type: 'markdown', source: '# PCA\nChoose two components.' },
      { cell_type: 'code', source: 'print("Variance: 0.92")', outputs: [
        { output_type: 'stream', name: 'stdout', text: 'Variance: 0.92\n' },
      ] },
    ],
  }));
  const sections = await registry.extract({ fileName: 'lesson.ipynb', bytes });
  assert.deepEqual(sections.map(({ sectionPath, source }) => ({ sectionPath, source })), [
    { sectionPath: ['PCA'], source: { kind: 'ipynb', cell: 1 } },
    { sectionPath: ['PCA'], source: { kind: 'code', language: 'python', cell: 2, line: 1, endLine: 1 } },
    { sectionPath: ['PCA'], source: { kind: 'ipynb', cell: 2, output: true } },
  ]);
  assert.equal(sections[2].text, 'Variance: 0.92');
});

test('Standalone Markdown Connector is registered only when enabled', async () => {
  const markdown = await fixture('sample.md');
  const { registry } = await loadNodeRegistry(fileURLToPath(manifest));
  const sections = await registry.extract({ fileName: 'sample.md', bytes: markdown });
  assert.ok(sections.some(({ sectionPath }) => sectionPath.length > 0));

  const builtin = await loadNodeRegistry(null);
  await assert.rejects(builtin.registry.extract({ fileName: 'sample.md', bytes: markdown }), {
    code: 'unsupported_type',
  });
  assert.equal((await builtin.registry.extract({
    fileName: 'sample.txt', bytes: await fixture('sample.txt'),
  })).length, 1);
});

test('Extension load failures leave built-in parsers usable', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'seeknote-connector-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const manifestPath = join(directory, 'extensions.json');
  await writeFile(manifestPath, JSON.stringify([
    { id: 'missing', apiVersion: 1, enabled: true, entry: './missing.js' },
  ]));
  const { registry, failures } = await loadNodeRegistry(manifestPath);
  assert.equal(failures[0].id, 'missing');
  assert.ok(registry.supports('sample.txt'));
});

test('The public API validates scope, unsupported format, invalid PDF and empty indexes', async (t) => {
  const index = await openDocumentIndex({ databasePath: ':memory:' });
  t.after(() => index.close());
  assert.deepEqual(await index.searchDocuments({ spaceId: 'empty', query: 'rules' }), []);
  await assert.rejects(index.searchDocuments({ spaceId: '', query: 'rules' }), { code: 'invalid_space' });
  await assert.rejects(index.importDocument({
    spaceId: 'demo', fileName: 'old.xls', bytes: new Uint8Array([0]),
  }), { code: 'unsupported_type' });
  await assert.rejects(index.importDocument({
    spaceId: 'demo', fileName: 'not.pdf', bytes: new Uint8Array([0]),
  }), { code: 'parse_failed' });
  await assert.rejects(index.importDocument({
    spaceId: 'demo', fileName: 'scan.pdf', bytes: await fixture('scan.pdf'),
  }), { code: 'ocr_required' });
});
