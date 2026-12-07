import { KnowledgeError } from '../core/contracts.js';

// Import queue for every knowledge space, and the single source of truth for file status and
// progress. Work runs as a two-stage pipeline shared by the whole page:
//   parse   up to `parseConcurrency` files at once (read + extract text, no model)
//   embed   one file at a time per inference session (two sessions on the CPU, see
//           engine.embedLanes), in the order files finished parsing
// Parsed files wait in a small buffer, so parsing never runs far ahead of embedding. Files
// added to a space while its batch is running join that batch immediately. Each item keeps the
// space and precision it was started with and is committed to exactly that index, whole.
//
// item.status
//   pending    added, not started                 scheduled  waiting for a parse slot
//   parsing    reading / extracting text          parsed     text ready, waiting for vectors
//   embedding  model / chunks / vectors / write   done       committed to the index
//   duplicate  same content already indexed       error      failed, can be retried
//   cancelled  stopped by the user, can be retried
//
// Snapshot (immutable, for useSyncExternalStore):
//   { spaces: { [spaceId]: item[] }, batches: { [spaceId]: batch } }
//   batch = { id, precision, keys, startedAt, finishedAt }
export const itemKey = (file) => JSON.stringify([file.name, file.size, file.lastModified]);
export const WAITING = new Set(['scheduled', 'parsing', 'parsed', 'embedding']);
export const ACTIVE = new Set(['parsing', 'parsed', 'embedding']);
const STARTABLE = new Set(['pending', 'error', 'cancelled']);
const FINISHED = new Set(['done', 'duplicate']);
const RESET = { stage: null, chunks: null, processed: 0, error: null, duplicateOf: null, documentId: null, startedAt: null, finishedAt: null, cancelRequested: false };

// parseConcurrency may be a number or a function (read on every scheduling decision, so it can
// follow the engine, e.g. drop to 1 when parsing falls back to the page thread).
// minRunMs: a file that settles (fails, is a duplicate, finishes) sooner than this after it
// started keeps its running state until then, so a quick retry reads as one change instead of
// the row, its bar and the process button flashing through several states.
// notifyMs: listeners hear about changes at most once per this many ms (the latest state is
// always what getSnapshot returns). Every worker message (a parsed page, an encoded batch) is a
// change; told about each one, the page re-rendered ~20 times a second during an import and
// the main thread was a third busy, which made scrolling stutter. 0 = every change at once.
export function createIngestion({ engine, library, supports = () => true, limitFor = () => Infinity, parseConcurrency = 3, parsedBuffer, onBatchFinished = () => { }, now = Date.now, minRunMs = 0, notifyMs = 0 }) {
  const slots = () => Math.max(1, typeof parseConcurrency === 'function' ? parseConcurrency() : parseConcurrency);
  // Parsed files waiting for vectors hold only their text, so every queued file may be parsed
  // ahead (all of a batch shows progress at once); the cap only guards very large batches.
  const buffer = () => parsedBuffer ?? Math.max(32, slots() * 4);
  let state = { spaces: {}, batches: {} };
  const listeners = new Set();
  const removed = new Set();
  const jobs = new Map();      // `${spaceId}\n${key}` → { job } for running parse / embed
  const parsed = new Map();    // `${spaceId}\n${key}` → { sections, identity } waiting for vectors
  const scheduleOrder = [];    // FIFO of { spaceId, key, seq } waiting for a parse slot
  const embedOrder = [];       // FIFO of { spaceId, key } that finished parsing
  let parsing = 0;
  // Lanes currently encoding (lane 0 = engine worker, 1 = second INT8 session if offered).
  const busyLanes = new Set();
  let batchSequence = 0;

  const id = (spaceId, key) => `${spaceId}\n${key}`;
  // Leading and trailing: a change after a quiet moment is told at once (user actions stay
  // immediate); changes arriving faster are gathered into one notice per notifyMs.
  let notifyTimer = 0;
  let notifiedAt = -Infinity;
  const clock = () => globalThis.performance?.now() ?? Date.now();
  const notify = () => { notifyTimer = 0; notifiedAt = clock(); listeners.forEach((listener) => listener()); };
  const emit = () => {
    if (!notifyMs) { listeners.forEach((listener) => listener()); return; }
    if (notifyTimer) return;
    const wait = notifiedAt + notifyMs - clock();
    if (wait <= 0) notify(); else notifyTimer = setTimeout(notify, wait);
  };
  const itemsOf = (spaceId) => state.spaces[spaceId] ?? [];
  const find = (spaceId, key) => itemsOf(spaceId).find((item) => item.key === key);
  function setItems(spaceId, change) {
    state = { ...state, spaces: { ...state.spaces, [spaceId]: change(itemsOf(spaceId)) } };
  }
  function patch(spaceId, key, values, { silent = false } = {}) {
    if (removed.has(spaceId) || !find(spaceId, key)) return;
    setItems(spaceId, (items) => items.map((item) => (item.key === key ? { ...item, ...values } : item)));
    if (!silent) emit();
  }
  function setBatch(spaceId, batch) {
    const batches = { ...state.batches };
    if (batch) batches[spaceId] = batch; else delete batches[spaceId];
    state = { ...state, batches };
  }
  const isActive = (spaceId) => Boolean(state.batches[spaceId] && !state.batches[spaceId].finishedAt);

  function finishBatchIfIdle(spaceId) {
    const batch = state.batches[spaceId];
    if (!batch || batch.finishedAt) return;
    if (itemsOf(spaceId).some((item) => batch.keys.includes(item.key) && WAITING.has(item.status))) return;
    setBatch(spaceId, { ...batch, finishedAt: now() });
    onBatchFinished(spaceId, summarize(state, spaceId));
  }
  function settle(spaceId, key, values) {
    const startedAt = find(spaceId, key)?.startedAt;
    const wait = minRunMs && startedAt ? minRunMs - (now() - startedAt) : 0;
    if (wait > 0) { setTimeout(() => settleNow(spaceId, key, values), wait); return; }
    settleNow(spaceId, key, values);
  }
  function settleNow(spaceId, key, values) {
    jobs.delete(id(spaceId, key));
    parsed.delete(id(spaceId, key));
    patch(spaceId, key, { ...values, finishedAt: now(), cancelRequested: false }, { silent: true });
    if (!removed.has(spaceId)) finishBatchIfIdle(spaceId);
    emit();
  }
  function fail(spaceId, key, error) {
    const code = error.code ?? 'model_failed';
    settle(spaceId, key, code === 'cancelled'
      ? { status: 'cancelled', error: null }
      : { status: 'error', error: { code, message: String(error.message ?? error) } });
  }

  function schedule(spaceId, keys, precision) {
    if (!keys.length) return 0;
    const batch = isActive(spaceId) ? state.batches[spaceId] : { id: `batch-${++batchSequence}`, precision, keys: [], startedAt: now(), finishedAt: null };
    // A new batch starts from a clean slate: finished items of the previous one stay listed but
    // no longer count towards this batch's progress.
    setBatch(spaceId, { ...batch, keys: [...batch.keys, ...keys.filter((key) => !batch.keys.includes(key))] });
    const usePrecision = batch.precision;
    setItems(spaceId, (items) => items.map((item) => (keys.includes(item.key) ? { ...item, ...RESET, status: 'scheduled', precision: usePrecision } : item)));
    for (const key of keys) scheduleOrder.push({ spaceId, key });
    emit();
    pump();
    return keys.length;
  }

  async function runParse({ spaceId, key }) {
    const item = find(spaceId, key);
    parsing += 1;
    patch(spaceId, key, { status: 'parsing', stage: 'read', startedAt: now() });
    try {
      if (item.file.size > limitFor(item.file.name)) throw new KnowledgeError('file_too_large', item.file.name);
      const job = engine.parse({
        file: item.file,
        onStage: (stage) => patch(spaceId, key, { stage }),
        onProgress: ({ parsePage, parsePages }) => patch(spaceId, key, { parsePage, parsePages }),
      });
      jobs.set(id(spaceId, key), job);
      if (find(spaceId, key)?.cancelRequested) job.cancel();
      const result = await job.promise;
      jobs.delete(id(spaceId, key));
      if (removed.has(spaceId)) return;
      if (find(spaceId, key)?.cancelRequested) throw new KnowledgeError('cancelled', 'cancelled');
      parsed.set(id(spaceId, key), result);
      embedOrder.push({ spaceId, key });
      patch(spaceId, key, { status: 'parsed', stage: null });
    } catch (error) {
      if (!removed.has(spaceId)) fail(spaceId, key, error);
    } finally {
      parsing -= 1;
      pump();
    }
  }

  async function runEmbed({ spaceId, key }, lane = 0) {
    const item = find(spaceId, key);
    const result = parsed.get(id(spaceId, key));
    const { precision, file } = item;
    busyLanes.add(lane);
    try {
      // The engine checks for the same content (also under another name) before any model
      // work, one file at a time, so copies within one batch are caught too; then it encodes
      // and commits the whole document in one transaction.
      patch(spaceId, key, { status: 'embedding', stage: 'model' });
      const job = engine.embed({
        file, parsed: result, spaceId, precision, lane,
        onStage: (stage) => patch(spaceId, key, stage === 'embed' ? { stage, chunks: null, processed: 0 } : { stage }),
        onProgress: ({ chunks, processed }) => patch(spaceId, key, { chunks, processed }),
      });
      jobs.set(id(spaceId, key), job);
      parsed.delete(id(spaceId, key));
      if (find(spaceId, key)?.cancelRequested) job.cancel();
      const outcome = await job.promise;
      if (removed.has(spaceId)) return;
      if (outcome.duplicate) {
        settle(spaceId, key, { status: 'duplicate', stage: null, documentId: outcome.duplicate.id, duplicateOf: outcome.duplicate.fileName });
        return;
      }
      const { document } = outcome;
      library.add(document);
      settle(spaceId, key, { status: 'done', stage: null, chunks: document.chunks, processed: document.chunks, documentId: document.id });
    } catch (error) {
      if (!removed.has(spaceId)) fail(spaceId, key, error);
    } finally {
      jobs.delete(id(spaceId, key));
      busyLanes.delete(lane);
      pump();
    }
  }

  // Start whatever the pipeline has room for: the next parsed file for the embedder, and new
  // parses while slots are free and the parsed buffer isn't full.
  function pump() {
    while (embedOrder.length) {
      const head = embedOrder[0];
      const lanes = Math.max(1, engine.embedLanes?.(find(head.spaceId, head.key)?.precision) ?? 1);
      const lane = [...Array(lanes).keys()].find((n) => !busyLanes.has(n));
      if (lane === undefined) break;
      const next = embedOrder.shift();
      if (find(next.spaceId, next.key)?.status === 'parsed' && parsed.has(id(next.spaceId, next.key))) runEmbed(next, lane);
    }
    while (parsing < slots() && parsed.size < buffer() && scheduleOrder.length) {
      const next = scheduleOrder.shift();
      if (find(next.spaceId, next.key)?.status === 'scheduled') runParse(next);
    }
  }

  function cancelItem(spaceId, item) {
    if (item.status === 'scheduled' || item.status === 'parsed') {
      parsed.delete(id(spaceId, item.key));
      return { ...item, status: 'cancelled', finishedAt: now() };
    }
    if (item.status === 'parsing' || item.status === 'embedding') {
      jobs.get(id(spaceId, item.key))?.cancel();
      return { ...item, cancelRequested: true };
    }
    return item;
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // Unsupported files are skipped; a file already in the list (same name, size, mtime) is
    // kept once. While the space's batch is running, new files join it right away.
    add(spaceId, files) {
      const added = [];
      let skipped = 0;
      let existing = 0;
      const known = new Set(itemsOf(spaceId).map((item) => item.key));
      for (const file of files) {
        const key = itemKey(file);
        if (!supports(file.name)) skipped += 1;
        else if (known.has(key)) existing += 1;
        else {
          known.add(key);
          added.push({ key, file, name: file.name, size: file.size, status: 'pending', precision: null, addedAt: now(), ...RESET });
        }
      }
      if (added.length) {
        setItems(spaceId, (items) => [...items, ...added]);
        if (isActive(spaceId)) schedule(spaceId, added.map((item) => item.key), state.batches[spaceId].precision);
        else emit();
      }
      return { added: added.length, skipped, existing, joined: added.length > 0 && isActive(spaceId) };
    },
    // Start every pending / failed / cancelled item of the space (joins a running batch).
    start(spaceId, precision) {
      return schedule(spaceId, itemsOf(spaceId).filter((item) => STARTABLE.has(item.status)).map((item) => item.key), precision);
    },
    retry(spaceId, key, precision) {
      const item = find(spaceId, key);
      return item && STARTABLE.has(item.status) ? schedule(spaceId, [key], precision) : 0;
    },
    // Stops this space's running files (nothing is committed) and unschedules the rest.
    cancel(spaceId) {
      setItems(spaceId, (items) => items.map((item) => cancelItem(spaceId, item)));
      finishBatchIfIdle(spaceId);
      emit();
    },
    remove(spaceId, key) {
      const item = find(spaceId, key);
      if (!item || WAITING.has(item.status)) return false;
      setItems(spaceId, (items) => items.filter((entry) => entry.key !== key));
      const batch = state.batches[spaceId];
      if (batch) setBatch(spaceId, { ...batch, keys: batch.keys.filter((entry) => entry !== key) });
      emit();
      return true;
    },
    // which: 'finished' removes done / duplicate items, 'all' everything that isn't waiting.
    clear(spaceId, which = 'all') {
      const keep = (item) => WAITING.has(item.status) || (which === 'finished' && !FINISHED.has(item.status));
      const kept = itemsOf(spaceId).filter(keep);
      setItems(spaceId, () => kept);
      const batch = state.batches[spaceId];
      if (batch?.finishedAt && !kept.some((item) => batch.keys.includes(item.key))) setBatch(spaceId, null);
      emit();
    },
    // Deleting a space: stop its work, forget its items, and ignore anything that arrives late.
    dropSpace(spaceId) {
      removed.add(spaceId);
      for (const item of itemsOf(spaceId)) {
        jobs.get(id(spaceId, item.key))?.cancel();
        parsed.delete(id(spaceId, item.key));
      }
      const spaces = { ...state.spaces };
      delete spaces[spaceId];
      state = { ...state, spaces };
      setBatch(spaceId, null);
      emit();
      pump();
    },
  };
}

// ---------- Selectors ----------
export const isBusy = (snapshot) => Object.values(snapshot.spaces).some((items) => items.some((item) => WAITING.has(item.status)));
export const isWorking = (items = []) => items.some((item) => ACTIVE.has(item.status));
export const pendingCount = (items = []) => items.filter((item) => !FINISHED.has(item.status)).length;
export const startableCount = (items = []) => items.filter((item) => STARTABLE.has(item.status)).length;
export const finishedCount = (items = []) => items.filter((item) => FINISHED.has(item.status)).length;

// Progress of the space's current (or last) batch. `fraction` counts settled files plus the
// embedding file's real chunk progress.
export function summarize(snapshot, spaceId) {
  const batch = snapshot.batches[spaceId];
  if (!batch) return null;
  const items = (snapshot.spaces[spaceId] ?? []).filter((item) => batch.keys.includes(item.key));
  const count = (status) => items.filter((item) => item.status === status).length;
  const embeddingItems = items.filter((item) => item.status === 'embedding');
  const embeddingItem = embeddingItems[0] ?? null;
  const parsingItems = items.filter((item) => item.status === 'parsing');
  const settled = items.filter((item) => !WAITING.has(item.status)).length;
  const embedPart = embeddingItems.reduce((sum, item) => sum + (item.chunks ? item.processed / item.chunks : 0), 0);
  return {
    id: batch.id,
    precision: batch.precision,
    active: !batch.finishedAt,
    total: items.length,
    settled,
    position: Math.min(items.length, settled + embeddingItems.length),
    embeddingCount: embeddingItems.length,
    done: count('done'),
    duplicates: count('duplicate'),
    failed: count('error'),
    cancelled: count('cancelled'),
    waiting: count('scheduled'),
    parsing: parsingItems.length,
    parsed: count('parsed'),
    embedding: embeddingItem,
    // The file to show stage by stage: the one getting vectors, else one being parsed.
    running: embeddingItem ?? parsingItems[0] ?? null,
    chunks: items.reduce((sum, item) => sum + (item.status === 'done' ? item.chunks ?? 0 : 0), 0),
    fraction: items.length ? Math.min(1, (settled + embedPart) / items.length) : 0,
    startedAt: batch.startedAt,
    finishedAt: batch.finishedAt,
  };
}
