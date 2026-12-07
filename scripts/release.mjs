import { cp, mkdir, readFile, writeFile, readdir, copyFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { modelConfig } from '../src/config/model.js';
import { build } from 'rolldown';
const target = resolve('release-build/SeekNote-0.1.0');
if (!target.startsWith(resolve('release-build') + sep)) throw new Error('Invalid release output path');
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await cp('dist', target, { recursive: true });
// Both gte models, FP16 and INT8 weights only (see modelConfig.weights).
for (const id of [modelConfig.embedding.id, modelConfig.reranker.id]) {
  const model = `${target}/models/${id}`;
  await mkdir(model + '/onnx', { recursive: true });
  for (const name of ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'README.md']) {
    await copyFile(`model/${id}/${name}`, `${model}/${name}`);
  }
  for (const { file } of modelConfig.weights) await copyFile(`model/${id}/onnx/${file}`, `${model}/onnx/${file}`);
}
await mkdir(target + '/scripts', { recursive: true });
await copyFile('scripts/serve.mjs', target + '/scripts/serve.mjs');
await build({ input: 'scripts/doc-service.mjs', platform: 'node', output: { file: target + '/scripts/doc-service.cjs', format: 'cjs' } });
// Model download / removal for the release server (bundled with its model list).
await build({ input: 'scripts/model-service.mjs', platform: 'node', output: { file: target + '/scripts/model-service.cjs', format: 'cjs' } });
const server = await readFile(target + '/scripts/serve.mjs', 'utf8');
await writeFile(target + '/scripts/serve.mjs', server.replace("'./doc-service.mjs'", "'./doc-service.cjs'").replace("'./model-service.mjs'", "'./model-service.cjs'"));
// Demo files come from the test fixtures, so each sample has an asserted result.
await mkdir(target + '/examples', { recursive: true });
for (const name of ['借阅规则.txt', '图书馆指南.md', 'two-pages.pdf', '经费预算.docx', 'legacy.doc', '课程汇报.pptx', '实验数据.xlsx', 'notebook.ipynb', 'bad.doc']) {
  await copyFile(`tests/app/fixtures/${name}`, `${target}/examples/${name}`);
}
await cp('THIRD_PARTY', target + '/THIRD_PARTY', { recursive: true });
await copyFile('LICENSE', target + '/LICENSE');
await copyFile('THIRD_PARTY_NOTICES.md', target + '/THIRD_PARTY_NOTICES.md');
await writeFile(target + '/start.cmd', '@echo off\r\ncd /d "%~dp0"\r\nnode scripts/serve.mjs\r\npause\r\n');
await writeFile(target + '/README.txt', 'SeekNote 0.1.0\nRequires Node.js 22.12+ (tested on 24.18.0).\nRun: node scripts/serve.mjs\nOpen http://127.0.0.1:5173/\nNo npm install or internet connection is required for this distribution.\nTo change port: set PORT=5174 (Windows cmd), then run the command above.\nImport the files in examples/ in the UI. bad.doc is damaged on purpose and shows a per-file parse failure.\nThe index is stored in the browser (SQLite on OPFS) and survives reloads; model files are cached locally.\nModels: gte-multilingual-base (embedding) and gte-multilingual-reranker-base, FP16 (WebGPU) and INT8 (CPU).\n');
const hashes = [];
async function walk(dir, prefix = '') {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix + entry.name, path = dir + '/' + entry.name;
    if (entry.isDirectory()) await walk(path, rel + '/');
    else hashes.push(`${createHash('sha256').update(await readFile(path)).digest('hex')}  ${rel}`);
  }
}
await walk(target);
await writeFile(target + '/SHA256SUMS.txt', hashes.sort().join('\n') + '\n');
console.log('Standalone distribution:', target, '\nFiles:', hashes.length);
