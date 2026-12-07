import { ConnectorRegistry, loadRegistry } from '../core/registry.js';
import { extractDocument } from '../core/knowledge.js';
import { splitDocument } from '../core/document-pipeline.js';
import { getTokenizer, withEmbedder, withEmbedderUrgent, withReranker } from '../core/embedding.js';
import { FUNNEL, fuseCandidates, toCards } from '../core/retrieval.js';
import { observeModelDownload } from '../lib/modelEvents.js';
import { record } from '../lib/perfLog.js';
import { createStore } from './store.js';
import { modelConfig } from '../config/model.js';
import { headingCandidates } from '../lib/suggestions.js';

// Engine requests, executed in a worker (or in the page as a fallback).
//   parse        file → { identity, parents, children, meta }   read, extract, structure, chunk
//   embed        parsed file → { document } | { duplicate }      dedupe, encode, one transaction
//   search       { spaceId, text, mode: 'lexical' | 'full' }      FTS cards, or fused candidates
//   rerank       { precision, query, passages } → scores          cross-encoder (reranker worker)
//   documents · remove · dropSpace · outline · file              index management and reader
//   vectors · queryVector                                         import / question vectors
//   encode · preload · preloadReranker · align                   misc; align re-encodes in idle time
// Only the main engine worker opens the database; encoder workers (imports) and the query
// worker (questions) each hold an embedding session; the reranker worker only holds the
// cross-encoder; parse workers only load the tokenizer.
// Global messages: session (model state / FP16 fallback) · storage · align · download · perf
const ALIGN_IDLE_MS = 1500;

async function openDatabase() {
  const { default: sqlite3InitModule } = await import('@sqlite.org/sqlite-wasm');
  const sqlite3 = await sqlite3InitModule({ print: () => { }, printErr: () => { } });
  // The previous page's worker may still hold the OPFS access handles for a moment after a
  // reload, so opening is retried briefly before falling back to memory.
  let lastError = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    let db = null;
    try {
      // The pool holds one access handle per file. Rollback journals and SQLite's temporary
      // files (table rebuilds, large sorts) need slots too: with the default 6, a migration
      // could fail with "unable to open database file". Temporary data is kept in memory.
      const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'seeknote-index', initialCapacity: 16 });
      await pool.reserveMinimumCapacity?.(16);
      db = new pool.OpfsSAHPoolDb('/seeknote.sqlite3');
      db.exec('PRAGMA temp_store = MEMORY');
      db.selectValue('SELECT count(*) FROM sqlite_master');
      return { db, persistent: true, sqlite3 };
    } catch (error) {
      try { db?.close(); } catch { /* already unusable */ }
      lastError = error;
      if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) break;
      // Short steps: the old worker usually lets go within a few hundred ms.
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
  }
  // No OPFS (another tab holds it, private mode, page fallback): keep working in memory.
  return { db: new sqlite3.oo1.DB(':memory:'), persistent: false, reason: String(lastError?.message ?? lastError), sqlite3 };
}

export function createEngineRuntime({ post, origin, loadModule, forwardDownloads = true }) {
  const jobs = new Map();
  let registry = null;
  let storePromise = null;
  let readyPrecision = null;
  let fp16Broken = false;
  let inflight = 0;
  let alignTarget = null;
  let alignTimer = null;
  if (forwardDownloads) observeModelDownload((job) => post({ type: 'download', job }));

  let registryFailures = [];
  // Formats for the page: plain data (no parser code crosses to the page).
  async function formats() {
    const list = (await getRegistry()).list().map(({ id, extensions, maxBytes, service }) => ({ id, extensions, maxBytes: maxBytes ?? null, service: service ?? null }));
    return { formats: list, failures: registryFailures };
  }
  function getRegistry() {
    registry ??= (async () => {
      try {
        const response = await fetch(new URL('/extensions/extensions.json', origin));
        if (!response.ok) throw new Error('Extension manifest unavailable');
        const manifest = await response.json();
        if (!Array.isArray(manifest)) throw new Error('Invalid extension manifest');
        const loaded = await loadRegistry({ manifest, base: new URL('/extensions/', origin).href, loadModule });
        registryFailures = loaded.failures.map(({ id, message }) => ({ id, message: String(message ?? '') }));
        return loaded.registry;
      } catch (error) {
        registryFailures = [{ id: 'manifest', message: String(error.message ?? error) }];
        return new ConnectorRegistry();
      }
    })();
    return registry;
  }
  function getStore() {
    storePromise ??= openDatabase().then(({ db, persistent, reason, sqlite3 }) => {
      try {
        const store = createStore(db, { model: modelConfig.embedding.id });
        // cleared: an index from before 768-dim vectors was dropped (the page says so once).
        post({ type: 'storage', persistent, reason, cleared: store.cleared });
        return store;
      } catch (error) {
        // The saved index can't be opened or migrated: keep working in memory for this session
        // (the user is told the index won't be kept) instead of failing every request.
        console.error('Local index unavailable, using memory', error);
        try { db.close(); } catch { /* ignore */ }
        post({ type: 'storage', persistent: false, reason: String(error?.message ?? error) });
        return createStore(new sqlite3.oo1.DB(':memory:'), { model: modelConfig.embedding.id });
      }
    }).catch((error) => { storePromise = null; throw error; });
    return storePromise;
  }

  // FP16 that fails its warm-up (driver error / NaN) is replaced by INT8 for this session.
  const effective = (precision) => (precision === 'FP16' && fp16Broken ? 'INT8' : precision);
  async function withModel(precision, operation, { urgent = false } = {}) {
    const target = effective(precision);
    try {
      return await (urgent ? withEmbedderUrgent : withEmbedder)(target, (getEngine) => operation(async () => {
        if (readyPrecision !== target) post({ type: 'session', state: 'loading', precision: target });
        const engine = await getEngine();
        if (readyPrecision !== target) post({ type: 'session', state: 'ready', precision: target, device: engine.device });
        readyPrecision = target;
        return engine;
      }));
    } catch (error) {
      if (error.code === 'fp16_unstable' && target === 'FP16') {
        fp16Broken = true;
        readyPrecision = null;
        post({ type: 'session', state: 'fallback', precision: 'INT8', from: 'FP16', reason: error.message });
        return withModel('INT8', operation, { urgent });
      }
      readyPrecision = null;
      post({ type: 'session', state: 'error', precision: target });
      throw error;
    }
  }
  const measure = (spaceId, precision, backend) => (stage, ms, items) => record({ stage, ms, items, space: spaceId, backend, precision });

  async function parse({ file }, controller, onStage, onProgress) {
    const { sections, identity } = await extractDocument({ file, registry: await getRegistry(), signal: controller.signal, onStage, onProgress: ({ page, pages }) => onProgress({ parsePage: page, parsePages: pages }) });
    onStage('chunk');
    const tokenizer = await getTokenizer();
    const countTokens = (text) => tokenizer.encode(text, { add_special_tokens: false }).length;
    const { parents, children, meta } = splitDocument(file.name, sections, countTokens);
    return { identity, parents, children, meta: { ...meta, candidates: headingCandidates(sections, file.name) } };
  }

  // Vectors for a parsed file's chunks with this worker's session → { vectors, precision }.
  // Runs in the main engine worker, or in the second embedding worker (parallel INT8).
  function encodeChildren({ parsed, spaceId, precision }, controller, onStage, onProgress) {
    return withModel(precision, async (getEngine) => {
      const engine = await getEngine();
      if (controller.signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
      onStage('embed');
      const started = performance.now();
      onProgress({ chunks: parsed.children.length, processed: 0, saved: 0 });
      const vectors = await engine.encodeBatch(parsed.children.map((child) => child.indexed), {
        onBatch: (done, total) => {
          if (controller.signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
          onProgress({ chunks: total, processed: done, saved: 0 });
        },
      });
      measure(spaceId, engine.precision, engine.device)('doc.embed', performance.now() - started, vectors.length);
      return { vectors, precision: engine.precision, device: engine.device };
    });
  }

  // Dedupe, then vectors (unless they were computed by the second worker), then one commit.
  async function embed({ file, parsed, spaceId, precision, vectors: given }, controller, onStage, onProgress) {
    const store = await getStore();
    const existing = store.findDuplicate(spaceId, parsed.identity);
    if (existing) return { duplicate: existing };
    if (!given) onStage('model');
    const { vectors, precision: used, device } = given ? { vectors: given, precision, device: 'wasm' } : await encodeChildren({ parsed, spaceId, precision }, controller, onStage, onProgress);
    if (controller.signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
    const engine = { precision: used, device };
    {
      onStage('write');
      const writeStart = performance.now();
      const document = store.commitDocument({
        spaceId,
        document: { id: parsed.identity.id, hash: parsed.identity.hash, fileName: file.name, size: file.size, format: parsed.meta.format, addedAt: Date.now(), meta: parsed.meta },
        precision: engine.precision,
        parents: parsed.parents,
        children: parsed.children.map((child, index) => ({ ...child, embedding: vectors[index] })),
        // The original is kept for the reader's format previews (PDF pages, Word, sheets, code).
        file: new Uint8Array(await file.arrayBuffer()),
      });
      measure(spaceId, engine.precision, engine.device)('index.write', performance.now() - writeStart, vectors.length);
      onProgress({ chunks: vectors.length, processed: vectors.length, saved: vectors.length });
      return { document };
    }
  }

  // Recent query vectors (same text + precision → same vector): retyping or re-running a query
  // skips the model entirely.
  const queryVectors = new Map();
  async function queryVector(query, precision, controller, spaceId) {
    const cached = queryVectors.get(`${effective(precision)}\n${query}`);
    if (cached) return cached;
    const value = await withModel(precision, async (getEngine) => {
      // A newer query replaced this one while it waited for the model: skip the work.
      if (controller.signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
      const engine = await getEngine();
      const embedStart = performance.now();
      const [result] = await engine.encodeBatch([query]);
      record({ stage: 'query.embed', ms: performance.now() - embedStart, space: spaceId, backend: engine.device, precision: engine.precision });
      return { vector: result, backend: engine.device, used: engine.precision };
    }, { urgent: true });
    queryVectors.set(`${value.used}\n${query}`, value);
    if (queryVectors.size > 64) queryVectors.delete(queryVectors.keys().next().value);
    return value;
  }

  // lexical: FTS5 only → cards. full: vector + BM25 → RRF → the fused candidates (with their
  // texts); the page sends them to the reranker worker, so a loading or busy reranker never
  // holds up imports or the embedding model.
  // `vector` (optional): the question's vector, already computed by the search worker; then
  // this worker only reads the index, so a running import never delays the answer.
  async function search({ spaceId, text, mode, precision, vector: given, used: givenUsed, backend: givenBackend }, controller) {
    const store = await getStore();
    const started = performance.now();
    const query = text.replace(/\s+/g, ' ').trim();
    const lexical = store.lexicalSearch(spaceId, query, FUNNEL.lexical);
    if (mode === 'lexical') {
      const rows = store.children(lexical.hits.map((hit) => hit.rowid)).map((row, index) => ({ ...row, lexical: true, score: lexical.hits[index]?.score }));
      record({ stage: 'query.lexical', ms: performance.now() - started, space: spaceId });
      return { mode, cards: toCards(rows).slice(0, FUNNEL.final), terms: lexical.terms };
    }
    if (!store.hasDocuments(spaceId)) return { mode, rows: [], query, terms: lexical.terms };
    const { vector, backend, used } = given ? { vector: given, used: givenUsed, backend: givenBackend } : await queryVector(query, precision, controller, spaceId);
    const searchStart = performance.now();
    const vectorHits = store.vectorSearch(spaceId, vector, FUNNEL.vector, used);
    const rows = fuseCandidates(store, query, vectorHits, lexical.hits);
    record({ stage: 'db.search', ms: performance.now() - searchStart, space: spaceId, backend, precision: used, items: rows.length });
    return { mode, rows, query, terms: lexical.terms, precision: used, backend };
  }

  // Cross-encoder scores for (query, passage) pairs; runs in the reranker worker.
  // `warm`: startup only. The session loads (with its one-pair check); on the GPU a search-sized
  // batch then compiles the kernels now rather than on the first question. On the CPU there is
  // nothing to compile, and that batch only kept the first real question waiting (~20 s, INT8).
  let rerankFp16Broken = false;
  async function rerank({ precision, query, passages, maxLength, warm = false }, controller) {
    const target = precision === 'FP16' && rerankFp16Broken ? 'INT8' : precision;
    try {
      return await withReranker(target, async (reranker) => {
        if (controller.signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        if (warm) { if (reranker.device === 'webgpu') await reranker.score(query, passages, { maxLength }); return true; }
        return reranker.score(query, passages, { maxLength, signal: controller.signal });
      });
    } catch (error) {
      if (error.code === 'fp16_unstable' && target === 'FP16') { rerankFp16Broken = true; return rerank({ precision: 'INT8', query, passages, maxLength, warm }, controller); }
      throw error;
    }
  }

  async function previewSections({ docId, kind }) {
    const bytes = (await getStore()).file(docId);
    if (!bytes) return null;
    // Notebooks: the cells with their outputs (images as base64), no HTML.
    if (kind === 'notebook') return (await import('../core/notebook.js')).readNotebook(new Uint8Array(bytes));
    const { extractPptxPreview, extractXlsx } = await import('../core/office.js');
    // Slides: positioned text boxes and pictures. Sheets: the parsed rows.
    return kind === 'slides' ? extractPptxPreview(new Uint8Array(bytes)) : extractXlsx(new Uint8Array(bytes)).sections;
  }
  // Background precision alignment: one document at a time, only while nothing else runs.
  function scheduleAlign() {
    clearTimeout(alignTimer);
    if (!alignTarget) return;
    alignTimer = setTimeout(alignStep, ALIGN_IDLE_MS);
  }
  async function alignStep() {
    if (!alignTarget || inflight) return scheduleAlign();
    const store = await getStore();
    const target = effective(alignTarget);
    const pending = store.missing(target);
    post({ type: 'align', precision: target, remaining: pending.length });
    if (!pending.length) return;
    const doc = pending[0];
    const rows = store.childTexts(doc.id);
    try {
      await withModel(target, async (getEngine) => {
        const engine = await getEngine();
        const vectors = [];
        for (let start = 0; start < rows.length; start += engine.batch) {
          if (inflight) throw Object.assign(new Error('preempted'), { code: 'preempted' });
          vectors.push(...await engine.encodeBatch(rows.slice(start, start + engine.batch).map((row) => row.indexed)));
        }
        // Adds this precision's vector set next to the existing one; nothing is overwritten.
        store.addEmbeddings(doc.id, engine.precision, rows.map((row, index) => ({ rowid: row.rowid, embedding: vectors[index] })));
        post({ type: 'align', precision: engine.precision, remaining: pending.length - 1, updated: store.document(doc.id) });
      });
    } catch (error) {
      if (error.code !== 'preempted') console.warn('Precision alignment failed', doc.fileName, error);
    }
    scheduleAlign();
  }

  async function handle(message) {
    const { type, id } = message;
    if (type === 'cancel') { jobs.get(id)?.abort(); return; }
    const controller = new AbortController();
    jobs.set(id, controller);
    const onStage = (stage) => post({ type: 'stage', id, stage });
    const onProgress = (progress) => post({ type: 'progress', id, progress });
    const background = type === 'align' || type === 'preload' || type === 'preloadReranker';
    if (!background) inflight += 1;
    try {
      let value;
      switch (type) {
        case 'parse': value = await parse(message, controller, onStage, onProgress); break;
        case 'embed': value = await embed(message, controller, onStage, onProgress); break;
        case 'duplicate': value = (await getStore()).findDuplicate(message.spaceId, message.identity) ?? null; break;
        case 'vectors': value = await encodeChildren(message, controller, onStage, onProgress); break;
        case 'search': value = await search(message, controller); break;
        case 'rerank': value = await rerank(message, controller); break;
        // Search worker: the question's vector with its own embedding session (never shared
        // with imports).
        case 'queryVector': value = await queryVector(message.text, message.precision, controller, message.spaceId); break;
        case 'documents': value = (await getStore()).allDocuments(); break;
        case 'remove': value = (await getStore()).removeDocument(message.docId); break;
        case 'dropSpace': value = (await getStore()).dropSpace(message.spaceId); break;
        case 'outline': value = (await getStore()).outline(message.docId); break;
        case 'file': value = (await getStore()).file(message.docId); break;
        // Reader data for Excel / PowerPoint: the stored original parsed here, so the page
        // only lays out cells and slides.
        case 'previewSections': value = await previewSections(message); break;
        case 'formats': value = await formats(); break;
        // Vectors for a list of texts (count only): used by the throughput benchmark.
        case 'encodeMany': value = await withModel(message.precision, async (getEngine) => (await (await getEngine()).encodeBatch(message.texts)).length); break;
        case 'encode': value = await withModel(message.precision, async (getEngine) => Array.from((await (await getEngine()).encodeBatch([message.text]))[0])); break;
        // Startup warm-up of one model, each in its own worker: the embedding model (engine
        // worker) and the reranker (reranker worker). Both stay loaded.
        case 'preload': value = await withModel(message.precision, async (getEngine) => (await getEngine()).precision).catch(() => null); break;
        // A search-sized batch compiles the GPU kernels now, not on the first real query.
        case 'preloadReranker':
          value = await rerank({ precision: message.precision, query: '预热 warm-up', passages: Array(FUNNEL.rerank).fill('预热文本 warm-up passage. '.repeat(40)), maxLength: FUNNEL.rerankTokens, warm: true }, controller).then(() => true, () => false); break;
        case 'align': alignTarget = message.precision; value = true; break;
        default: throw new Error(`Unknown engine request: ${type}`);
      }
      post({ type: 'result', id, value });
    } catch (error) {
      post({ type: 'error', id, error: { code: error.code ?? 'model_failed', message: String(error.message ?? error) } });
    } finally {
      jobs.delete(id);
      if (!background) inflight -= 1;
      scheduleAlign();
    }
  }
  return { handle };
}
