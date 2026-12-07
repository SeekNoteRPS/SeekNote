// Page-side view of the persistent index. The documents themselves (parents, children,
// vectors, FTS rows, PDF bytes) live in SQLite inside the engine worker; the page keeps only
// their metadata for the library, counts and the sidebar, loaded once at startup and updated
// as documents are committed, removed or re-embedded.
//   document = { id, spaceId, fileName, hash, size, format, precisions, addedAt, chunks, parents, meta }
//   precisions: the vector sets stored for it (e.g. ['FP16', 'INT8']); switching the inference
//   precision only adds a set, it never replaces one.
export function createLibrary({ engine }) {
  const bySpace = new Map();
  const listeners = new Set();
  let version = 0;
  let ready = false;
  let error = null;

  const changed = () => { version += 1; listeners.forEach((listener) => listener()); };
  const list = (spaceId) => bySpace.get(spaceId) ?? [];
  function put(document) {
    const items = list(document.spaceId).filter((item) => item.id !== document.id);
    bySpace.set(document.spaceId, [document, ...items].sort((a, b) => b.addedAt - a.addedAt));
  }

  const load = engine.request('documents').then((documents) => {
    for (const document of documents) put(document);
    ready = true;
    changed();
  }).catch((failure) => {
    error = failure;
    ready = true;
    changed();
  });

  // Background alignment added a vector set to a document: take its new state.
  engine.onEvent((message) => {
    if (message.type !== 'align' || !message.updated) return;
    if (list(message.updated.spaceId).some((item) => item.id === message.updated.id)) { put(message.updated); changed(); }
  });

  return {
    load,
    isReady: () => ready,
    loadError: () => error,
    documents: (spaceId) => list(spaceId),
    document: (spaceId, id) => list(spaceId).find((item) => item.id === id) ?? null,
    count: (spaceId) => list(spaceId).length,
    // Documents of a space per stored vector set, e.g. { INT8: 3, FP16: 1 }.
    precisions: (spaceId) => list(spaceId).reduce((counts, item) => { for (const p of item.precisions ?? []) counts[p] = (counts[p] ?? 0) + 1; return counts; }, {}),
    // Documents of a space that have no vectors of `precision` yet (searched with another set).
    missing: (spaceId, precision) => list(spaceId).filter((item) => !(item.precisions ?? []).includes(precision)).length,
    // Committed by the worker; the page only records it.
    add(document) { put(document); changed(); },
    async removeDocument(spaceId, id) {
      bySpace.set(spaceId, list(spaceId).filter((item) => item.id !== id));
      changed();
      await engine.request('remove', { docId: id });
    },
    async dropSpace(spaceId) {
      bySpace.delete(spaceId);
      changed();
      await engine.request('dropSpace', { spaceId });
    },
    outline: (docId) => engine.request('outline', { docId }),
    file: (docId) => engine.request('file', { docId }),
    // Parsed sections of a stored sheet / presentation (for the reader).
    previewSections: (docId, kind) => engine.request('previewSections', { docId, kind }),
    getVersion: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
