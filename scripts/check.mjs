import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
async function walk(dir) {
  const results = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) results.push(...await walk(path)); else results.push(path);
  }
  return results;
}
let checked = 0;
for (const path of [...await walk('src'), ...await walk('scripts'), ...await walk('extensions')]) {
  if (!/\.(mjs|js)$/.test(path)) continue;
  const result = spawnSync(process.execPath, ['--check', path], { encoding: 'utf8' });
  if (result.status) throw new Error(result.stderr);
  checked++;
}
const flatten = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) => typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [[prefix + k, v]]);
const zh = new Map(flatten(JSON.parse(await readFile('src/i18n/zh-CN.json', 'utf8'))));
const en = new Map(flatten(JSON.parse(await readFile('src/i18n/en.json', 'utf8'))));
assert.deepEqual([...zh.keys()].sort(), [...en.keys()].sort());
for (const [key, value] of zh) assert.deepEqual((value.match(/\{\w+\}/g) ?? []).sort(), (en.get(key).match(/\{\w+\}/g) ?? []).sort(), key);
assert.equal(await readFile('extensions/markdown/index.js', 'utf8'), await readFile('public/extensions/markdown/index.js', 'utf8'));
console.log(`Static checks passed: ${checked} JS modules, ${zh.size} locale keys, packaged extension identity`);
