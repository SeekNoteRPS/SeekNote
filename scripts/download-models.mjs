// Downloads the gte-multilingual ONNX weights (onnx-community exports of Alibaba-NLP models)
// into ./model/<name>/ for local serving. Resumable: files with the expected size are skipped;
// partial downloads go to *.part and are renamed only when complete.
//   node scripts/download-models.mjs [--precisions=int8,fp16,fp32] [--models=embedding,reranker]
import { createWriteStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const MODELS = {
  embedding: { repo: 'onnx-community/gte-multilingual-base', dir: 'gte-multilingual-base' },
  reranker: { repo: 'onnx-community/gte-multilingual-reranker-base', dir: 'gte-multilingual-reranker-base' },
};
const WEIGHTS = { fp32: 'onnx/model.onnx', fp16: 'onnx/model_fp16.onnx', int8: 'onnx/model_int8.onnx' };
const SHARED = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'README.md'];
const arg = (name, fallback) => (process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback).split(',');
const precisions = arg('precisions', 'int8,fp16,fp32');
const models = arg('models', 'embedding,reranker');

async function sizeOf(path) { try { return (await stat(path)).size; } catch { return -1; } }

async function fetchFile(repo, path, target) {
  const url = `https://huggingface.co/${repo}/resolve/main/${path}`;
  const head = await fetch(url, { method: 'HEAD', redirect: 'follow' });
  if (!head.ok) throw new Error(`HTTP ${head.status} ${url}`);
  const expected = Number(head.headers.get('content-length')) || -1;
  if (expected > 0 && await sizeOf(target) === expected) { console.log('cached ', path); return; }
  await mkdir(dirname(target), { recursive: true });
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} ${url}`);
  const total = Number(response.headers.get('content-length')) || expected;
  let received = 0; let last = 0;
  const body = Readable.fromWeb(response.body);
  body.on('data', (part) => {
    received += part.length;
    if (total > 0 && Date.now() - last > 5000) { last = Date.now(); console.log(`  ${path} ${(received / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} MB`); }
  });
  await pipeline(body, createWriteStream(target + '.part'));
  if (total > 0 && await sizeOf(target + '.part') !== total) throw new Error(`Incomplete download: ${path}`);
  await rename(target + '.part', target);
  console.log('saved  ', path, `${(received / 1e6).toFixed(1)} MB`);
}

for (const key of models) {
  const model = MODELS[key];
  if (!model) throw new Error(`Unknown model: ${key}`);
  const root = resolve('model', model.dir);
  for (const path of [...SHARED, ...precisions.map((p) => WEIGHTS[p])]) await fetchFile(model.repo, path, resolve(root, path));
}
console.log('Models ready in ./model');
