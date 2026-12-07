import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

const HISTORY_LIMIT = 8;
// Typing searches once the user pauses this long; Enter or a suggestion searches at once.
export const TYPE_PAUSE_MS = 450;
const MIN_LIVE = 2;
// A new question shows the skeleton at least this long, so the list never flashes.
export const MIN_SKELETON_MS = 360;
const EMPTY = [];

// Search state lives in a small external store rather than in the page component: a new
// result re-renders only what reads it (search box, result list), not the sidebar, the import
// panel and the library on every keystroke.
function createSearchStore() {
  let query = null;
  let history = {};
  const listeners = new Set();
  const emit = () => listeners.forEach((listener) => listener());
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getQuery: () => query,
    getHistory: () => history,
    setQuery(next) {
      const value = typeof next === 'function' ? next(query) : next;
      if (value === query) return;
      query = value;
      emit();
    },
    setHistory(next) {
      const value = next(history);
      if (value === history) return;
      history = value;
      emit();
    },
  };
}

// One question = one engine call (keywords + vectors → fused candidates → reranker, all in the
// engine) and one change on screen: skeleton → the final, reranked results. Nothing earlier is
// shown, so results never appear while it is still searching and are never replaced.
//   type(text)    after TYPE_PAUSE_MS without typing. A search for an older text that is still
//                 running is cancelled at the next keystroke (it frees the models at once).
//   submit(text)  Enter / suggestion: at once. A search already running for this text (the
//                 typing pause started it) is kept, not started again. An answer on screen is
//                 only revealed, unless the index changed since it was found (documents added
//                 or deleted): then the question is searched again.
// query = { text, id, state: 'loading' | 'done' | 'error', cards, terms, warmup, generation, … }
//   warmup: the reranker wasn't loaded when the search started (the first search after
//   opening), so the wait is longer; the status line says why.
// A version number lets only the latest question write to the screen.
export function useSearch({ engine, spaceId, precision }) {
  const [store] = useState(createSearchStore);
  const history = useSyncExternalStore(store.subscribe, () => store.getHistory()[spaceId] ?? EMPTY);
  const version = useRef(0);
  const typing = useRef(0);
  const running = useRef(null); // { id, text, handle }
  const setQuery = store.setQuery;
  const indexVersion = () => engine.indexVersion?.() ?? 0;

  const stopRunning = () => {
    running.current?.handle?.cancel();
    running.current = null;
  };
  const reset = useCallback(() => {
    version.current += 1;
    clearTimeout(typing.current);
    stopRunning();
    store.setQuery(null);
  }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(reset, [spaceId, reset]);
  useEffect(() => () => { clearTimeout(typing.current); stopRunning(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Which documents each remembered question was answered from: when they are all deleted the
  // question is forgotten too (a suggestion must always lead somewhere).
  const sources = useRef(new Map());
  const remember = (text, cards) => {
    if (cards?.length) sources.current.set(`${spaceId}\n${text}`, new Set(cards.map((card) => card.docId)));
    store.setHistory((previous) => {
      const list = previous[spaceId] ?? [];
      if (list[0] === text) return previous;
      return { ...previous, [spaceId]: [text, ...list.filter((item) => item !== text)].slice(0, HISTORY_LIMIT) };
    });
  };
  // The answer on screen is still valid for this text: same question, precision and index.
  const answered = (current, text) => current?.text === text && current.state === 'done' && current.precision === precision && current.generation === indexVersion();

  // Nothing replaces the skeleton before `gate`, so it shows at least MIN_SKELETON_MS.
  const gate = useRef(0);
  const held = useRef(0);
  const after = (id, apply) => {
    clearTimeout(held.current);
    const wait = gate.current - performance.now();
    if (wait <= 0) { apply(); return; }
    held.current = setTimeout(() => { if (id === version.current) apply(); }, wait);
  };

  function start(text, reveal) {
    stopRunning();
    const id = ++version.current;
    const generation = indexVersion();
    gate.current = performance.now() + MIN_SKELETON_MS;
    setQuery({ text, id, state: 'loading', cards: [], terms: [], reveal: reveal ? id : null, warmup: !engine.rerankerReady?.(precision) });
    const handle = engine.search({ spaceId, text, mode: 'full', precision });
    const entry = { id, text, handle };
    running.current = entry;
    const live = () => id === version.current;
    const finish = () => { if (running.current === entry) running.current = null; };
    handle.promise.then((result) => {
      if (!live()) return;
      finish();
      after(id, () => setQuery((current) => ({ text, id, state: 'done', precision, generation, reveal: current?.reveal ?? null, ...result })));
      remember(text, result.cards);
    }, (error) => {
      if (!live()) return;
      finish();
      if (error.code !== 'cancelled') after(id, () => setQuery((current) => ({ ...current, text, id, state: 'error', code: error.code ?? 'model_failed' })));
    });
  }

  function type(raw) {
    const text = raw.trim();
    clearTimeout(typing.current);
    if (text.length < MIN_LIVE) {
      version.current += 1;
      stopRunning();
      setQuery(null);
      return;
    }
    // A search for an older text is still running: stop it now. The skeleton (if showing) now
    // stands for the new text, which is searched once the user pauses.
    if (running.current && running.current.text !== text) {
      version.current += 1;
      stopRunning();
      setQuery((current) => (current?.state === 'loading' ? { ...current, text, id: version.current } : current));
    }
    typing.current = setTimeout(() => {
      if (running.current?.text === text || answered(store.getQuery(), text)) return;
      start(text, false);
    }, TYPE_PAUSE_MS);
  }

  function submit(raw) {
    const text = raw.trim();
    if (!text) return;
    clearTimeout(typing.current);
    const current = store.getQuery();
    // Already being searched (the typing pause started it): keep it, only ask to reveal it.
    if (running.current?.text === text) {
      setQuery((query) => (query ? { ...query, reveal: query.id } : query));
      return;
    }
    if (answered(current, text)) {
      const id = ++version.current;
      setQuery({ ...current, id, reveal: id });
      remember(text);
      return;
    }
    start(text, true);
  }

  // The returned object keeps its identity until the history changes (its methods always run
  // the latest code), so memoized components that take `search` don't re-render with the page.
  const impl = {
    type,
    submit,
    reset,
    // A deleted document disappears from the visible results without re-running the query.
    dropDocument(documentId) {
      setQuery((current) => current && { ...current, cards: (current.cards ?? []).filter((card) => card.docId !== documentId) });
      const forget = [];
      for (const [key, docs] of sources.current) {
        if (!docs.delete(documentId) || docs.size) continue;
        sources.current.delete(key);
        const [space, text] = key.split('\n');
        forget.push([space, text]);
      }
      if (forget.length) store.setHistory((old) => {
        const next = { ...old };
        for (const [space, text] of forget) next[space] = (next[space] ?? []).filter((item) => item !== text);
        return next;
      });
    },
    forgetSpace: (id) => store.setHistory((old) => { const next = { ...old }; delete next[id]; return next; }),
  };
  const latest = useRef(impl);
  latest.current = impl;
  const [methods] = useState(() => Object.fromEntries(Object.keys(impl).map((name) => [name, (...args) => latest.current[name](...args)])));
  return useMemo(() => ({ store, history, ...methods }), [store, history, methods]);
}

const identity = (query) => query;
// The current query (or a value derived from it; `select` must return a stable value, e.g. a
// boolean or a field).
export function useSearchQuery(search, select = identity) {
  return useSyncExternalStore(search.store.subscribe, () => select(search.store.getQuery()));
}
