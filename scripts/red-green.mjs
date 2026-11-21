import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const base = resolve(tmpdir());
const temp = await mkdtemp(join(base, 'seeknote-red-green-'));
try {
  const source = await readFile('extensions/markdown/index.js', 'utf8');
  const modulePath = join(temp, 'connector.mjs');
  const test = `import assert from 'node:assert/strict'; import connector from ${JSON.stringify(pathToFileURL(modulePath).href)}; const out=await connector.extract({bytes:new TextEncoder().encode('# 实验\\n## 方法\\n每组20人。')}); assert.deepEqual(out.sections[0].sectionPath,['实验','方法']);`;
  await writeFile(modulePath, source.replace('sectionPath: headings.filter(Boolean)', 'sectionPath: []'));
  const red = spawnSync(process.execPath, ['--input-type=module', '-e', test], { encoding: 'utf8' });
  assert.notEqual(red.status, 0, 'Mutation must be detected');
  await writeFile(modulePath, source);
  const green = spawnSync(process.execPath, ['--input-type=module', '-e', test], { encoding: 'utf8' });
  assert.equal(green.status, 0, green.stderr);
  console.log('RED: clearing sectionPath fails the assertion. GREEN: restored connector passes.');
} finally {
  if (!resolve(temp).startsWith(base + sep) || !temp.includes('seeknote-red-green-')) throw new Error('Unexpected cleanup path');
  await rm(temp, { recursive: true, force: true });
}
