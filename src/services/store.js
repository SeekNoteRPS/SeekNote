import { KnowledgeError } from '../core/contracts.js';
import { dot, fromBlob, toBlob } from '../core/vectors.js';
import { modelConfig } from '../config/model.js';

// Persistent knowledge index on SQLite (sqlite-wasm oo1 API; OPFS in the browser, memory in
// tests). One database for every space. Content and vectors are stored apart, so that the
// inference precision the user picks never rewrites or invalidates the content:
//
//   meta            key → value: schema_version, embedding_model
//   documents       doc_id, space, file name, SHA-256, size, format, counts, meta JSON
//   parent_chunks   reading units (800–1024 tokens) with section path and source
//   child_chunks    matching units (200–256 tokens): clean_content, indexed_text, source
//   embeddings      (child, model, precision) → 768-dim Float32 BLOB. One row per vector
//                   set: FP16 and INT8 vectors of the same child live side by side and are
//                   only ever added or deleted with their document, never overwritten by
//                   another precision.
//   child_fts_cjk   FTS5 trigram over indexed_text (Chinese / Japanese / Korean)
//   child_fts_en    FTS5 porter + unicode61 over indexed_text (European languages)
//   files           original bytes, for the reader
//
// Switching precision: search reads the vectors of the active precision; a child that has
// none yet uses its vector of the other precision of the same model (both are the same
// network, so scores stay comparable) until the background alignment adds the missing set.
// A document is written in one transaction (all rows or none). Vectors of a space are cached
// in memory per precision as one Float32Array matrix and dropped whenever the space changes.
// Version 3: vectors with all 768 dimensions (versions 1–2 stored 384). Older indexes are
// cleared on open (see reset); their documents have to be imported again.
export const SCHEMA_VERSION = 3;
const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documents (
  doc_id TEXT PRIMARY KEY, space_id TEXT NOT NULL, file_name TEXT NOT NULL, sha256 TEXT NOT NULL,
  size INTEGER, format TEXT, added_at INTEGER NOT NULL,
  child_count INTEGER NOT NULL, parent_count INTEGER NOT NULL, meta TEXT);
CREATE INDEX IF NOT EXISTS documents_space ON documents(space_id);
CREATE INDEX IF NOT EXISTS documents_hash ON documents(space_id, sha256);
CREATE TABLE IF NOT EXISTS parent_chunks (
  parent_id TEXT PRIMARY KEY, doc_id TEXT NOT NULL, ord INTEGER NOT NULL, section_path TEXT NOT NULL,
  content TEXT NOT NULL, source TEXT);
CREATE INDEX IF NOT EXISTS parent_doc ON parent_chunks(doc_id);
CREATE TABLE IF NOT EXISTS child_chunks (
  id INTEGER PRIMARY KEY, child_id TEXT UNIQUE NOT NULL, doc_id TEXT NOT NULL, parent_id TEXT NOT NULL,
  space_id TEXT NOT NULL, ord INTEGER NOT NULL, section_path TEXT NOT NULL, clean_content TEXT NOT NULL,
  indexed_text TEXT NOT NULL, source TEXT);
CREATE INDEX IF NOT EXISTS child_space ON child_chunks(space_id);
CREATE INDEX IF NOT EXISTS child_doc ON child_chunks(doc_id);
CREATE TABLE IF NOT EXISTS embeddings (
  child INTEGER NOT NULL, model TEXT NOT NULL, precision TEXT NOT NULL, dims INTEGER NOT NULL, vector BLOB NOT NULL,
  PRIMARY KEY (child, model, precision)) WITHOUT ROWID;
CREATE VIRTUAL TABLE IF NOT EXISTS child_fts_cjk USING fts5(indexed_text, tokenize='trigram');
CREATE VIRTUAL TABLE IF NOT EXISTS child_fts_en USING fts5(indexed_text, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS files (doc_id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
`;

const json = (value) => (value === undefined ? null : JSON.stringify(value));
const parse = (text) => (text == null ? undefined : JSON.parse(text));
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u;
const DIMS = modelConfig.dimensions;

// Query → FTS5 match expressions. Latin words and numbers go to the porter index; CJK runs of
// three or more characters to the trigram index; shorter CJK runs fall back to substring search.
export function lexicalPlan(text) {
  const latin = [...new Set((text.match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? []).filter((t) => !CJK.test(t)).map((t) => t.toLowerCase()))];
  const runs = [...new Set(text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/gu) ?? [])];
  const quote = (term) => `"${term.replace(/"/g, '""')}"`;
  const english = latin.flatMap((term) => term.split(/[-_]/)).filter((t) => t.length >= 1);
  return {
    en: english.length ? english.map(quote).join(' OR ') : null,
    cjk: runs.filter((r) => r.length >= 3).map(quote).join(' OR ') || null,
    short: runs.filter((r) => r.length < 3),
    terms: [...latin, ...runs],
  };
}

const TABLES = ['documents', 'parent_chunks', 'child_chunks', 'embeddings', 'child_fts_cjk', 'child_fts_en', 'files', 'meta'];
const tableExists = (db, name) => Boolean(db.selectValue("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [name]));

// An index from an older schema, or with vectors of another dimension (384 before version 3),
// can't be searched with this model's vectors: everything is dropped and the space reclaimed.
// Returns true when something was cleared. A new, empty database is not "cleared".
function reset(db) {
  const known = tableExists(db, 'meta') || tableExists(db, 'documents');
  if (!known) return false;
  const version = tableExists(db, 'meta') ? Number(db.selectValue("SELECT value FROM meta WHERE key = 'schema_version'") ?? 0) : 0;
  const otherDims = tableExists(db, 'embeddings') && Boolean(db.selectValue('SELECT 1 FROM embeddings WHERE dims <> ? LIMIT 1', [DIMS]));
  if (version >= SCHEMA_VERSION && !otherDims) return false;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const table of TABLES) db.exec(`DROP TABLE IF EXISTS ${table}`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  try { db.exec('VACUUM'); } catch { /* space is reclaimed on a later VACUUM */ }
  return true;
}

// model: id of the embedding model whose vectors this store reads and writes.
// store.cleared: an older index was dropped when it was opened (tell the user to re-import).
export function createStore(db, { model = 'gte-multilingual-base' } = {}) {
  const cleared = reset(db);
  db.exec(SCHEMA);
  db.exec({ sql: "INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?), ('embedding_model', ?)", bind: [String(SCHEMA_VERSION), model] });
  const vectors = new Map();
  const invalidate = (spaceId) => { for (const key of vectors.keys()) if (key.startsWith(`${spaceId}\n`)) vectors.delete(key); };
  const transaction = (work) => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  // Precisions with a complete vector set, per document of the given rows.
  function coverage(docIds) {
    const out = new Map(docIds.map((id) => [id, []]));
    if (!docIds.length) return out;
    const rows = db.selectArrays(`SELECT c.doc_id, e.precision, COUNT(*) FROM embeddings e JOIN child_chunks c ON c.id = e.child
      WHERE e.model = ? AND c.doc_id IN (${docIds.map(() => '?').join(',')}) GROUP BY c.doc_id, e.precision`, [model, ...docIds]);
    const counts = new Map(db.selectArrays(`SELECT doc_id, child_count FROM documents WHERE doc_id IN (${docIds.map(() => '?').join(',')})`, docIds));
    for (const [docId, precision, count] of rows) if (count >= counts.get(docId)) out.get(docId)?.push(precision);
    for (const list of out.values()) list.sort();
    return out;
  }
  const docRow = (row, precisions = []) => row && ({
    id: row.doc_id, spaceId: row.space_id, fileName: row.file_name, hash: row.sha256, size: row.size, format: row.format,
    precisions, addedAt: row.added_at, chunks: row.child_count, parents: row.parent_count, meta: parse(row.meta) ?? {},
  });
  const docRows = (rows) => {
    const byDoc = coverage(rows.map((row) => row.doc_id));
    return rows.map((row) => docRow(row, byDoc.get(row.doc_id)));
  };
  const ftsDelete = (docId) => {
    for (const table of ['child_fts_cjk', 'child_fts_en']) db.exec({ sql: `DELETE FROM ${table} WHERE rowid IN (SELECT id FROM child_chunks WHERE doc_id = ?)`, bind: [docId] });
  };
  function deleteDocument(docId) {
    ftsDelete(docId);
    db.exec({ sql: 'DELETE FROM embeddings WHERE child IN (SELECT id FROM child_chunks WHERE doc_id = ?)', bind: [docId] });
    for (const table of ['child_chunks', 'parent_chunks', 'files', 'documents']) db.exec({ sql: `DELETE FROM ${table} WHERE doc_id = ?`, bind: [docId] });
  }
  function insertEmbeddings(precision, rows) {
    const stmt = db.prepare('INSERT OR REPLACE INTO embeddings (child, model, precision, dims, vector) VALUES (?,?,?,?,?)');
    try {
      for (const { rowid, embedding } of rows) {
        if (!embedding || embedding.length !== DIMS) throw new KnowledgeError('invalid_embedding', 'Missing or invalid child embedding');
        stmt.bind([rowid, model, precision, DIMS, toBlob(embedding)]).stepReset();
      }
    } finally { stmt.finalize(); }
  }

  // One vector per child of the space: the active precision's, else another precision's of the
  // same model. `fallback` counts the children read from another precision.
  function loadVectors(spaceId, precision) {
    const key = `${spaceId}\n${precision}`;
    if (vectors.has(key)) return vectors.get(key);
    const rows = db.selectArrays(`SELECT c.id, e.vector, e.precision = ? AS own FROM child_chunks c JOIN embeddings e ON e.child = c.id
      WHERE c.space_id = ? AND e.model = ? ORDER BY c.id, own DESC`, [precision, spaceId, model]);
    const ids = [];
    const blobs = [];
    let fallback = 0;
    for (const [id, blob, own] of rows) {
      if (ids.at(-1) === id) continue;
      ids.push(id);
      blobs.push(blob);
      if (!own) fallback += 1;
    }
    const data = new Float32Array(ids.length * DIMS);
    blobs.forEach((blob, index) => data.set(fromBlob(blob), index * DIMS));
    const entry = { ids: Int32Array.from(ids), data, dims: DIMS, fallback };
    vectors.set(key, entry);
    return entry;
  }

  return {
    model,
    cleared,
    dimensions: DIMS,
    // Same name + content (identical id) or the same content under another name.
    findDuplicate(spaceId, { id, hash }) {
      const row = db.selectObject('SELECT * FROM documents WHERE space_id = ? AND (doc_id = ? OR sha256 = ?) LIMIT 1', [spaceId, id, hash]);
      return row ? docRows([row])[0] : undefined;
    },
    // Writes the whole document in one transaction. children[i].embedding: Float32Array(384),
    // stored as the `precision` vector set.
    commitDocument({ spaceId, document, precision, parents, children, file }) {
      if (!precision) throw new KnowledgeError('invalid_embedding', 'Vector precision missing');
      transaction(() => {
        deleteDocument(document.id);
        db.exec({
          sql: 'INSERT INTO documents (doc_id, space_id, file_name, sha256, size, format, added_at, child_count, parent_count, meta) VALUES (?,?,?,?,?,?,?,?,?,?)',
          bind: [document.id, spaceId, document.fileName, document.hash, document.size ?? null, document.format ?? null, document.addedAt, children.length, parents.length, json(document.meta)],
        });
        const parentStmt = db.prepare('INSERT INTO parent_chunks (parent_id, doc_id, ord, section_path, content, source) VALUES (?,?,?,?,?,?)');
        const childStmt = db.prepare('INSERT INTO child_chunks (child_id, doc_id, parent_id, space_id, ord, section_path, clean_content, indexed_text, source) VALUES (?,?,?,?,?,?,?,?,?)');
        const cjkStmt = db.prepare('INSERT INTO child_fts_cjk (rowid, indexed_text) VALUES (?, ?)');
        const enStmt = db.prepare('INSERT INTO child_fts_en (rowid, indexed_text) VALUES (?, ?)');
        const vectorsOf = [];
        try {
          for (const parent of parents) parentStmt.bind([`${document.id}#${parent.id}`, document.id, parent.ord, json(parent.sectionPath), parent.content, json(parent.source)]).stepReset();
          for (const child of children) {
            if (!child.embedding || child.embedding.length !== DIMS) throw new KnowledgeError('invalid_embedding', 'Missing or invalid child embedding');
            childStmt.bind([`${document.id}#${child.id}`, document.id, `${document.id}#${child.parentId}`, spaceId, child.ord, json(child.sectionPath), child.clean, child.indexed, json(child.source)]).stepReset();
            const rowid = db.selectValue('SELECT last_insert_rowid()');
            cjkStmt.bind([rowid, child.indexed]).stepReset();
            enStmt.bind([rowid, child.indexed]).stepReset();
            vectorsOf.push({ rowid, embedding: child.embedding });
          }
        } finally {
          for (const stmt of [parentStmt, childStmt, cjkStmt, enStmt]) stmt.finalize();
        }
        insertEmbeddings(precision, vectorsOf);
        if (file) db.exec({ sql: 'INSERT INTO files (doc_id, bytes) VALUES (?, ?)', bind: [document.id, file] });
      });
      invalidate(spaceId);
      return this.document(document.id);
    },
    document(docId) {
      const row = db.selectObject('SELECT * FROM documents WHERE doc_id = ?', [docId]);
      return row ? docRows([row])[0] : undefined;
    },
    documents: (spaceId) => docRows(db.selectObjects('SELECT * FROM documents WHERE space_id = ? ORDER BY added_at DESC', [spaceId])),
    allDocuments: () => docRows(db.selectObjects('SELECT * FROM documents ORDER BY added_at DESC')),
    hasDocuments: (spaceId) => Boolean(db.selectValue('SELECT 1 FROM documents WHERE space_id = ? LIMIT 1', [spaceId])),
    removeDocument(docId) {
      const doc = db.selectObject('SELECT space_id FROM documents WHERE doc_id = ?', [docId]);
      if (!doc) return false;
      transaction(() => deleteDocument(docId));
      invalidate(doc.space_id);
      return true;
    },
    dropSpace(spaceId) {
      const ids = db.selectValues('SELECT doc_id FROM documents WHERE space_id = ?', [spaceId]);
      transaction(() => ids.forEach(deleteDocument));
      invalidate(spaceId);
      return ids.length;
    },
    // Parents of a document with their children (reader view), in document order.
    outline(docId) {
      const parents = db.selectObjects('SELECT parent_id, ord, section_path, content, source FROM parent_chunks WHERE doc_id = ? ORDER BY ord', [docId]);
      const children = db.selectObjects('SELECT id, child_id, parent_id, clean_content, source FROM child_chunks WHERE doc_id = ? ORDER BY ord', [docId]);
      return parents.map((p) => ({
        id: p.parent_id, ord: p.ord, sectionPath: parse(p.section_path), content: p.content, source: parse(p.source),
        children: children.filter((c) => c.parent_id === p.parent_id).map((c) => ({ rowid: c.id, id: c.child_id, clean: c.clean_content, source: parse(c.source) })),
      }));
    },
    file: (docId) => db.selectValue('SELECT bytes FROM files WHERE doc_id = ?', [docId]) ?? null,
    // Top-k children of a space by dot product with a normalized query vector of `precision`.
    vectorSearch(spaceId, query, limit = 20, precision = 'INT8') {
      const { ids, data, dims } = loadVectors(spaceId, precision);
      if (!ids.length) return [];
      const scored = [];
      for (let i = 0; i < ids.length; i++) scored.push([ids[i], dot(query, data, i * dims)]);
      scored.sort((a, b) => b[1] - a[1]);
      return scored.slice(0, limit).map(([rowid, score]) => ({ rowid, score }));
    },
    // Top-k children by BM25 (lower bm25() is better), merged across both FTS indexes.
    lexicalSearch(spaceId, text, limit = 20) {
      const plan = lexicalPlan(text);
      const lists = [];
      for (const [table, match] of [['child_fts_en', plan.en], ['child_fts_cjk', plan.cjk]]) {
        if (!match) continue;
        lists.push(db.selectArrays(`SELECT c.id, bm25(${table}) AS s FROM ${table} JOIN child_chunks c ON c.id = ${table}.rowid WHERE ${table} MATCH ? AND c.space_id = ? ORDER BY s LIMIT ?`, [match, spaceId, limit]));
      }
      for (const run of plan.short) {
        lists.push(db.selectArrays('SELECT id, -1 FROM child_chunks WHERE space_id = ? AND instr(indexed_text, ?) > 0 LIMIT ?', [spaceId, run, limit]));
      }
      // Interleave the lists by rank so neither tokenizer dominates; keep first occurrence.
      const seen = new Map();
      for (let rank = 0; rank < limit; rank++) {
        for (const list of lists) {
          const row = list[rank];
          if (row && !seen.has(row[0])) seen.set(row[0], { rowid: row[0], score: -row[1] });
        }
      }
      return { hits: [...seen.values()].slice(0, limit), terms: plan.terms };
    },
    // Child rows (with parent and document) for a set of child rowids.
    children(rowids) {
      if (!rowids.length) return [];
      const rows = db.selectObjects(`SELECT c.id, c.child_id, c.parent_id, c.doc_id, c.clean_content, c.indexed_text, c.source, c.section_path,
                     p.content AS parent_content, p.section_path AS parent_path, p.source AS parent_source, d.file_name, d.format
              FROM child_chunks c JOIN parent_chunks p ON p.parent_id = c.parent_id JOIN documents d ON d.doc_id = c.doc_id
              WHERE c.id IN (${rowids.map(() => '?').join(',')})`, rowids);
      const byId = new Map(rows.map((row) => [row.id, {
        rowid: row.id, id: row.child_id, parentId: row.parent_id, docId: row.doc_id, clean: row.clean_content, indexed: row.indexed_text,
        source: parse(row.source), sectionPath: parse(row.section_path), parentContent: row.parent_content, parentPath: parse(row.parent_path),
        parentSource: parse(row.parent_source), fileName: row.file_name, format: row.format,
      }]));
      return rowids.map((id) => byId.get(id)).filter(Boolean);
    },
    // Precision alignment: documents without a complete `precision` vector set, oldest first.
    missing(precision) {
      return docRows(db.selectObjects(`SELECT d.* FROM documents d WHERE d.child_count > (
        SELECT COUNT(*) FROM embeddings e JOIN child_chunks c ON c.id = e.child WHERE c.doc_id = d.doc_id AND e.model = ? AND e.precision = ?)
        ORDER BY d.added_at`, [model, precision]));
    },
    childTexts: (docId) => db.selectArrays('SELECT id, indexed_text FROM child_chunks WHERE doc_id = ? ORDER BY ord', [docId]).map(([rowid, indexed]) => ({ rowid, indexed })),
    // Adds (or completes) the `precision` vector set of a document; other sets are untouched.
    addEmbeddings(docId, precision, rows) {
      const doc = db.selectObject('SELECT space_id FROM documents WHERE doc_id = ?', [docId]);
      if (!doc) return false;
      transaction(() => insertEmbeddings(precision, rows));
      invalidate(doc.space_id);
      return true;
    },
    // How many children of a space are searched with another precision's vectors right now.
    fallbackCount: (spaceId, precision) => loadVectors(spaceId, precision).fallback,
  };
}
