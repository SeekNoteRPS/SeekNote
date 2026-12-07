import test from 'node:test';
import assert from 'node:assert/strict';
import { KnowledgeError } from '../../src/core/contracts.js';
import { createIngestion, summarize, isBusy, pendingCount } from '../../src/services/ingestion.js';
import { createLibrary } from '../../src/services/library.js';

// Page-side library double: records what the engine committed.
function fakeLibrary() {
  const docs = new Map();
  return { add: (doc) => docs.set(doc.spaceId + '/' + doc.id, doc), documents: (spaceId) => [...docs.values()].filter((d) => d.spaceId === spaceId), dropSpace: (spaceId) => { for (const key of [...docs.keys()]) if (key.startsWith(spaceId + '/')) docs.delete(key); } };
}

// Engine double with the real two-stage interface: parse (parallel) and embed (one at a time).
// A file can be held at either stage until released, can fail parsing, and honours
// cancellation like the real runtime. `log` records the order of starts; `stats.peak` the
// highest number of parses running at once, `stats.embedPeak` the same for embeds.
function fakeEngine({ fail = new Set(), hold = new Set(), holdParse = new Set() } = {}) {
  const calls = [];
  const log = [];
  const gates = new Map();
  const stats = { peak: 0, embedPeak: 0 };
  const committed = new Map(); // spaceId → Map(hash → fileName), like the store's dedupe
  let parsing = 0;
  let embedding = 0;
  function job(name, run) {
    let cancelled = false;
    let rejectGate = null;
    const wait = () => new Promise((resolve, reject) => { gates.set(name, resolve); rejectGate = reject; });
    const promise = run(() => cancelled, wait);
    return { promise, cancel: () => { cancelled = true; rejectGate?.(new KnowledgeError('cancelled', 'cancelled')); } };
  }
  return {
    calls, log, stats,
    release: (name) => { gates.get(name)?.(); gates.delete(name); },
    parse({ file, onStage }) {
      return job(`parse:${file.name}`, async (isCancelled, wait) => {
        parsing += 1; stats.peak = Math.max(stats.peak, parsing); log.push(`parse:${file.name}`);
        try {
          onStage('read'); onStage('parse');
          if (holdParse.has(file.name)) await wait();
          if (isCancelled()) throw new KnowledgeError('cancelled', 'cancelled');
          if (fail.has(file.name)) throw new KnowledgeError('parse_failed', 'broken file');
          const text = await file.text();
          return { identity: { id: `${file.name}:${text}`, hash: text }, parents: [], children: [{ indexed: text }], meta: {} };
        } finally { parsing -= 1; }
      });
    },
    embed({ file, parsed, spaceId, precision, onStage, onProgress }) {
      const { identity } = parsed;
      const space = committed.get(spaceId) ?? new Map();
      committed.set(spaceId, space);
      if (space.has(identity.hash)) return { promise: Promise.resolve({ duplicate: { id: identity.id, fileName: space.get(identity.hash) } }), cancel() { } };
      calls.push({ name: file.name, spaceId, precision });
      log.push(`embed:${file.name}`);
      return job(file.name, async (isCancelled, wait) => {
        embedding += 1; stats.embedPeak = Math.max(stats.embedPeak, embedding);
        try {
          onStage('model'); onStage('embed');
          onProgress({ chunks: 2, processed: 0, saved: 0 });
          if (hold.has(file.name)) await wait();
          if (isCancelled()) throw new KnowledgeError('cancelled', 'cancelled');
          onProgress({ chunks: 2, processed: 2, saved: 0 });
          space.set(identity.hash, file.name);
          return { document: { id: identity.id, hash: identity.hash, fileName: file.name, spaceId, precision, addedAt: 1, chunks: 2 } };
        } finally { embedding -= 1; }
      });
    },
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
async function until(condition, label = 'condition') {
  for (let i = 0; i < 200; i++) { if (condition()) return; await tick(); }
  throw new Error(`Timed out waiting for ${label}`);
}
const idle = (ingestion) => until(() => !isBusy(ingestion.getSnapshot()), 'idle queue');
const file = (name, text = name) => new File([text], name, { lastModified: 1 });
function setup(options = {}) {
  const engine = fakeEngine(options);
  const library = fakeLibrary();
  const finished = [];
  const ingestion = createIngestion({ engine, library, parseConcurrency: options.parseConcurrency ?? 3, supports: (name) => !name.endsWith('.exe'), onBatchFinished: (spaceId, summary) => finished.push({ spaceId, summary }) });
  return { engine, library, ingestion, finished };
}
const items = (ingestion, spaceId) => ingestion.getSnapshot().spaces[spaceId] ?? [];
const statuses = (ingestion, spaceId) => items(ingestion, spaceId).map((item) => item.status);

test('mixed batch: successes commit, failures stay retryable, unsupported files are skipped', async () => {
  const { ingestion, library, finished } = setup({ fail: new Set(['bad.doc']) });
  assert.deepEqual(ingestion.add('A', [file('a.txt'), file('bad.doc'), file('x.exe'), file('a.txt')]), { added: 2, skipped: 1, existing: 1, joined: false });
  ingestion.start('A', 'INT8');
  await idle(ingestion);
  const [ok, bad] = items(ingestion, 'A');
  assert.equal(ok.status, 'done'); assert.equal(ok.chunks, 2);
  assert.equal(bad.status, 'error'); assert.equal(bad.error.code, 'parse_failed');
  assert.equal(library.documents('A').length, 1);
  assert.equal(finished.length, 1);
  assert.deepEqual({ done: finished[0].summary.done, failed: finished[0].summary.failed, total: finished[0].summary.total }, { done: 1, failed: 1, total: 2 });
  assert.equal(pendingCount(items(ingestion, 'A')), 1, 'done items no longer count as pending');
});

test('files are parsed in parallel while vectors are created one file at a time', async () => {
  const { ingestion, engine, library } = setup({ hold: new Set(['a.txt']), parseConcurrency: 3 });
  ingestion.add('A', ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((name) => file(name)));
  ingestion.start('A', 'INT8');
  // a.txt holds the embedder; b and c are parsed meanwhile and wait for vectors.
  await until(() => statuses(ingestion, 'A').filter((s) => s === 'parsed').length >= 2, 'parsed buffer');
  assert.equal(statuses(ingestion, 'A')[0], 'embedding');
  assert.ok(engine.stats.peak >= 2, `parses overlapped (peak ${engine.stats.peak})`);
  assert.equal(engine.calls.length, 1, 'only one file is embedding');
  engine.release('a.txt');
  await idle(ingestion);
  assert.equal(engine.stats.embedPeak, 1);
  assert.deepEqual(engine.calls.map((call) => call.name), ['a.txt', 'b.txt', 'c.txt', 'd.txt']);
  assert.equal(library.documents('A').length, 4);
});

test('identical content is skipped before any vectors are made, even under another name', async () => {
  const { ingestion, library, engine } = setup();
  ingestion.add('A', [file('a.txt', 'same body'), file('copy.txt', 'same body')]);
  ingestion.start('A', 'INT8');
  await idle(ingestion);
  assert.deepEqual(statuses(ingestion, 'A'), ['done', 'duplicate']);
  assert.equal(items(ingestion, 'A')[1].duplicateOf, 'a.txt');
  assert.equal(engine.calls.length, 1);
  assert.equal(library.documents('A').length, 1);
});

test('spaces share the embedder in order and each result lands in its own space and precision', async () => {
  const { ingestion, library, engine } = setup({ hold: new Set(['slow.txt']) });
  ingestion.add('A', [file('slow.txt')]);
  ingestion.add('B', [file('b.txt')]);
  ingestion.start('A', 'INT8');
  ingestion.start('B', 'FP16');
  await until(() => statuses(ingestion, 'B')[0] === 'parsed', 'B parsed');
  assert.equal(engine.calls.length, 1, 'B waits for the embedder while A holds it');
  engine.release('slow.txt');
  await idle(ingestion);
  assert.deepEqual(engine.calls.map((call) => [call.name, call.spaceId, call.precision]), [['slow.txt', 'A', 'INT8'], ['b.txt', 'B', 'FP16']]);
  assert.equal(library.documents('A').length, 1);
  assert.equal(library.documents('B').length, 1);
  assert.equal(library.documents('B')[0].precision, 'FP16');
});

test('files added while a batch runs start right away in the same batch', async () => {
  const { ingestion, engine } = setup({ hold: new Set(['first.txt']) });
  ingestion.add('A', [file('first.txt')]);
  ingestion.start('A', 'INT8');
  await until(() => summarize(ingestion.getSnapshot(), 'A')?.embedding?.chunks === 2, 'first embedding');
  assert.equal(summarize(ingestion.getSnapshot(), 'A').fraction, 0);
  const result = ingestion.add('A', [file('second.txt')]);
  assert.equal(result.joined, true);
  assert.equal(summarize(ingestion.getSnapshot(), 'A').total, 2);
  await until(() => statuses(ingestion, 'A')[1] === 'parsed', 'second parsed without pressing start');
  engine.release('first.txt');
  await idle(ingestion);
  const done = summarize(ingestion.getSnapshot(), 'A');
  assert.equal(done.active, false); assert.equal(done.done, 2); assert.equal(done.fraction, 1);
});

test('cancel stops parsing and embedding files without committing and keeps them retryable', async () => {
  const { ingestion, library, engine } = setup({ hold: new Set(['long.txt']), holdParse: new Set(['next.txt']) });
  ingestion.add('A', [file('long.txt'), file('next.txt'), file('third.txt')]);
  ingestion.start('A', 'INT8');
  await until(() => statuses(ingestion, 'A')[0] === 'embedding' && statuses(ingestion, 'A')[1] === 'parsing', 'both stages busy');
  ingestion.cancel('A');
  await idle(ingestion);
  assert.deepEqual(statuses(ingestion, 'A'), ['cancelled', 'cancelled', 'cancelled']);
  assert.equal(library.documents('A').length, 0);
  ingestion.retry('A', items(ingestion, 'A')[2].key, 'INT8');
  await idle(ingestion);
  assert.equal(items(ingestion, 'A')[2].status, 'done');
  assert.equal(library.documents('A').length, 1);
});

test('deleting a space mid-import discards late results and never recreates the space', async () => {
  const { ingestion, library, engine } = setup({ hold: new Set(['late.txt']) });
  ingestion.add('A', [file('late.txt'), file('parsed.txt')]);
  ingestion.start('A', 'INT8');
  await until(() => statuses(ingestion, 'A')[0] === 'embedding', 'embedding');
  library.dropSpace('A');
  ingestion.dropSpace('A');
  engine.release('late.txt');
  await tick(); await tick();
  assert.equal(isBusy(ingestion.getSnapshot()), false);
  assert.equal(ingestion.getSnapshot().spaces.A, undefined);
  assert.equal(library.documents('A').length, 0);
  assert.equal(engine.calls.length, 1, 'the parsed file of the deleted space is never embedded');
});

test('library mirrors the persistent index: loads at startup, follows commits, removals and alignment', async () => {
  const events = new Set();
  const requests = [];
  const engine = {
    request: async (type, payload) => { requests.push([type, payload]); return type === 'documents' ? [{ id: 'd1', spaceId: 'A', fileName: 'kept.pdf', precisions: ['INT8'], addedAt: 1, chunks: 3 }] : true; },
    onEvent: (listener) => { events.add(listener); return () => events.delete(listener); },
  };
  const library = createLibrary({ engine });
  await library.load;
  assert.equal(library.isReady(), true);
  assert.deepEqual(library.documents('A').map((d) => d.fileName), ['kept.pdf'], 'documents survive a reload');
  library.add({ id: 'd2', spaceId: 'A', fileName: 'new.md', precisions: ['FP16'], addedAt: 2, chunks: 1 });
  assert.deepEqual(library.precisions('A'), { FP16: 1, INT8: 1 });
  assert.equal(library.missing('A', 'FP16'), 1);
  // Alignment adds the FP16 set; the INT8 set stays.
  for (const listener of events) listener({ type: 'align', updated: { id: 'd1', spaceId: 'A', fileName: 'kept.pdf', precisions: ['FP16', 'INT8'], addedAt: 1, chunks: 3 } });
  assert.deepEqual(library.precisions('A'), { FP16: 2, INT8: 1 });
  assert.equal(library.missing('A', 'FP16'), 0);
  await library.removeDocument('A', 'd2');
  await library.dropSpace('A');
  assert.equal(library.count('A'), 0);
  assert.deepEqual(requests.map(([type]) => type), ['documents', 'remove', 'dropSpace']);
});
test('two embedding lanes: two parsed files get vectors at the same time, each committed once', async () => {
  const library = fakeLibrary();
  let running = 0;
  let peak = 0;
  const lanes = [];
  const engine = {
    getStatus: () => ({ parsers: 3 }),
    embedLanes: () => 2,
    parse: ({ file }) => ({ promise: Promise.resolve({ identity: { id: file.name, hash: file.name }, parents: [], children: [{}], meta: {} }), cancel() {} }),
    embed: ({ file, spaceId, precision, lane }) => {
      lanes.push(lane);
      running += 1;
      peak = Math.max(peak, running);
      return { promise: new Promise((ok) => setTimeout(() => { running -= 1; ok({ document: { id: file.name, fileName: file.name, spaceId, precisions: [precision], addedAt: 1, chunks: 1 } }); }, 30)), cancel() {} };
    },
  };
  const ingestion = createIngestion({ engine, library, parseConcurrency: 3 });
  ingestion.add('A', ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((name) => new File(['x'], name)));
  ingestion.start('A', 'INT8');
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal(peak, 2, 'two files embedding at once');
  assert.deepEqual([...new Set(lanes)].sort(), [0, 1]);
  assert.equal(library.documents('A').length, 4);
});
