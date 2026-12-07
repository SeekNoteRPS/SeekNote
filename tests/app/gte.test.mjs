import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { probeDevice, routePrecision, deviceFor } from '../../src/core/device.js';
import { matryoshka, dot, toBlob, fromBlob } from '../../src/core/vectors.js';
import { modelConfig } from '../../src/config/model.js';
import { toUnits } from '../../src/core/structure.js';
import { buildHierarchy, LIMITS } from '../../src/core/hierarchy.js';
import { ConnectorRegistry } from '../../src/core/registry.js';
import markdown from '../../extensions/markdown/index.js';

// Whitespace/CJK-char token estimate, close enough to exercise the size rules.
const countTokens = (text) => (text.match(/[\u3000-\u9fff]|[^\s\u3000-\u9fff]+/g) ?? []).length;
const fakeGpu = (adapter) => ({ requestAdapter: async () => adapter });

test('routing: WebGPU with shader-f16 → FP16, otherwise INT8; manual FP16 without GPU falls back', async () => {
  assert.equal((await probeDevice({ gpu: undefined })).backend, 'wasm');
  assert.equal((await probeDevice({ gpu: fakeGpu(null) })).reason, 'no_adapter');
  assert.equal((await probeDevice({ gpu: fakeGpu({ features: new Set() }) })).reason, 'no_shader_f16');
  const gpu = await probeDevice({ gpu: fakeGpu({ features: new Set(['shader-f16']) }) });
  assert.equal(gpu.backend, 'webgpu');
  assert.equal((await probeDevice({ gpu: { requestAdapter: () => new Promise(() => { }) }, timeout: 10 })).reason, 'timeout');
  assert.deepEqual(routePrecision('auto', gpu), { precision: 'FP16', fallback: null });
  assert.deepEqual(routePrecision('auto', { backend: 'wasm' }), { precision: 'INT8', fallback: null });
  assert.deepEqual(routePrecision('FP16', { backend: 'wasm' }), { precision: 'INT8', fallback: 'fp16_needs_gpu' });
  assert.deepEqual(routePrecision('INT8', gpu), { precision: 'INT8', fallback: null });
  assert.equal(deviceFor('FP16'), 'webgpu'); assert.equal(deviceFor('INT8'), 'wasm');
});

test('vectors: all 768 dimensions kept and L2-normalized (truncation optional); NaN is rejected', () => {
  assert.equal(modelConfig.dimensions, 768);
  const raw = Float32Array.from({ length: 768 }, (_, i) => (i < 384 ? 2 : 100));
  const full = matryoshka(raw);
  assert.equal(full.length, 768);
  assert.ok(Math.abs(dot(full, full) - 1) < 1e-6, 'unit length');
  const cut = matryoshka(raw, 384);
  assert.equal(cut.length, 384);
  assert.ok(Math.abs(cut[0] - 1 / Math.sqrt(384)) < 1e-6);
  assert.throws(() => matryoshka(Float32Array.from({ length: 768 }, (_, i) => (i === 5 ? NaN : 1))), { code: 'invalid_embedding' });
  assert.deepEqual(Array.from(fromBlob(toBlob(full))), Array.from(full));
  assert.equal(toBlob(full).byteLength, 768 * 4);
});

test('structure: tables, code and formulas become atomic units; DOCX rows merge into one Markdown table', async () => {
  const units = toUnits([
    { sectionPath: ['A'], text: 'Intro paragraph.\n\n```js\nconst a = 1;\n\nconst b = 2;\n```\n\n$$\nE = mc^2\n$$\n\n| x | y |\n| - | - |\n| 1 | 2 |\n\nOutro.' },
  ]);
  assert.deepEqual(units.map((u) => [u.kind, u.atomic]), [['text', false], ['code', true], ['formula', true], ['table', true], ['text', false]]);
  assert.match(units[1].text, /const b = 2;/, 'code block kept whole across its blank line');
  const registry = new ConnectorRegistry();
  const sections = await registry.extract({ fileName: '经费预算.docx', bytes: await readFile(new URL('./fixtures/经费预算.docx', import.meta.url)) });
  const table = toUnits(sections).find((u) => u.kind === 'table');
  assert.equal(table.text.split('\n')[0], '| 仪器 | 预算 |');
  assert.match(table.text, /\| 猎户座光谱仪 \| 73921 元 \|/);
  assert.deepEqual(table.source.rows, [1, 2]);
});

test('hierarchy: parents follow heading groups within 1024 tokens; children 200–256 with 30-token overlap', () => {
  const sentence = (n) => Array.from({ length: 20 }, (_, i) => `w${n}x${i}`).join(' ') + '.';
  const long = Array.from({ length: 120 }, (_, i) => sentence(i)).join(' ');
  const units = toUnits([
    { sectionPath: ['Chapter 1', 'Part A'], text: long },
    { sectionPath: ['Chapter 1', 'Part B'], text: 'Short part B. It refers to the plan above.' },
    { sectionPath: ['Chapter 2'], text: '| k | v |\n| - | - |\n| a | 1 |' },
  ]);
  const { parents, children } = buildHierarchy({ fileName: 'doc.md', units, countTokens });
  assert.ok(parents.every((p) => p.tokens <= LIMITS.parentMax), 'parent size');
  assert.ok(parents.length >= 3 && parents.filter((p) => p.sectionPath[1] === 'Part A').length >= 2, 'long section split into several parents');
  assert.ok(!parents.some((p) => p.sectionPath[1] === 'Part A' && p.content.includes('Short part B')), 'never across a heading boundary');
  const partA = children.filter((c) => c.sectionPath[1] === 'Part A');
  assert.ok(partA.every((c) => c.tokens <= LIMITS.childMax + LIMITS.overlap), 'child max');
  const notTail = partA.filter((c, i) => partA[i + 1]?.parentId === c.parentId);
  assert.ok(notTail.length > 0 && notTail.every((c) => c.tokens >= LIMITS.childMin), 'child min, except the last child of each parent');
  // The next child of the same parent starts with the previous child's last sentence.
  const shared = partA.slice(1).filter((c, i) => c.parentId === partA[i].parentId && partA[i].clean.endsWith(c.clean.split('. ')[0] + '.'));
  assert.ok(shared.length > 0, 'adjacent children overlap');
  const b = children.find((c) => c.sectionPath[1] === 'Part B');
  assert.equal(b.indexed, '[doc.md → Chapter 1 → Part B] Short part B. It refers to the plan above.');
  assert.equal(b.clean, 'Short part B. It refers to the plan above.');
  const table = children.find((c) => c.atomic);
  assert.match(table.clean, /^\| k \| v \|/);
  assert.equal(children.filter((c) => c.parentId === table.parentId).length, 1, 'atomic table is one child');
});

test('hierarchy: PDF children keep their page and the union of their paragraph boxes', () => {
  const units = toUnits([
    { sectionPath: ['Report'], text: 'First paragraph on page two.', source: { kind: 'pdf', page: 2, bbox: [0.1, 0.2, 0.5, 0.25] } },
    { sectionPath: ['Report'], text: 'Second paragraph on page two.', source: { kind: 'pdf', page: 2, bbox: [0.1, 0.3, 0.6, 0.35] } },
  ]);
  const { children } = buildHierarchy({ fileName: 'r.pdf', units, countTokens });
  assert.equal(children.length, 1);
  assert.equal(children[0].source.page, 2);
  assert.deepEqual(children[0].source.bbox, [0.1, 0.2, 0.6, 0.35]);
  assert.equal(children[0].source.boxes.length, 2);
});

test('hierarchy: Markdown fixture and CJK text produce breadcrumbs and non-empty children', async () => {
  const registry = new ConnectorRegistry(); registry.register(markdown);
  const sections = await registry.extract({ fileName: 'sample.md', bytes: await readFile(new URL('./fixtures/sample.md', import.meta.url)) });
  const { children } = buildHierarchy({ fileName: 'sample.md', units: toUnits(sections), countTokens });
  assert.equal(children[0].indexed, '[sample.md → Nebula Rules] The markdown archive key is MARKDOWN-618.');
  const cjk = buildHierarchy({ fileName: '说明.txt', units: toUnits([{ sectionPath: ['方案'], text: '该方案的预算是七万。上述指标已经确认。' }]), countTokens });
  assert.equal(cjk.children[0].clean, '该方案的预算是七万。上述指标已经确认。');
});

test('code files: line-ranged atomic blocks; viewer helpers split highlighted lines and find hits', async () => {
  const { extractCode } = await import('../../src/core/documentConnectors.js');
  const { splitHtmlLines, hitLines } = await import('../../src/lib/codeLines.js');
  const source = Array.from({ length: 95 }, (_, i) => (i % 30 === 29 ? '' : `const v${i} = ${i};`)).join('\n');
  const { sections } = extractCode('demo.ts', new TextEncoder().encode(source));
  assert.equal(sections[0].source.language, 'typescript');
  assert.equal(sections[0].source.line, 1);
  for (let i = 1; i < sections.length; i++) assert.equal(sections[i].source.line, sections[i - 1].source.endLine + 1, 'blocks are contiguous');
  assert.ok(sections.every((s) => s.source.endLine - s.source.line < 40));
  const units = toUnits(sections);
  assert.ok(units.every((u) => u.kind === 'code' && u.atomic));
  assert.deepEqual(splitHtmlLines('<span class="a">x\ny</span>\nz'), ['<span class="a">x</span>', '<span class="a">y</span>', 'z']);
  const lines = ['# Title', 'The markdown archive key is MARKDOWN-618.', 'tail'];
  assert.deepEqual([...hitLines(lines, [{ clean: 'The markdown archive key is MARKDOWN-618.' }])], [2]);
  assert.deepEqual([...hitLines(lines, [{ source: { kind: 'code', line: 1, endLine: 2 } }])], [1, 2]);
});
