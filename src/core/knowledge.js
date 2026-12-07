import { KnowledgeError } from './contracts.js';
import { chunkText } from './chunking.js';
import { extractCandidates } from '../lib/suggestions.js';

export function normalizeVector(vector, dimensions = 384) {
  if (!vector || vector.length !== dimensions || Array.from(vector).some((n) => !Number.isFinite(n))) {
    throw new KnowledgeError('invalid_embedding', 'Embedding dimension or value invalid');
  }
  const norm = Math.hypot(...vector);
  if (!norm) throw new KnowledgeError('invalid_embedding', 'Zero embedding');
  return Array.from(vector, (n) => n / norm);
}
export class KnowledgeStore {
  constructor() { this.spaces = new Map(); this.removed = new Set(); }
  documents(spaceId) { return [...(this.spaces.get(spaceId)?.values() ?? [])]; }
  dropSpace(spaceId) { this.removed.add(spaceId); this.spaces.delete(spaceId); }
  removeDocument(spaceId, id) { this.spaces.get(spaceId)?.delete(id); }
  document(spaceId, id) { return this.spaces.get(spaceId)?.get(id) ?? null; }
  findByHash(spaceId, hash) { return this.documents(spaceId).find((document) => document.contentHash === hash) ?? null; }
  commit(spaceId, document) {
    if (this.removed.has(spaceId)) throw new KnowledgeError('space_deleted', spaceId);
    if (!this.spaces.has(spaceId)) this.spaces.set(spaceId, new Map());
    this.spaces.get(spaceId).set(document.id, document);
  }
  search(spaceId, vector, limit = 3) {
    const query = normalizeVector(vector);
    return this.documents(spaceId).flatMap((document) => document.chunks.map((chunk) => ({
      ...chunk,
      score: chunk.embedding.reduce((sum, value, i) => sum + value * query[i], 0),
    }))).sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId)).slice(0, limit);
  }
}

// Document identity = file name + SHA-256 of its bytes. The same name and content always map
// to the same document, so a retry replaces instead of duplicating; `hash` alone finds the
// same content saved under another name.
export async function documentIdentity(fileName, bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { id: fileName + ':' + hash, hash };
}
const legacyLimit = (name) => (/\.(pdf|docx?|pptx|xlsx)$/i.test(name) ? 20 * 1024 ** 2 : 2 * 1024 ** 2);
// An aborted signal stops between stages and between chunks; nothing has been committed then.
function checkAborted(signal) {
  if (signal?.aborted) throw new KnowledgeError('cancelled', 'Indexing cancelled');
}
// Indexing in two halves, so several files can be parsed at once while vectors are created one
// file at a time (one inference session):
//   extractDocument  read → parse          needs only the registry
//   embedDocument    model → embed → write needs the embedder; commits the whole document
// indexFile runs both back to back and keeps the original single-call contract.
export async function extractDocument({ file, registry, signal, onStage = () => { }, onProgress }) {
  const maxBytes = registry.limitFor ? registry.limitFor(file.name) : legacyLimit(file.name);
  if (file.size > maxBytes) throw new KnowledgeError('file_too_large', file.name);
  checkAborted(signal);
  onStage('read');
  const bytes = new Uint8Array(await file.arrayBuffer());
  checkAborted(signal);
  onStage('parse');
  const sections = await registry.extract({ fileName: file.name, bytes, onProgress });
  checkAborted(signal);
  return { sections, identity: await documentIdentity(file.name, bytes) };
}

export async function indexFile({ file, registry, signal, onStage, ...rest }) {
  const extracted = await extractDocument({ file, registry, signal, onStage });
  return embedDocument({ file, signal, onStage, ...rest, ...extracted });
}

export async function embedDocument({ file, sections, identity, spaceId, embedder, store, signal, onStage = () => { }, onProgress = () => { }, measure = () => { } }) {
  checkAborted(signal);
  onStage('model');
  const engine = await embedder();
  checkAborted(signal);
  onStage('embed');
  const started = performance.now();
  const { id: documentId, hash } = identity;
  const pending = [];
  for (const section of sections) {
    const prefix = 'passage: ' + (section.sectionPath.length ? section.sectionPath.join(' > ').slice(0, 120) + '\n' : '');
    for (const part of chunkText(section.text, { maxChars: 800, countTokens: (s) => engine.countTokens(prefix + s) })) {
      if (!part.text.trim()) continue;
      pending.push({ prefix, sectionPath: [...section.sectionPath], source: section.source ? { ...section.source } : undefined, ...part });
    }
  }
  if (!pending.length) throw new KnowledgeError('empty_document', file.name);
  const chunks = [];
  onProgress({ chunks: pending.length, processed: 0, saved: 0 });
  for (const part of pending) {
    checkAborted(signal);
    const embedding = normalizeVector(await engine.encode(part.prefix + part.text));
    chunks.push({
      spaceId, documentId, chunkId: `${documentId}:${chunks.length}`, fileName: file.name,
      sectionPath: part.sectionPath, source: part.source, text: part.text, start: part.start, end: part.end, embedding
    });
    onProgress({ chunks: pending.length, processed: chunks.length, saved: 0 });
    // Give the browser a paint opportunity between actual completed chunks.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  measure('doc.embed', performance.now() - started, chunks.length);
  onStage('write');
  const writeStart = performance.now();
  checkAborted(signal);
  const document = {
    id: documentId, contentHash: hash, size: file.size, spaceId, fileName: file.name, addedAt: Date.now(), chunks,
    warnings: [...new Set(sections.map((s) => s.source?.warning).filter(Boolean))],
    candidates: extractCandidates(sections.map((s) => s.sectionPath.join(' ') + '\n' + s.text).join('\n'), file.name)
  };
  store.commit(spaceId, document);
  onProgress({ chunks: chunks.length, processed: chunks.length, saved: chunks.length });
  measure('index.write', performance.now() - writeStart, chunks.length);
  onStage('refresh');
  return document;
}

export async function queryKnowledge({ text, spaceId, store, embedder, measure = () => { } }) {
  if (!text.trim()) throw new KnowledgeError('empty_query', 'Empty query');
  if (text.length > 1000) throw new KnowledgeError('query_too_long', 'Query too long');
  if (!store.documents(spaceId).length) return [];
  const started = performance.now();
  const engine = await embedder();
  const vector = await engine.encode('query: ' + text.trim());
  measure('query.embed', performance.now() - started);
  const searchStart = performance.now();
  const results = store.search(spaceId, vector);
  measure('db.search', performance.now() - searchStart);
  measure('query.total', performance.now() - started);
  return results;
}
