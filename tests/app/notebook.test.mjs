import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extractNotebook, readNotebook } from '../../src/core/notebook.js';
import { splitDocument } from '../../src/core/document-pipeline.js';
import { ConnectorRegistry } from '../../src/core/registry.js';
import { categoryOf } from '../../src/lib/categories.js';

const encode = (value) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const fixture = async () => new Uint8Array(await readFile(new URL('./fixtures/notebook.ipynb', import.meta.url)));

test('notebook: Markdown headings become breadcrumbs; code cells are atomic with cell and line; outputs are searchable text', async () => {
  const { sections } = extractNotebook(await fixture());
  const archive = sections.find((s) => s.text.includes('JUPITER-512'));
  assert.deepEqual(archive.sectionPath, ['Saturn Survey']);
  assert.deepEqual(archive.source, { kind: 'ipynb', cell: 1 });
  assert.ok(!archive.text.includes('attachment:') && archive.text.includes('ring photo'), 'images keep their alt text only');
  const calibration = sections.find((s) => s.text.includes('ring sensor') && s.source.kind === 'ipynb' && !s.source.output);
  assert.deepEqual(calibration.sectionPath, ['Saturn Survey', 'Calibration']);
  assert.ok(calibration.text.includes('the manual') && !calibration.text.includes('https://'), 'links keep their text');
  const code = sections.find((s) => s.source.kind === 'code' && s.source.cell === 2);
  assert.deepEqual(code.source, { kind: 'code', language: 'python', cell: 2, line: 1, endLine: 3 });
  assert.deepEqual(code.sectionPath, ['Saturn Survey', 'Calibration']);
  const printed = sections.find((s) => s.source.output && s.source.cell === 2);
  assert.equal(printed.text, 'ring sensor accuracy 0.9375');
  const table = sections.find((s) => s.source.output && s.source.cell === 3);
  assert.ok(table.text.includes('10.7 hours') && !table.text.includes('<'), 'rich HTML output indexed as its plain text');
  const error = sections.find((s) => s.source.output && s.source.cell === 5);
  assert.equal(error.text, 'ZeroDivisionError: division by zero', 'ANSI colour codes removed');
  assert.ok(!sections.some((s) => s.source.cell === 4 && s.source.output), 'a figure alone adds no text');
  const chinese = sections.find((s) => s.text.includes('反照率约为 0.62'));
  assert.deepEqual(chinese.sectionPath, ['Saturn Survey', '结论']);
  assert.ok(!sections.some((s) => s.source.cell === 7), 'empty cells are skipped');
});

test('notebook reader data: outputs normalised, images as base64, attachments resolved, no HTML', async () => {
  const notebook = readNotebook(await fixture());
  assert.equal(notebook.language, 'python');
  assert.equal(notebook.cells.length, 7);
  const [intro, printed, table, figure, error] = notebook.cells;
  assert.equal(intro.attachments['ring.png'].mime, 'image/png');
  assert.equal(printed.count, 3);
  assert.deepEqual(printed.outputs, [{ kind: 'stream', name: 'stdout', text: 'ring sensor accuracy 0.9375\n' }]);
  assert.deepEqual(table.outputs, [{ kind: 'text', text: '   orbit\n0  10.7 hours' }], 'text/plain chosen over text/html');
  assert.equal(figure.outputs[0].kind, 'image');
  assert.match(figure.outputs[0].data, /^iVBORw0KGgo/);
  assert.equal(error.outputs[0].kind, 'error');
  assert.ok(!JSON.stringify(notebook).includes('<table>'), 'no notebook HTML reaches the reader');
});

test('notebook: nbformat 3 (worksheets, input, heading cells) reads the same way', () => {
  const v3 = {
    nbformat: 3, metadata: { language: 'python' },
    worksheets: [{ cells: [
      { cell_type: 'heading', level: 2, source: 'Orbit model' },
      { cell_type: 'code', input: ['period = 29.4\n', 'print(period)'], prompt_number: 7, outputs: [{ output_type: 'stream', stream: 'stdout', text: '29.4\n' }, { output_type: 'pyout', text: ['29.4'], png: 'AAAA' }] },
    ] }],
  };
  const { sections } = extractNotebook(encode(v3));
  assert.deepEqual(sections.map((s) => [s.sectionPath.join('/'), s.source.kind, s.text]), [
    ['Orbit model', 'code', 'period = 29.4\nprint(period)'],
    ['Orbit model', 'ipynb', '29.4'],
  ]);
  const cells = readNotebook(encode(v3)).cells;
  assert.equal(cells[1].count, 7);
  assert.deepEqual(cells[1].outputs.map((o) => o.kind), ['stream', 'image']);
});

test('notebook: broken or empty files fail explicitly; long code cells split; format is registered as code', () => {
  assert.throws(() => extractNotebook(encode('{ not json')), { code: 'parse_failed' });
  assert.throws(() => extractNotebook(encode({ nbformat: 4, metadata: {} })), { code: 'parse_failed' });
  assert.throws(() => extractNotebook(encode({ nbformat: 4, metadata: {}, cells: [{ cell_type: 'code', source: '  ', outputs: [] }] })), { code: 'empty_document' });
  const long = Array.from({ length: 90 }, (_, i) => `value_${i} = ${i}`).join('\n');
  const { sections } = extractNotebook(encode({ nbformat: 4, metadata: {}, cells: [{ cell_type: 'code', source: long, outputs: [] }] }));
  assert.ok(sections.length >= 3 && sections.every((s) => s.source.cell === 1));
  assert.equal(sections[0].source.line, 1);
  assert.equal(sections.at(-1).source.endLine, 90);
  assert.ok(new ConnectorRegistry().list().some((connector) => connector.extensions.includes('.ipynb')));
  assert.equal(categoryOf('实验.ipynb'), 'code');
});

test('notebook: chunks carry breadcrumbs and the cell count reaches the document meta', async () => {
  const { sections } = extractNotebook(await fixture());
  const countTokens = (text) => Math.ceil(text.length / 3);
  const { children, meta } = splitDocument('saturn.ipynb', sections, countTokens);
  assert.equal(meta.format, 'ipynb');
  assert.equal(meta.cells, 6);
  const archive = children.find((child) => child.clean.includes('JUPITER-512'));
  assert.ok(archive.indexed.startsWith('[saturn.ipynb → Saturn Survey]'), archive.indexed);
  assert.ok(children.some((child) => child.atomic && child.source.kind === 'code' && child.source.cell === 2));
});
