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
const model = target + '/models/multilingual-e5-small';
await mkdir(model + '/onnx', { recursive: true });
for (const name of ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'README.md', 'upstream-manifest.json']) {
  await copyFile('model/multilingual-e5-small/' + name, model + '/' + name);
}
for (const { file } of modelConfig.weights) {
  await copyFile(`model/${modelConfig.id}/onnx/${file}`, `${model}/onnx/${file}`);
}
await mkdir(target + '/scripts', { recursive: true });
await copyFile('scripts/serve.mjs', target + '/scripts/serve.mjs');
await build({ input: 'scripts/doc-service.mjs', platform: 'node', output: { file: target + '/scripts/doc-service.cjs', format: 'cjs' } });
const server = await readFile(target + '/scripts/serve.mjs', 'utf8');
await writeFile(target + '/scripts/serve.mjs', server.replace("'./doc-service.mjs'", "'./doc-service.cjs'"));
await cp('examples', target + '/examples', { recursive: true });
await cp('THIRD_PARTY', target + '/THIRD_PARTY', { recursive: true });
await copyFile('LICENSE', target + '/LICENSE');
await copyFile('THIRD_PARTY_NOTICES.md', target + '/THIRD_PARTY_NOTICES.md');
await writeFile(target + '/start.cmd', '@echo off\r\ncd /d "%~dp0"\r\nnode scripts/serve.mjs\r\npause\r\n');
await writeFile(target + '/README.txt', 'SeekNote 0.1.0\nRequires Node.js 22.12+ (tested on 24.18.0).\nRun: node scripts/serve.mjs\nOpen http://127.0.0.1:5173/\nNo npm install or internet connection is required for this distribution.\nTo change port: set PORT=5174 (Windows cmd), then run the command above.\nImport examples/*.txt and examples/04-vue-computed.md in the UI.\nDocuments and index clear on reload; model cache remains local.\n');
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
