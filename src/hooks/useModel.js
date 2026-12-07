import { useCallback, useEffect, useRef, useState } from 'react';
import { modelConfig } from '../config/model.js';
import { cacheStatus, downloadModel, readFromCache, removeModel, requestPersistence, storageInfo } from '../lib/modelCache.js';
import { record } from '../lib/perfLog.js';
import { observeModelDownload } from '../lib/modelEvents.js';

const PRECISIONS = modelConfig.weights.map((weight) => weight.precision);
const CHOICE_KEY = 'seeknote:model-choice';

function loadChoice() {
  try {
    const saved = localStorage.getItem(CHOICE_KEY);
    return PRECISIONS.includes(saved) ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

// Shared model state.
// - choice: 'auto' (follow the backend's recommendation) or a precision the user picked;
//   `weight` is the one that will actually be loaded.
// - cache status per precision, the running download, and storage persistence.
// Download and cache-read timings go to the performance log.
export function useModel() {
  const backend = 'wasm';
  const recommended = modelConfig.precisionByBackend[backend];
  const [choice, setChoiceState] = useState(loadChoice);
  const precision = choice === 'auto' ? recommended : choice;
  const weight = modelConfig.weights.find((item) => item.precision === precision) ?? null;
  const [cached, setCached] = useState({});
  const [job, setJob] = useState(null); // { precision, loaded, total }
  const [error, setError] = useState(null); // { precision, message }
  const [storage, setStorage] = useState({ persisted: false, canPersist: false, usage: 0, quota: 0 });
  const controller = useRef(null);
  useEffect(() => observeModelDownload(setJob), []);

  const refresh = useCallback(async () => {
    const entries = await Promise.all(PRECISIONS.map(async (item) => [item, (await cacheStatus(item)).complete]));
    setCached(Object.fromEntries(entries));
    setStorage(await storageInfo());
  }, []);

  useEffect(() => { refresh().catch(() => { }); }, [refresh]);

  const setChoice = useCallback((next) => {
    const value = PRECISIONS.includes(next) ? next : 'auto';
    setChoiceState(value);
    try { localStorage.setItem(CHOICE_KEY, value); } catch { /* keep in memory */ }
  }, []);

  const download = useCallback(async (target) => {
    if (controller.current) return;
    controller.current = new AbortController();
    setError(null);
    setJob({ precision: target, loaded: 0, total: 0 });
    try {
      const started = performance.now();
      const { downloaded } = await downloadModel(target, {
        signal: controller.current.signal,
        onProgress: ({ loaded, total }) => setJob({ precision: target, loaded, total }),
      });
      if (downloaded > 0) record({ stage: 'model.download', ms: performance.now() - started, backend, precision: target, bytes: downloaded });
      // Verify the cache by reading it back once; this is also the per-session read cost.
      const readStart = performance.now();
      const bytes = await readFromCache(target);
      record({ stage: 'model.read', ms: performance.now() - readStart, backend, precision: target, bytes });
      const info = await storageInfo();
      if (!info.persisted && info.canPersist) await requestPersistence();
    } catch (failure) {
      if (failure?.name !== 'AbortError') setError({ precision: target, message: String(failure?.message ?? failure) });
    } finally {
      controller.current = null;
      setJob(null);
      refresh().catch(() => { });
    }
  }, [backend, refresh]);

  const cancel = useCallback(() => controller.current?.abort(), []);

  const remove = useCallback(async (target) => {
    await removeModel(target);
    await refresh();
  }, [refresh]);

  const persist = useCallback(async () => {
    await requestPersistence();
    await refresh();
  }, [refresh]);

  return { choice, setChoice, recommended, precision, weight, cached, job, error, storage, download, cancel, remove, persist, refresh };
}
