// Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clear, getEntries, record, toCsv } from '../src/lib/perfLog.js';

test('entries are kept newest first with their context fields', () => {
  clear();
  record({ stage: 'model.download', ms: 1725.4, backend: 'webgpu', precision: 'FP16', bytes: 252420730 });
  record({ stage: 'model.read', ms: 263.4, backend: 'webgpu', precision: 'FP16', bytes: 252420730 });
  const [newest, older] = getEntries();
  assert.equal(newest.stage, 'model.read');
  assert.equal(older.stage, 'model.download');
  assert.equal(newest.precision, 'FP16');
  assert.equal('cold' in newest, false);
});

test('CSV is chronological, has no cold/warm column, and leaves missing fields empty', () => {
  clear();
  record({ stage: 'model.download', ms: 900, backend: 'wasm', precision: 'INT8', bytes: 10 });
  record({ stage: 'doc.embed', ms: 42.25, backend: 'wasm', precision: 'INT8', items: 12 });
  const lines = toCsv().split('\n');
  assert.equal(lines[0], 'time,stage,ms,backend,precision,bytes,items,space');
  assert.match(lines[1], /,model\.download,900\.0,wasm,INT8,10,,$/);
  assert.match(lines[2], /,doc\.embed,42\.3,wasm,INT8,,12,$/);
  assert.equal(lines.length, 3);
});

test('the log is capped at 500 entries', () => {
  clear();
  for (let index = 0; index < 510; index += 1) record({ stage: 'query.embed', ms: index });
  assert.equal(getEntries().length, 500);
  assert.equal(getEntries()[0].ms, 509);
});
