import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { loadPlugin } from './plugin-root.mjs';

const { openImportTasks } = await loadPlugin('src/import-tasks.js');

test('Interrupted items resume from staged bytes and release those bytes after commit', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'seeknote-tasks-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'tasks.sqlite');
  const initial = openImportTasks(path, { importDocument: () => assert.fail('Worker already stopped') });
  const job = initial.submit({
    spaceId: 'local', files: [{ fileName: 'demo.txt', bytes: new Uint8Array([65]) }],
  });
  await initial.close();

  const db = new DatabaseSync(path);
  try { db.prepare("UPDATE import_items SET stage = 'loading_model' WHERE job_id = ?").run(job.jobId); }
  finally { db.close(); }

  const loading = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const recovered = openImportTasks(path, {
    async importDocument({ bytes, onProgress }) {
      assert.deepEqual(bytes, new Uint8Array([65]));
      onProgress({ stage: 'parsing', page: 1, pages: 1 });
      onProgress({ stage: 'loading_model' });
      loading.resolve();
      await resume.promise;
      onProgress({ stage: 'embedding', chunksDone: 1, chunksTotal: 1 });
      return { documentId: 'expected', chunks: 1, duplicate: true };
    },
  });
  try {
    await Promise.race([loading.promise, delay(2000, null, { ref: false }).then(() => assert.fail('The model did not start loading'))]);
    const waiting = recovered.get(job.jobId, 'local');
    assert.equal(waiting.status, 'running');
    assert.equal(waiting.files[0].stage, 'loading_model');
    assert.equal(waiting.files[0].progress, undefined);
    resume.resolve();
    const until = Date.now() + 2000;
    while (recovered.get(job.jobId, 'local').status !== 'completed' && Date.now() < until) await delay(5);
    const current = recovered.get(job.jobId, 'local');
    assert.equal(current.status, 'completed');
    assert.equal(current.files[0].documentId, 'expected');
    assert.equal(current.files[0].duplicate, true);
    assert.equal(current.files[0].progress.chunksDone, 1);
  } finally {
    resume.resolve();
    await recovered.close();
  }

  const closed = new DatabaseSync(path);
  try {
    assert.equal(closed.prepare('SELECT bytes FROM import_items WHERE job_id = ?').get(job.jobId).bytes, null);
  } finally { closed.close(); }
});
