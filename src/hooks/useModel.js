import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { modelConfig } from '../config/model.js';
import { cacheStatus, downloadModel, downloadOnServer, managedModels, removeLegacyCaches, removeModel, removeOnServer, requestPersistence, serverStatus, storageInfo } from '../lib/modelCache.js';
import { record } from '../lib/perfLog.js';
import { observeModelDownload } from '../lib/modelEvents.js';
import { routePrecision } from '../core/device.js';
import { getDevice, subscribeDevice } from '../lib/deviceInfo.js';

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
// - choice: 'auto' (WebGPU + shader-f16 → FP16, else INT8) or a precision the user picked;
//   FP16 picked on a device without a usable GPU runs as INT8 (`fallback` says why).
//   `weight` is the one that will actually be loaded.
// - cache status per precision, the running download, and storage persistence.
// Download timings go to the performance log.
export function useModel() {
  const device = useSyncExternalStore(subscribeDevice, getDevice);
  const backend = device.backend;
  const recommended = modelConfig.precisionByBackend[backend];
  const [choice, setChoiceState] = useState(loadChoice);
  const { precision, fallback } = routePrecision(choice, device);
  const weight = modelConfig.weights.find((item) => item.precision === precision) ?? null;
  const [cached, setCached] = useState({});
  const [job, setJob] = useState(null); // { precision, loaded, total }
  const [error, setError] = useState(null); // { precision, message }
  const [storage, setStorage] = useState({ persisted: false, canPersist: false, usage: 0, quota: 0 });
  const controller = useRef(null);

  // A precision is available when the local server has all its files (the normal case: the
  // models directory or the release) or a complete browser copy exists. `sources` says which.
  // `managed`: the local server lets the page download and remove the files in its models
  // folder (scripts/model-service.mjs). Without it, downloads go into browser storage.
  // `sizes`: bytes the stored copy of each precision really takes (weights, tokenizer and
  // config of both models), measured from the files, not taken from the configuration.
  const [sources, setSources] = useState({});
  const [sizes, setSizes] = useState({});
  const [managed, setManaged] = useState(false);
  // Name of that models folder (e.g. "model" in development, "models" in the release).
  const [folder, setFolder] = useState(null);
  const refresh = useCallback(async () => {
    const [entries, api] = await Promise.all([
      Promise.all(PRECISIONS.map(async (item) => {
        const [server, cache] = await Promise.all([serverStatus(item), cacheStatus(item)]);
        const source = server.complete ? 'server' : cache.complete ? 'cache' : null;
        return [item, source, source === 'server' ? server.bytes : source === 'cache' ? cache.bytes : 0];
      })),
      managedModels(),
    ]);
    setManaged(Boolean(api));
    setFolder(api?.folder ?? null);
    setSources(Object.fromEntries(entries.map(([item, source]) => [item, source])));
    setSizes(Object.fromEntries(entries.map(([item, , bytes]) => [item, bytes])));
    setCached(Object.fromEntries(entries.map(([item, source]) => [item, Boolean(source)])));
    setStorage(await storageInfo());
  }, []);

  useEffect(() => {
    removeLegacyCaches().catch(() => { }).finally(() => refresh().catch(() => { }));
  }, [refresh]);
  // Downloads started by processing (in the engine worker) are mirrored here; once one ends,
  // the cache line re-reads what is stored so it doesn't keep saying "not downloaded".
  useEffect(() => observeModelDownload((next) => {
    setJob(next);
    if (!next) refresh().catch(() => { });
  }), [refresh]);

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
      const onProgress = ({ loaded, total }) => setJob({ precision: target, loaded, total });
      const options = { signal: controller.current.signal, onProgress };
      // Into the models folder when the local server manages it (one copy on disk, read
      // straight from there); otherwise into browser storage.
      const intoFolder = Boolean(await managedModels());
      const { downloaded } = intoFolder ? await downloadOnServer(target, options) : await downloadModel(target, options);
      if (downloaded > 0) record({ stage: 'model.download', ms: performance.now() - started, backend, precision: target, bytes: downloaded });
      // Verify every file of both models is there (headers only, no full read).
      if (!(intoFolder ? await serverStatus(target) : await cacheStatus(target)).complete) throw new Error('Model files incomplete');
      if (!intoFolder) {
        const info = await storageInfo();
        if (!info.persisted && info.canPersist) await requestPersistence();
      }
    } catch (failure) {
      if (failure?.name !== 'AbortError') setError({ precision: target, message: String(failure?.message ?? failure) });
    } finally {
      controller.current = null;
      setJob(null);
      refresh().catch(() => { });
    }
  }, [backend, refresh]);

  const cancel = useCallback(() => controller.current?.abort(), []);

  // Removes a precision's weights from this machine: from the models folder (when the server
  // manages it) and any browser copy. The tokenizer stays (small, shared, used for splitting).
  const remove = useCallback(async (target) => {
    setError(null);
    try {
      if (managed) await removeOnServer(target);
      await removeModel(target);
    } catch (failure) {
      setError({ precision: target, message: String(failure?.message ?? failure), action: 'remove' });
    } finally {
      await refresh();
    }
  }, [managed, refresh]);
  // Whether the page can remove this precision's files (a browser copy always; files in the
  // models folder only through the local server).
  const canRemove = useCallback((target) => sources[target] === 'cache' || (sources[target] === 'server' && managed), [sources, managed]);

  const persist = useCallback(async () => {
    await requestPersistence();
    await refresh();
  }, [refresh]);

  return { choice, setChoice, recommended, precision, fallback, device, weight, cached, sources, sizes, managed, folder, job, error, storage, download, cancel, remove, canRemove, persist, refresh };
}
