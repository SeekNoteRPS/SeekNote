import { readFile, writeFile, mkdir, copyFile, cp, readdir, rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
const plugin = resolve('plugins/seeknote-sdk');
const target = resolve(process.env.SDK_OUTPUT ?? '../../output/SeekNote_接口插件');
if (!target.startsWith(resolve('../../output') + sep)) throw new Error('SDK output must remain inside this workspace output directory');
const internal = plugin + '/src/internals';
for (const name of ['core', 'lib', 'config']) await mkdir(internal + '/' + name, { recursive: true });
for (const name of ['contracts.js', 'registry.js', 'knowledge.js', 'chunking.js', 'documentConnectors.js', 'office.js', 'pdf.js']) await copyFile('src/core/' + name, internal + '/core/' + name);
for (const name of ['suggestions.js', 'modelCache.js']) await copyFile('src/lib/' + name, internal + '/lib/' + name);
await copyFile('src/config/model.js', internal + '/config/model.js');
await copyFile('extensions/markdown/index.js', internal + '/markdown.js');
await copyFile('scripts/doc-service.mjs', plugin + '/server/doc-source.mjs');
let registry = await readFile(internal + '/core/registry.js', 'utf8');
registry = registry.replace('documentConnectors.forEach', "documentConnectors.filter((c) => c.id !== 'doc').forEach");
await writeFile(internal + '/core/registry.js', registry);
let knowledge = await readFile(internal + '/core/knowledge.js', 'utf8');
knowledge = knowledge.replace('queryKnowledge({ text, spaceId, store, embedder, measure', 'queryKnowledge({ text, spaceId, store, embedder, limit = 3, measure').replace('store.search(spaceId, vector);', 'store.search(spaceId, vector, limit);');
await writeFile(internal + '/core/knowledge.js', knowledge);
let pdf = await readFile(internal + '/core/pdf.js', 'utf8');
pdf = pdf.replace("import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';", "const workerName = '../pdf.worker.min.mjs';\nconst workerURL = new URL(workerName, import.meta.url).href;");
await writeFile(internal + '/core/pdf.js', pdf);
const host = JSON.parse(await readFile('package.json', 'utf8'));
const pkg = { name: '@seeknote/local-sdk', version: '1.0.0', type: 'module', description: 'Portable local document parsing and E5 semantic retrieval plugin', license: 'MIT',
  exports: { '.': { types: './index.d.ts', import: './seeknote.js' }, './server': './server/index.mjs' },
  scripts: { build: 'node build.mjs', start: 'node server/start.mjs', test: 'node --test ai-tests/plugin.test.mjs', 'test:host': 'node ai-tests/sdk-host.mjs', 'test:browser': 'node ai-tests/sdk-browser.mjs' }, engines: { node: '>=22.12.0' },
  dependencies: Object.fromEntries(Object.entries(host.dependencies).filter(([name]) => !['react', 'react-dom'].includes(name))),
  devDependencies: { vite: host.devDependencies.vite, '@playwright/test': host.devDependencies['@playwright/test'], rolldown: JSON.parse(await readFile('node_modules/rolldown/package.json', 'utf8')).version },
};
await writeFile(plugin + '/package.json', JSON.stringify(pkg, null, 2) + '\n');
const result = spawnSync(process.execPath, [plugin + '/build.mjs'], { stdio: 'inherit' });
if (result.status) process.exit(result.status);
await mkdir(target, { recursive: true });
// Remove only the previously generated chunk/asset directories within the checked output folder.
for (const name of ['chunks', 'assets']) await rm(target + '/' + name, { recursive: true, force: true });
await cp(plugin + '/dist', target, { recursive: true });
for (const name of ['src', 'server']) await cp(plugin + '/' + name, target + '/' + name, { recursive: true });
for (const name of ['package.json', 'build.mjs', 'index.d.ts', 'example.html', 'README.md', 'API.md', 'plugin.json']) await copyFile(plugin + '/' + name, target + '/' + name);
await copyFile('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', target + '/pdf.worker.min.mjs');
await cp('public/runtime', target + '/runtime', { recursive: true });
await cp('THIRD_PARTY', target + '/THIRD_PARTY', { recursive: true });
await copyFile('THIRD_PARTY_NOTICES.md', target + '/THIRD_PARTY_NOTICES.md');await copyFile('LICENSE', target + '/LICENSE');
const model = target + '/models/multilingual-e5-small';await mkdir(model + '/onnx', { recursive: true });
for (const file of await readdir('model/multilingual-e5-small')) if (/\.json$|\.md$|LICENSE/.test(file)) await copyFile('model/multilingual-e5-small/' + file, model + '/' + file);
await copyFile('model/multilingual-e5-small/onnx/model_quantized.onnx', model + '/onnx/model_quantized.onnx');
await writeFile(target + '/start.cmd', '@echo off\r\ncd /d "%~dp0"\r\nnode server/start.mjs\r\npause\r\n');
await mkdir(target + '/ai-tests/results', { recursive: true });
await cp('ai-tests/fixtures', target + '/ai-tests/fixtures', { recursive: true });
let tests = await readFile('ai-tests/plugin.test.mjs', 'utf8');
await writeFile(target + '/ai-tests/plugin.test.mjs', tests.replace("'../plugins/seeknote-sdk/src/index.js'", "'../seeknote.js'"));
let testHost = await readFile('ai-tests/sdk-host.mjs', 'utf8');
await writeFile(target + '/ai-tests/sdk-host.mjs', testHost.replace("'../../output/SeekNote_接口插件'", "'.'"));
await copyFile('ai-tests/sdk-browser.mjs', target + '/ai-tests/sdk-browser.mjs');
console.log('Portable plugin folder:', target);
