import { KnowledgeError } from './contracts.js';
import { deviceFor } from './device.js';
import { encodeGte, scoreGte } from './gte-inference.js';
import { modelConfig } from '../config/model.js';
import { cacheStatus, downloadModel, openModelCache, serverStatus } from '../lib/modelCache.js';
import { record } from '../lib/perfLog.js';
import { reportModelDownload } from '../lib/modelEvents.js';

// Local inference for the two gte models.
//   embedding  gte-multilingual-base: stays loaded once used; CLS pooling, first 384 of 768
//              dimensions re-normalized; batches of `weight.batch` (32 GPU / 8 CPU); no prefixes.
//   reranker   gte-multilingual-reranker-base: preloaded in its own worker (or on first search), released
//              after RERANKER_IDLE_MS without a search.
// Every new session runs a multilingual warm-up sentence; non-finite output (FP16 driver or
// overflow problems) disposes the session and raises `fp16_unstable`, so the caller can fall
// back to INT8. All model work is serialized: one operation uses the sessions at a time.
export const RERANKER_IDLE_MS = 30 * 60 * 1000;

let transformers = null;
let embedSession = null;
let rerankSession = null;
let tokenizerPromise = null;
let queue = Promise.resolve();
let idleTimer = null;

const weightOf = (precision) => {
  const weight = modelConfig.weights.find((item) => item.precision === precision);
  if (!weight) throw new KnowledgeError('model_failed', `Unsupported model precision: ${precision}`);
  return weight;
};

async function library() {
  if (transformers) return transformers;
  const module = await import('@huggingface/transformers');
  const { env } = module;
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/models/';
  env.useBrowserCache = false;
  // Browser copies (if any) are read through the custom cache; files on the local server are
  // fetched directly on a cache miss and are not copied into browser storage.
  env.useCustomCache = typeof caches !== 'undefined';
  if (env.useCustomCache) {
    const cache = await openModelCache();
    env.customCache = { match: (url) => cache.match(url), put: async () => { } };
  }
  env.backends.onnx.wasm.wasmPaths = '/runtime/';
  // Multi-threaded WASM when the page is cross-origin isolated (SharedArrayBuffer available);
  // a few cores stay free for the parse workers and the page.
  const cores = globalThis.navigator?.hardwareConcurrency ?? 2;
  env.backends.onnx.wasm.numThreads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, cores - 2)) : 1;
  env.backends.onnx.wasm.proxy = false;
  env.backends.onnx.logLevel = 'error';
  // gte's custom "new" architecture loads through transformers.js' base-class path by design;
  // only errors are reported (a failed warm-up still raises and falls back).
  env.logLevel = module.LogLevel?.ERROR ?? 40;
  transformers = module;
  return module;
}

// Each queued operation starts after a turn of the event loop. Model calls block the worker
// while they run, and chaining the next one straight on (a microtask) left the 'cancel'
// messages that arrived meanwhile unread: cancelled searches then ran their full reranking one
// after the other (seven typed prefixes ≈ 16 s before the real answer). Reading them first
// lets a cancelled operation stop at its own start.
const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));
function serialize(operation) {
  const next = queue.then(nextTurn).then(operation);
  queue = next.catch(() => { });
  return next;
}

// Weights normally come straight from the local server (./model at /models/). Only when it lacks
// them is a copy in browser storage required; then the download path below fills it.
let sourceFor = {};
async function fetchWeights(precision, modelId) {
  const local = await serverStatus(precision, [modelId]);
  if (local.complete) { sourceFor[modelId] = 'server'; return; }
  const cached = await cacheStatus(precision, [modelId]);
  if (cached.complete) { sourceFor[modelId] = 'cache'; return; }
  sourceFor[modelId] = 'cache';
  const started = performance.now();
  try {
    const { downloaded } = await downloadModel(precision, { models: [modelId], onProgress: ({ loaded, total }) => reportModelDownload({ precision, loaded, total, model: modelId }) });
    if (downloaded) record({ stage: 'model.download', ms: performance.now() - started, bytes: downloaded, backend: deviceFor(precision), precision });
  } finally {
    reportModelDownload(null);
  }
}

const finite = (data) => { for (const value of data) if (!Number.isFinite(value)) return false; return true; };

async function createEmbedder(precision) {
  const weight = weightOf(precision);
  const device = deviceFor(precision);
  await fetchWeights(precision, modelConfig.embedding.id);
  const { pipeline } = await library();
  const started = performance.now();
  // Creating the GPU session can fail outright (no adapter, device lost, out of GPU memory):
  // for FP16 that is the same as a failed warm-up, so the caller falls back to INT8.
  const extractor = await pipeline('feature-extraction', modelConfig.embedding.id, { dtype: weight.dtype, device }).catch((error) => {
    throw new KnowledgeError(precision === 'FP16' ? 'fp16_unstable' : 'model_failed', `Session creation failed: ${error?.message ?? error}`, { cause: error });
  });
  record({ stage: 'model.load', ms: performance.now() - started, backend: device, precision });
  const run = (texts) => encodeGte(extractor, texts);
  // Warm-up doubles as the NaN / overflow check for this precision on this device.
  try {
    const [probe] = await run([modelConfig.warmup]);
    if (!finite(probe)) throw new Error('non-finite');
  } catch (error) {
    await extractor.dispose?.();
    throw new KnowledgeError(precision === 'FP16' ? 'fp16_unstable' : 'model_failed', `Warm-up failed: ${error.message ?? error}`, { cause: error });
  }
  const session = {
    precision, device, batch: weight.batch,
    dispose: () => extractor.dispose?.(),
    countTokens: (text) => extractor.tokenizer.encode(text).length,
    async encodeBatch(texts, { onBatch } = {}) {
      const vectors = [];
      const outer = !encoding;
      if (outer) encoding = session;
      try {
        for (let start = 0; start < texts.length; start += weight.batch) {
          let part;
          try { part = await run(texts.slice(start, start + weight.batch)); }
          catch (error) {
            if (error instanceof KnowledgeError) throw error;
            throw new KnowledgeError('model_failed', 'Local model inference failed', { cause: error });
          }
          vectors.push(...part);
          onBatch?.(vectors.length, texts.length);
          // Queries waiting on a long document run here, between two batches.
          if (outer) await drainUrgent(session);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } finally {
        if (outer) { encoding = null; await drainUrgent(session); }
      }
      return vectors;
    },
    async encode(text) { return Array.from((await this.encodeBatch([text]))[0]); },
  };
  return session;
}

async function createReranker(precision) {
  const device = deviceFor(precision);
  const weight = weightOf(precision);
  await fetchWeights(precision, modelConfig.reranker.id);
  const { AutoTokenizer, AutoModel } = await library();
  const started = performance.now();
  const tokenizer = await AutoTokenizer.from_pretrained(modelConfig.reranker.id);
  const model = await AutoModel.from_pretrained(modelConfig.reranker.id, { dtype: weight.dtype, device }).catch((error) => {
    throw new KnowledgeError(precision === 'FP16' ? 'fp16_unstable' : 'reranker_failed', `Reranker session creation failed: ${error?.message ?? error}`, { cause: error });
  });
  record({ stage: 'model.load', ms: performance.now() - started, backend: device, precision });
  const score = (query, passages, { maxLength = modelConfig.reranker.maxTokens, signal } = {}) =>
    scoreGte(tokenizer, model, query, passages, { batch: weight.batch, maxLength, signal });
  try {
    const [check] = await score(modelConfig.warmup, [modelConfig.warmup]);
    if (!Number.isFinite(check)) throw new Error('non-finite');
  } catch (error) {
    await model.dispose?.();
    throw new KnowledgeError(precision === 'FP16' ? 'fp16_unstable' : 'model_failed', `Reranker warm-up failed: ${error.message ?? error}`, { cause: error });
  }
  return { precision, device, score, dispose: () => model.dispose?.() };
}

async function ensureEmbedder(precision) {
  if (embedSession?.precision === precision) return embedSession;
  if (embedSession) { const old = embedSession; embedSession = null; await old.dispose(); }
  embedSession = await createEmbedder(precision);
  return embedSession;
}

async function ensureReranker(precision) {
  if (rerankSession?.precision === precision) return rerankSession;
  if (rerankSession) { const old = rerankSession; rerankSession = null; await old.dispose(); }
  rerankSession = await createReranker(precision);
  return rerankSession;
}

function scheduleRerankerRelease() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => serialize(async () => {
    if (!rerankSession) return;
    const old = rerankSession;
    rerankSession = null;
    await old.dispose();
  }), RERANKER_IDLE_MS);
}

// Short urgent work (a query vector) while a document is being encoded with the same session:
// it runs at the next batch boundary instead of after the whole document.
let encoding = null;
const urgent = [];
async function drainUrgent(session) {
  while (urgent.length) {
    const { operation, resolve, reject } = urgent.shift();
    try { resolve(await operation(async () => session)); } catch (error) { reject(error); }
  }
}
export function withEmbedderUrgent(precision, operation) {
  if (encoding?.precision === precision) return new Promise((resolve, reject) => urgent.push({ operation, resolve, reject }));
  return withEmbedder(precision, operation);
}

// operation(getEngine) — getEngine() resolves the embedding session for `precision`.
export function withEmbedder(precision, operation) {
  return serialize(() => operation(async () => {
    try { return await ensureEmbedder(precision); }
    catch (error) {
      if (error instanceof KnowledgeError) throw error;
      console.error('Failed to initialize local model', precision, error);
      throw new KnowledgeError('model_failed', 'Local model initialization failed', { cause: error });
    }
  }));
}

// Scores (query, passage) pairs with the cross-encoder; each call resets the idle timer.
export function withReranker(precision, operation) {
  return serialize(async () => {
    let session;
    try { session = await ensureReranker(precision); }
    catch (error) {
      if (error instanceof KnowledgeError) throw error;
      throw new KnowledgeError('reranker_failed', 'Reranker initialization failed', { cause: error });
    }
    try { return await operation(session); }
    finally { scheduleRerankerRelease(); }
  });
}

export const rerankerLoaded = () => Boolean(rerankSession);

// Tokenizer only (no ONNX session): used by parse workers for token-aware chunking.
export function getTokenizer() {
  tokenizerPromise ??= library().then(({ AutoTokenizer }) => AutoTokenizer.from_pretrained(modelConfig.embedding.id)).catch((error) => {
    tokenizerPromise = null;
    throw new KnowledgeError('model_failed', 'Tokenizer unavailable', { cause: error });
  });
  return tokenizerPromise;
}
