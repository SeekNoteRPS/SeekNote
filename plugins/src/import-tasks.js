import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { publicError, taskError } from './task-errors.js';

const schema = `
CREATE TABLE IF NOT EXISTS import_jobs (
  job_id TEXT PRIMARY KEY, space_id TEXT NOT NULL, request_key TEXT, fingerprint TEXT NOT NULL,
  UNIQUE (space_id, request_key)
);
CREATE TABLE IF NOT EXISTS import_items (
  item_id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES import_jobs(job_id),
  position INTEGER NOT NULL, file_name TEXT NOT NULL, stage TEXT NOT NULL,
  bytes BLOB, progress TEXT, result TEXT, error TEXT
);
CREATE INDEX IF NOT EXISTS import_items_job ON import_items (job_id, position);
CREATE INDEX IF NOT EXISTS import_items_stage ON import_items (stage);
`;

function statusFor(files) {
  const pending = files.some(({ stage }) => stage === 'queued');
  if (files.some(({ stage }) => ['parsing', 'loading_model', 'embedding', 'indexing'].includes(stage))) return 'running';
  if (pending) return files.every(({ stage }) => stage === 'queued') ? 'queued' : 'running';
  const completed = files.filter(({ stage }) => stage === 'ready').length;
  if (completed === files.length) return 'completed';
  return completed ? 'partial' : 'failed';
}

function fingerprint(files) {
  const items = files.map(({ fileName, bytes, error }) => [
    fileName, bytes ? createHash('sha256').update(bytes).digest('hex') : error.code,
  ]);
  return createHash('sha256').update(JSON.stringify(items)).digest('hex');
}

// The service process owns this task database for its lifetime.
export function openImportTasks(path, index) {
  const db = new DatabaseSync(path);
  try {
    db.exec(schema);
    const columns = db.prepare('PRAGMA table_info(import_jobs)').all();
    if (!columns.some(({ name }) => name === 'owner_id')) {
      db.exec("ALTER TABLE import_jobs ADD COLUMN owner_id TEXT NOT NULL DEFAULT ''");
    }
    if (!columns.some(({ name }) => name === 'remote_request_key')) {
      db.exec('ALTER TABLE import_jobs ADD COLUMN remote_request_key TEXT');
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS remote_import_key ON import_jobs (owner_id, space_id, remote_request_key)');
    db.exec("UPDATE import_items SET stage = 'queued', progress = NULL WHERE stage IN ('parsing', 'loading_model', 'embedding', 'indexing')");
  } catch (error) {
    db.close();
    throw error;
  }
  let stopped = false;
  let worker;
  let wakeRequested = false;
  let closing;

  function get(jobId, spaceId, ownerId = '') {
    const job = db.prepare('SELECT job_id, space_id FROM import_jobs WHERE job_id = ? AND space_id = ? AND owner_id = ?').get(jobId, spaceId, ownerId);
    if (!job) throw taskError('job_not_found');
    const rows = db.prepare('SELECT item_id, file_name, stage, progress, result, error FROM import_items WHERE job_id = ? ORDER BY position').all(jobId);
    const files = rows.map((row) => ({
      itemId: row.item_id, fileName: row.file_name, stage: row.stage,
      ...(row.progress && { progress: JSON.parse(row.progress) }),
      ...(row.result && JSON.parse(row.result)),
      ...(row.error && { error: JSON.parse(row.error) }),
    }));
    return { jobId, spaceId, status: statusFor(files), files };
  }

  function findReplay({ spaceId, ownerId, key, digest }) {
    if (!key) return undefined;
    const keyColumn = ownerId ? 'remote_request_key' : 'request_key';
    const existing = db.prepare('SELECT job_id, fingerprint FROM import_jobs WHERE space_id = ? AND owner_id = ? AND ' + keyColumn + ' = ?')
      .get(spaceId, ownerId, key);
    if (!existing) return undefined;
    if (existing.fingerprint !== digest) throw taskError('idempotency_conflict');
    return get(existing.job_id, spaceId, ownerId);
  }

  function requestDigest(identity) {
    return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  }

  async function run() {
    const next = db.prepare(`SELECT i.*, j.space_id FROM import_items i JOIN import_jobs j ON j.job_id = i.job_id
      WHERE i.stage = 'queued' ORDER BY j.rowid, i.position LIMIT 1`);
    const stage = db.prepare(`UPDATE import_items SET stage = :stage,
      progress = CASE WHEN :stage = 'loading_model' THEN NULL ELSE COALESCE(:progress, progress) END
      WHERE item_id = :id`);
    const finish = db.prepare('UPDATE import_items SET stage = ?, result = ?, error = ?, bytes = NULL WHERE item_id = ?');
    while (!stopped) {
      const item = next.get();
      if (!item) return;
      stage.run({ stage: 'parsing', progress: null, id: item.item_id });
      let result;
      try {
        result = await index.importDocument({
          spaceId: item.space_id, fileName: item.file_name, bytes: item.bytes,
          onProgress: ({ stage: current, ...progress }) => {
            stage.run({ stage: current, progress: Object.keys(progress).length ? JSON.stringify(progress) : null, id: item.item_id });
          },
        });
      } catch (error) {
        finish.run('failed', null, JSON.stringify(publicError(error)), item.item_id);
        continue;
      }
      finish.run('ready', JSON.stringify(result), null, item.item_id);
    }
  }

  function wake() {
    if (stopped) return;
    wakeRequested = true;
    if (worker) return;
    worker = new Promise((resolve) => setImmediate(resolve))
      .then(() => { wakeRequested = false; return run(); })
      .catch((error) => { stopped = true; console.error(error); })
      .finally(() => {
        worker = undefined;
        if (wakeRequested) wake();
      });
  }
  wake();

  return {
    get,
    getOwned(jobId, ownerId, allowedSpaces) {
      const row = db.prepare('SELECT space_id FROM import_jobs WHERE job_id = ? AND owner_id = ?').get(jobId, ownerId);
      if (!row || !allowedSpaces.has(row.space_id)) throw taskError('job_not_found');
      return get(jobId, row.space_id, ownerId);
    },
    replay({ spaceId, ownerId, idempotencyKey, requestIdentity }) {
      return findReplay({
        spaceId, ownerId, key: idempotencyKey, digest: requestDigest(requestIdentity),
      });
    },
    submit({ spaceId, ownerId = '', files, idempotencyKey, requestIdentity }) {
      if (stopped) throw new Error('Import worker is not running');
      const key = idempotencyKey ?? null;
      const digest = !key ? '' : requestIdentity ? requestDigest(requestIdentity) : fingerprint(files);
      const existing = findReplay({ spaceId, ownerId, key, digest });
      if (existing) return existing;
      const jobId = randomUUID();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('INSERT INTO import_jobs (job_id, space_id, request_key, fingerprint, owner_id, remote_request_key) VALUES (?,?,?,?,?,?)')
          .run(jobId, spaceId, ownerId ? null : key, digest, ownerId, ownerId ? key : null);
        const add = db.prepare(`INSERT INTO import_items
          (item_id, job_id, position, file_name, stage, bytes, error) VALUES (?,?,?,?,?,?,?)`);
        files.forEach(({ fileName, bytes, error }, position) => {
          add.run(randomUUID(), jobId, position, fileName, error ? 'failed' : 'queued',
            bytes ?? null, error ? JSON.stringify(error) : null);
        });
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      wake();
      return get(jobId, spaceId, ownerId);
    },
    close() {
      stopped = true;
      closing ??= Promise.resolve(worker).finally(() => db.close());
      return closing;
    },
  };
}
