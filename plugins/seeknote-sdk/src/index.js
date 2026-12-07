import { ConnectorRegistry } from './internals/core/registry.js';
import { KnowledgeStore, indexFile, queryKnowledge } from './internals/core/knowledge.js';
import { KnowledgeError } from './internals/core/contracts.js';
import markdown from './internals/markdown.js';
import { createLocalEngine } from './engine.js';

export { KnowledgeError };
export const apiVersion = 1;
const PRECISIONS = ['INT8', 'FP16', 'FP32'];
const publicDocument = (doc) => ({ documentId: doc.id, spaceId: doc.spaceId, fileName: doc.fileName, addedAt: doc.addedAt, chunks: doc.chunks.length, warnings: doc.warnings ?? [] });
const publicHit = ({ embedding: _embedding, ...hit }) => hit;
const errorInfo = (e) => ({ code: e.code ?? 'operation_failed', message: String(e.message ?? e) });
function asFile(input) {
  if (input && typeof input.name === 'string' && typeof input.arrayBuffer === 'function') return input;
  if (input && typeof input.fileName === 'string' && (input.bytes instanceof Uint8Array || input.bytes instanceof ArrayBuffer)) return new File([input.bytes], input.fileName);
  throw new KnowledgeError('invalid_input', 'Expected File or {fileName, bytes}');
}
function checkSize(file) {
  const limit = /\.(pdf|docx?|pptx|xlsx)$/i.test(file.name) ? 20 * 1024 ** 2 : 2 * 1024 ** 2;
  if (file.size > limit) throw new KnowledgeError('file_too_large', file.name);
}

/** Create an isolated plugin instance. No React, DOM widget or SeekNote page is required. */
export function createSeekNote(options = {}) { return new SeekNotePlugin(options); }
class SeekNotePlugin {
  constructor(options) {
    const base = new URL(options.assetBaseURL ?? './', import.meta.url);
    this.options = { ...options, modelBaseURL: new URL(options.modelBaseURL ?? 'models/', base).href, wasmBaseURL: new URL(options.wasmBaseURL ?? 'runtime/', base).href };
    this.precision = options.precision ?? 'INT8';this._checkPrecision(this.precision);
    this.registry = new ConnectorRegistry();this.registry.register(markdown);
    this.stores = new Map();this.deleted = new Set();this.pending = Promise.resolve();this.closed = false;this.engine = null;
    const endpoint = new URL(options.docEndpoint ?? 'api/parse-doc', base).href;
    this.registry.register({ id: 'doc', apiVersion: 1, extensions: ['.doc'], extract: async ({ bytes, fileName }) => {
      if (options.docParser) return options.docParser({ bytes, fileName });
      let response;
      try { response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes, signal: AbortSignal.timeout(30000) }); }
      catch (e) { throw new KnowledgeError('doc_service_unavailable', 'Local DOC parser is unavailable', { cause: e }); }
      let value;try { value = await response.json(); } catch { throw new KnowledgeError('doc_service_unavailable', 'DOC endpoint did not return JSON'); }
      if (!response.ok) throw new KnowledgeError(value.code ?? 'parse_failed', value.message ?? 'DOC parsing failed');return value;
    } });
  }
  _checkPrecision(value) { if (!PRECISIONS.includes(value)) throw new KnowledgeError('invalid_precision', 'Use INT8, FP16 or FP32');return value; }
  _checkOpen() { if (this.closed) throw new KnowledgeError('plugin_disposed', 'Plugin has been disposed'); }
  _space(value = 'default') {
    this._checkOpen();
    if (typeof value !== 'string' || !value.trim() || value.length > 200) throw new KnowledgeError('invalid_space', 'spaceId must be a nonempty string up to 200 characters');
    if (this.deleted.has(value)) throw new KnowledgeError('space_deleted', value);return value;
  }
  _store(precision) { this._checkPrecision(precision);if (!this.stores.has(precision)) this.stores.set(precision, new KnowledgeStore());return this.stores.get(precision); }
  _queue(operation) {
    this._checkOpen();const next = this.pending.then(operation);this.pending = next.catch(() => {});return next;
  }
  _emit(callback, event) { for (const listener of new Set([this.options.onProgress, callback])) if (typeof listener === 'function') { try { listener(event); } catch { /* Observer errors cannot roll back committed data. */ } } }
  async _embedder(precision, emit) {
    if (this.options.embedder) return this.options.embedder({ precision, onProgress: emit });
    if (this.engine?.precision !== precision) {
      await this.engine?.dispose();this.engine = null;
      this.engine = await createLocalEngine({ ...this.options, precision, onProgress: emit });
    }
    return this.engine;
  }
  supportedFormats() { this._checkOpen();return this.registry.extensions(); }
  registerConnector(connector) { this._checkOpen();this.registry.register(connector);return this; }
  async parse(input) { this._checkOpen();const file = asFile(input);checkSize(file);return this.registry.extract({ fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }); }
  importFiles({ files, spaceId = 'default', precision = this.precision, onProgress } = {}) {
    this._space(spaceId);this._checkPrecision(precision);
    if (!files || typeof files[Symbol.iterator] !== 'function') throw new KnowledgeError('invalid_input', 'files must be iterable');
    const inputs = [...files];const store = this._store(precision);
    return this._queue(async () => {
      const results = [];
      for (const [index, input] of inputs.entries()) {
        const jobId = crypto.randomUUID();const name = input?.name ?? input?.fileName ?? '';
        const emit = (event) => this._emit(onProgress, { jobId, fileName: name, spaceId, precision, fileIndex: index + 1, fileCount: inputs.length, ...event });
        try {
          if (this.deleted.has(spaceId)) throw new KnowledgeError('space_deleted', spaceId);
          const file = asFile(input);
          let stage = 'read';
          const document = await indexFile({ file, spaceId, registry: this.registry, store,
            embedder: () => this._embedder(precision, emit), onStage: (value) => { stage = value;emit({ stage }); }, onProgress: (progress) => emit({ stage, ...progress }) });
          results.push({ ok: true, ...publicDocument(document), precision });emit({ stage: 'done', documentId: document.id, processed: document.chunks.length, saved: document.chunks.length, chunks: document.chunks.length });
        } catch (e) { const error = errorInfo(e);results.push({ ok: false, fileName: name, spaceId, precision, jobId, error });emit({ stage: 'error', error }); }
      }
      return results;
    });
  }
  search({ query, spaceId = 'default', precision = this.precision, limit = 3 } = {}) {
    this._space(spaceId);this._checkPrecision(precision);
    if (typeof query !== 'string') throw new KnowledgeError('invalid_input', 'query must be a string');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new KnowledgeError('invalid_input', 'limit must be 1..100');
    const store = this._store(precision);
    return this._queue(async () => {
      if (this.deleted.has(spaceId)) throw new KnowledgeError('space_deleted', spaceId);
      const hits = await queryKnowledge({ text: query, spaceId, store, limit, embedder: () => this._embedder(precision, (event) => this._emit(null, { spaceId, precision, ...event })) });
      return hits.map(publicHit);
    });
  }
  listDocuments({ spaceId = 'default', precision = this.precision } = {}) { this._space(spaceId);return this._store(precision).documents(spaceId).map(publicDocument); }
  removeDocument({ spaceId = 'default', documentId, precision = this.precision } = {}) {
    this._space(spaceId);if (typeof documentId !== 'string') throw new KnowledgeError('invalid_input', 'documentId is required');this._store(precision).removeDocument(spaceId, documentId);
  }
  deleteSpace(spaceId) { this._space(spaceId);this.deleted.add(spaceId);for (const store of this.stores.values()) store.dropSpace(spaceId); }
  async dispose() { if (this.closed) return;this.closed = true;await this.pending;await this.engine?.dispose();this.engine = null;this.stores.clear(); }
}
