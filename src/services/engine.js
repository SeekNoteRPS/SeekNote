import { KnowledgeError } from '../core/contracts.js';
import { reportModelDownload } from '../lib/modelEvents.js';
import { record } from '../lib/perfLog.js';
import { FUNNEL, applyRerank, toCards, weighScores } from '../core/retrieval.js';

// Page-side client of the local engine (services/engineRuntime.js), hosted in module workers:
//   one engine worker      SQLite index: duplicates, commits, lookups (no model work)
//   1–2 encoder workers    gte embedding sessions for imports (one lane each, see embedLanes)
//   one query worker       gte embedding session for questions only
//   one reranker worker    gte reranker session (scores search candidates)
//   N parse workers        file parsing (PDF, Office, Markdown, …) running in parallel
// Every worker runs the same runtime and loads the model only when asked to embed, so a parse
// worker stays light. If workers can't start, the runtime is loaded into the page instead and
// behaviour stays identical (`?engine=inline` forces this).
//
// status: { state: 'idle' | 'loading' | 'ready' | 'error', precision, mode: 'worker' | 'inline', parsers }

// Up to 6 files parsed at once, leaving two cores for the page and the inference worker.
export const defaultParseConcurrency = () => Math.max(1, Math.min(6, (globalThis.navigator?.hardwareConcurrency ?? 4) - 2));

export function createEngine({ forceInline = false, parseConcurrency = defaultParseConcurrency() } = {}) {
  const pending = new Map();
  const listeners = new Set();
  let status = { state: 'idle', precision: null, mode: 'worker', parsers: parseConcurrency, device: null, fallback: null, persistent: null, align: null };
  const events = new Set();
  let sequence = 0;
  let inline = null;
  let main = null;
  const parsers = [];
  let lastFull = null;
  let ranker = null; // cross-encoder worker
  let querier = null; // question-vector worker
  const encoders = []; // import encoder workers, one per embedding lane
  let encoder = null; // encoders[0], kept for the terminate lists
  // 'idle' (not requested) → 'loading' → 'ready' | 'failed'. Only 'loading' skips the
  // reranker; 'idle' and 'failed' still try it per search (it loads on demand, or reports).
  let rankerState = 'idle';
  let rankerPrecision = null; // the precision rankerState is about
  // Full-search results by space + precision + text; any change to the index clears them.
  const results = new Map();
  let indexGeneration = 0;
  const INDEX_CHANGES = new Set(['embed', 'remove', 'dropSpace']);
  const indexChanged = () => { indexGeneration += 1; results.clear(); };

  const setStatus = (patch) => {
    status = { ...status, ...patch };
    listeners.forEach((listener) => listener());
  };

  function receive(message, host) {
    const request = pending.get(message.id);
    switch (message.type) {
      case 'hello': if (host) host.ready = true; break;
      case 'perf': record(message.entry); break;
      case 'download': reportModelDownload(message.job); break;
      case 'session':
        // Model state shown in the UI is the first import encoder's (it loads the model the
        // user picked); the search worker's and the second encoder's sessions load quietly.
        if (host && host !== (encoders[0] ?? main)) break;
        setStatus({ state: message.state === 'fallback' ? 'loading' : message.state, precision: message.precision, ...(message.device ? { device: message.device } : {}), ...(message.state === 'fallback' ? { fallback: { from: message.from, to: message.precision, reason: message.reason } } : {}) });
        events.forEach((listener) => listener(message));
        break;
      case 'storage': setStatus({ persistent: message.persistent, ...(message.cleared ? { indexCleared: true } : {}) }); events.forEach((listener) => listener(message)); break;
      case 'align':
        if (message.updated) indexChanged();
        setStatus({ align: { precision: message.precision, remaining: message.remaining } });
        events.forEach((listener) => listener(message));
        break;
      case 'stage': request?.onStage?.(message.stage); break;
      case 'progress': request?.onProgress?.(message.progress); break;
      case 'result':
      case 'error':
        if (!request) break;
        pending.delete(message.id);
        if (request.host) request.host.load -= 1;
        if (message.type === 'result' && INDEX_CHANGES.has(request.message.type)) indexChanged();
        if (message.type === 'result') request.resolve(message.value);
        else request.reject(new KnowledgeError(message.error.code, message.error.message));
        break;
      default: break;
    }
  }

  // In-page host: same runtime, messages delivered asynchronously like a worker would.
  function inlineHost() {
    inline ??= import('./engineRuntime.js').then(({ createEngineRuntime }) => createEngineRuntime({
      post: (message) => queueMicrotask(() => receive(message, null)),
      origin: window.location.origin,
      forwardDownloads: false,
      loadModule: (url) => import(/* @vite-ignore */ url),
    }));
    return { load: 0, ready: true, post: (message) => inline.then((runtime) => runtime.handle(message)) };
  }

  function goInline() {
    if (status.mode === 'inline') return;
    for (const host of [main, ranker, querier, ...encoders, ...parsers]) host?.worker?.terminate();
    const host = inlineHost();
    encoders.length = 0;
    encoder = null;
    main = host;
    ranker = null;
    querier = null;
    parsers.length = 0;
    setStatus({ mode: 'inline', parsers: 1 });
    // Requests sent to workers that never came up are replayed in the page.
    for (const request of pending.values()) { request.host = host; host.post(request.message); }
  }

  function spawn(name) {
    // Vite bundles the worker only when new Worker(new URL(...), { type }) is written inline.
    const worker = new Worker(new URL('../workers/engine.worker.js', import.meta.url), { type: 'module', name });
    const host = { worker, load: 0, ready: false, post: (message) => worker.postMessage(message) };
    worker.onmessage = (event) => receive(event.data, host);
    worker.onerror = (event) => {
      if (host.ready) return;
      event.preventDefault?.();
      console.warn('Engine worker unavailable, running in the page instead', event.message);
      goInline();
    };
    return host;
  }

  if (forceInline || typeof Worker === 'undefined') goInline();
  else {
    try { main = spawn('seeknote-engine'); } catch (error) { console.warn('Engine worker unavailable', error); goInline(); }
  }
  // Leaving the page releases the database (OPFS access handles) right away for the next load.
  globalThis.addEventListener?.('pagehide', () => { for (const host of [main, ranker, querier, ...encoders, ...parsers]) host?.worker?.terminate(); });

  // The reranker has its own worker: loading or scoring never waits on the embedding model
  // (imports, query vectors) and vice versa.
  // Import encoders: one worker per embedding lane, each with its own session. The engine
  // worker itself never runs import inference, so it always answers index lookups at once
  // (on the CPU a batch would block it for a second or more).
  function encoderHost(lane = 0) {
    if (status.mode === 'inline') return main;
    if (!encoders[lane]) {
      try { encoders[lane] = spawn(`seeknote-encoder-${lane + 1}`); } catch { return main; }
      encoder = encoders[0];
    }
    return encoders[lane];
  }
  function rankerHost() {
    if (status.mode === 'inline') return main;
    if (!ranker) {
      try { ranker = spawn('seeknote-reranker'); } catch { return main; }
    }
    return ranker;
  }
  // Question vectors: a worker of their own with its own embedding session. A worker runs one
  // model call at a time, so sharing the reranker's worker made the first question wait for
  // the reranker's load and warm-up (~19 s measured on INT8), and each question wait for the
  // previous one's reranking.
  function queryHost() {
    if (status.mode === 'inline') return main;
    if (!querier) {
      try { querier = spawn('seeknote-query'); } catch { return main; }
    }
    return querier;
  }

  // Parse workers start on first use; the least busy one takes the next file.
  function parseHost() {
    if (status.mode === 'inline') return main;
    if (parsers.length < parseConcurrency) {
      try { parsers.push(spawn(`seeknote-parser-${parsers.length + 1}`)); } catch { return main; }
    }
    return parsers.reduce((best, host) => (host.load < best.load ? host : best));
  }

  function send(host, message, handlers = {}) {
    host.load += 1;
    const promise = new Promise((resolve, reject) => pending.set(message.id, { ...handlers, host, message, resolve, reject }));
    host.post(message);
    return promise;
  }
  const cancelRequest = (id) => {
    const request = pending.get(id);
    request?.host.post({ type: 'cancel', id });
  };
  const job = (host, message, handlers) => ({ promise: send(host, message, handlers), cancel: () => cancelRequest(message.id) });

  return {
    // Read, parse and chunk one file → { identity, parents, children, meta }. Runs in parallel.
    parse({ file, onStage, onProgress }) {
      return job(parseHost(), { type: 'parse', id: `parse-${++sequence}`, file }, { onStage, onProgress });
    },
    // Encode and commit one parsed file (in one transaction) → { document } or { duplicate }.
    // The engine worker checks for duplicates, the lane's encoder worker computes the vectors,
    // then the engine worker commits. Two lanes run at once on the CPU (see embedLanes).
    embed({ file, parsed, spaceId, precision, onStage, onProgress, lane = 0 }) {
      if (status.mode === 'inline') return job(main, { type: 'embed', id: `embed-${++sequence}`, file, parsed, spaceId, precision }, { onStage, onProgress });
      let step = null;
      let cancelled = false;
      const promise = (async () => {
        const duplicate = await send(main, { type: 'duplicate', id: `duplicate-${++sequence}`, spaceId, identity: parsed.identity });
        if (duplicate) return { duplicate };
        if (cancelled) throw new KnowledgeError('cancelled', 'cancelled');
        onStage?.('model');
        step = job(encoderHost(lane), { type: 'vectors', id: `vectors-${++sequence}`, parsed: { children: parsed.children }, spaceId, precision }, { onStage, onProgress });
        const { vectors, precision: used } = await step.promise;
        if (cancelled) throw new KnowledgeError('cancelled', 'cancelled');
        step = job(main, { type: 'embed', id: `embed-${++sequence}`, file, parsed, spaceId, precision: used, vectors }, { onStage, onProgress });
        return step.promise;
      })();
      return { promise, cancel: () => { cancelled = true; step?.cancel(); } };
    },
    // How many files may get vectors at the same time. A second session only pays off on the
    // CPU (INT8, measured 1.46× with two sessions); on the GPU two sessions are slower (0.85×).
    embedLanes(precision) {
      const cores = globalThis.navigator?.hardwareConcurrency ?? 4;
      // Measurements only: seeknote:embed-lanes = 1 | 2 overrides the choice.
      const forced = Number(globalThis.localStorage?.getItem('seeknote:embed-lanes'));
      if (forced === 1 || forced === 2) return status.mode === 'worker' ? forced : 1;
      return status.mode === 'worker' && precision === 'INT8' && !status.fallback && cores >= 8 ? 2 : 1;
    },
    // mode 'lexical' (FTS5 only, instant) or 'full' (vector + BM25 → RRF in the engine worker,
    // then the cross-encoder in the reranker worker). The answer is the reranked order only;
    // the fused candidates are an internal step, never returned on their own. A new full search
    // cancels the previous one, so queries typed in a row don't queue up behind each other.
    // Finished results are cached until the index changes.
    search({ spaceId, text, mode, precision }) {
      const message = { type: 'search', id: `search-${++sequence}`, spaceId, text, mode, precision };
      if (mode !== 'full') return job(main, message);
      lastFull?.cancel();
      const cacheKey = `${spaceId}\n${precision}\n${text.replace(/\s+/g, ' ').trim()}`;
      if (results.has(cacheKey)) return { promise: Promise.resolve(results.get(cacheKey)), cancel: () => { } };
      const generation = indexGeneration;
      let cancelled = false;
      let step = null;
      const stop = () => { if (cancelled) throw new KnowledgeError('cancelled', 'cancelled'); };
      const promise = (async () => {
        const started = performance.now();
        // 1. The question's vector in the query worker (its own session, never queued behind an
        //    import's batches or the reranker). 2. Index lookups in the engine worker (ms).
        let qv = null;
        const searcher = queryHost();
        if (searcher !== main) {
          try {
            step = job(searcher, { type: 'queryVector', id: `query-${++sequence}`, spaceId, text: text.replace(/\s+/g, ' ').trim(), precision });
            qv = await step.promise;
          } catch (error) {
            stop();
            qv = null; // the engine worker computes it instead
          }
          stop();
        }
        step = job(main, qv ? { ...message, vector: qv.vector, used: qv.used, backend: qv.backend } : message);
        const found = await step.promise;
        stop();
        const { query, terms } = found;
        const rows = found.rows.slice(0, FUNNEL.rerank);
        if (!rows.length) return { mode, cards: [], terms, reranked: true, candidates: 0, belowThreshold: 0 };
        record({ stage: 'query.fused', ms: performance.now() - started, space: spaceId, backend: found.backend, precision: found.precision, items: rows.length });
        let kept;
        let weak = false;
        let reranked = true;
        const rerankStart = performance.now();
        // Right after opening, the reranker may still be loading: the search waits for it.
        // Only if it fails is the fused order the answer (marked, see results.noReranker).
        try {
          step = job(rankerHost(), { type: 'rerank', id: `rerank-${++sequence}`, precision: found.precision, query, passages: rows.map((row) => row.indexed), maxLength: FUNNEL.rerankTokens });
          const scores = await step.promise;
          stop();
          if (rankerState !== 'ready' || rankerPrecision !== found.precision) { rankerState = 'ready'; rankerPrecision = found.precision; } // loaded on demand by a search
          kept = applyRerank(rows, weighScores(rows, scores, query));
          weak = Boolean(kept.weak);
          record({ stage: 'query.rerank', ms: performance.now() - rerankStart, space: spaceId, backend: found.backend, precision: found.precision, items: rows.length });
        } catch (error) {
          stop();
          // Without the cross-encoder the fused order still stands.
          console.warn('Reranker unavailable, using fused order', error);
          reranked = false;
          kept = rows.slice(0, FUNNEL.final);
        }
        record({ stage: 'query.total', ms: performance.now() - started, space: spaceId, backend: found.backend, precision: found.precision });
        const result = { mode, cards: toCards(kept), terms, reranked, weak, candidates: rows.length, belowThreshold: reranked && !weak ? rows.length - kept.length : 0 };
        if (reranked && generation === indexGeneration) {
          results.set(cacheKey, result);
          if (results.size > 100) results.delete(results.keys().next().value);
        }
        return result;
      })();
      const handle = { promise, cancel: () => { cancelled = true; step?.cancel(); } };
      lastFull = handle;
      promise.catch(() => { }).finally(() => { if (lastFull === handle) lastFull = null; });
      return handle;
    },
    // Loads the reranker in its worker ahead of the first search; searches use it once ready.
    // Loads the import encoder's session ahead of the first import.
    preloadEncoder(precision) {
      return send(encoderHost(0), { type: 'preload', id: `preload-${++sequence}`, precision });
    },
    // Whether the reranker is loaded: a search's final ranking then follows within a second or
    // two; otherwise it may take as long as the model needs to load.
    rerankerReady: (precision) => rankerState === 'ready' && (!precision || rankerPrecision === precision),
    // Changes whenever the index does (import, delete, precision alignment): an answer computed
    // before is out of date.
    indexVersion: () => indexGeneration,
    // The question encoder's session (query worker); inline, the engine's own session serves.
    preloadQuery(precision) {
      if (queryHost() === main) return Promise.resolve(null);
      return send(queryHost(), { type: 'preload', id: `preload-${++sequence}`, precision });
    },
    // Per precision: switching the model loads the reranker of the new one (the worker then
    // holds that session; the old one is released).
    preloadReranker(precision) {
      if (rankerPrecision === precision && (rankerState === 'ready' || rankerState === 'loading')) return Promise.resolve(rankerState === 'ready');
      rankerPrecision = precision;
      rankerState = 'loading';
      return send(rankerHost(), { type: 'preloadReranker', id: `preloadReranker-${++sequence}`, precision }).then((ok) => {
        if (rankerPrecision !== precision) return ok; // switched again meanwhile
        rankerState = ok ? 'ready' : 'failed';
        if (ok) results.clear(); // answers found without the reranker may now be reranked
        return ok;
      }, (error) => { if (rankerPrecision === precision) rankerState = 'failed'; throw error; });
    },
    // documents · remove · dropSpace · outline · file · preloadReranker · align
    request(type, payload = {}) {
      return send(main, { type, id: `${type}-${++sequence}`, ...payload });
    },
    onEvent(listener) {
      events.add(listener);
      return () => events.delete(listener);
    },
    // One query vector ("query: " prefix is added by the caller).
    encode(precision, text) {
      return send(main, { type: 'encode', id: `encode-${++sequence}`, precision, text });
    },
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

let shared = null;
export function getEngine() {
  shared ??= createEngine({ forceInline: new URLSearchParams(window.location.search).get('engine') === 'inline' });
  // Dev builds only: lets the browser tests query the page's own engine.
  if (import.meta.env?.DEV) globalThis.__seeknoteEngine = shared;
  return shared;
}
