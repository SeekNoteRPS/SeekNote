import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { maxBatchBytes } from './file-limits.js';
import { publicError, taskError } from './task-errors.js';

const ttl = 15 * 60 * 1000;

export function openUploadStore(path, { now = Date.now } = {}) {
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS staged_uploads (
        id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, space_id TEXT NOT NULL,
        file_name TEXT NOT NULL, bytes BLOB NOT NULL, expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS staged_uploads_expiry ON staged_uploads (expires_at);
    `);
    db.prepare('DELETE FROM staged_uploads WHERE expires_at <= ?').run(now());
  } catch (error) {
    db.close();
    throw error;
  }
  const prune = () => db.prepare('DELETE FROM staged_uploads WHERE expires_at <= ?').run(now());
  const timer = setInterval(() => {
    try { prune(); } catch (error) { console.error(error); }
  }, 60000);
  timer.unref();
  return {
    store({ ownerId, spaceId, files }) {
      prune();
      const expiresAt = now() + ttl;
      const insert = db.prepare('INSERT INTO staged_uploads VALUES (?,?,?,?,?,?)');
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = files.map(({ fileName, bytes, error }) => {
          if (error) return { fileName, error };
          const uploadId = randomUUID();
          insert.run(uploadId, ownerId, spaceId, fileName, bytes, expiresAt);
          return { uploadId, fileName, expiresAt };
        });
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    load({ ownerId, spaceId, uploadIds }) {
      prune();
      const find = db.prepare('SELECT file_name, length(bytes) AS size FROM staged_uploads WHERE id = ? AND owner_id = ? AND space_id = ?');
      const data = db.prepare('SELECT bytes FROM staged_uploads WHERE id = ?');
      let budget = maxBatchBytes;
      return uploadIds.map((id) => {
        const row = find.get(id, ownerId, spaceId);
        if (!row) return { fileName: 'Upload reference ' + id, error: publicError(taskError('upload_expired')) };
        if (row.size > budget) return { fileName: row.file_name, error: publicError(taskError('file_too_large')) };
        budget -= row.size;
        return { fileName: row.file_name, bytes: data.get(id).bytes };
      });
    },
    close() { clearInterval(timer); db.close(); },
  };
}
