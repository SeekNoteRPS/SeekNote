import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
await mkdir('tests/app/results', { recursive: true });
const path = 'src/core/office.js'; const original = await readFile(path, 'utf8');
let red;
try {
 const mutation = original.replace('table, row: index + 1', 'table, row: index + 2');
 assert.notEqual(mutation, original);
 await writeFile(path, mutation);
 red = spawnSync(process.execPath, ['--test', 'tests/app/core.test.mjs'], { encoding: 'utf8' });
 await writeFile('tests/app/results/red.txt', red.stdout + red.stderr);
 assert.notEqual(red.status, 0, 'Table row mutation must be detected');
} finally { await writeFile(path, original); }
const green = spawnSync(process.execPath, ['--test', 'tests/app/core.test.mjs'], { encoding: 'utf8' });
await writeFile('tests/app/results/green.txt', green.stdout + green.stderr);
assert.equal(green.status, 0);
console.log('Deliberate DOCX row error failed tests; restoration passed.');
