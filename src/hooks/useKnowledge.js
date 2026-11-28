import { useEffect, useRef, useState } from 'react';
import { ConnectorRegistry, loadRegistry } from '../core/registry.js';
import { KnowledgeStore, indexFile, queryKnowledge } from '../core/knowledge.js';
import { withEmbedder } from '../core/embedding.js';
import { modelConfig } from '../config/model.js';
import { record } from '../lib/perfLog.js';

export function useKnowledge(precision) {
  const [stores] = useState(() => Object.fromEntries(
    modelConfig.weights.map(({ precision }) => [precision, new KnowledgeStore()]),
  ));
  const store = stores[precision];
  const [revision, update] = useState(0);
  const [registryInfo, setRegistryInfo] = useState({ registry: new ConnectorRegistry(), failures: [], loading: true });
  const [busy, setBusy] = useState(false);
  const [jobsByPrecision, setJobsByPrecision] = useState({});
  const [stagesByPrecision, setStagesByPrecision] = useState({});
  const jobs = jobsByPrecision[precision] ?? {};
  const stages = stagesByPrecision[precision] ?? {};
  const setJobs = (updateJobs) => setJobsByPrecision((old) => ({
    ...old, [precision]: updateJobs(old[precision] ?? {}),
  }));
  const setStages = (updateStages) => setStagesByPrecision((old) => ({
    ...old, [precision]: updateStages(old[precision] ?? {}),
  }));
  const busyRef = useRef(false);
  const removedSpaces = useRef(new Set());
  const [loadedPrecision, setLoadedPrecision] = useState(null);
  const runWithModel = (operation) => withEmbedder(precision, (getEngine) => operation(async () => {
    try {
      const engine = await getEngine();
      setLoadedPrecision(precision);
      return engine;
    } catch (error) {
      setLoadedPrecision(null);
      throw error;
    }
  }));
  useEffect(() => {
    const controller = new AbortController();
    async function discoverConnectors() {
      try {
        const response = await fetch('/extensions/extensions.json', { signal: controller.signal });
        if (!response.ok) throw new Error('Extension manifest unavailable');
        const manifest = await response.json();
        if (!Array.isArray(manifest)) throw new Error('Invalid extension manifest');
        const result = await loadRegistry({
          manifest,
          base: new URL('/extensions/', window.location.href).href,
          loadModule: (url) => import(/* @vite-ignore */ url),
        });
        if (!controller.signal.aborted) setRegistryInfo({ ...result, loading: false });
      } catch (error) {
        if (!controller.signal.aborted) {
          setRegistryInfo({
            registry: new ConnectorRegistry(),
            failures: [{ id: 'manifest', message: error.message }],
            loading: false,
          });
        }
      }
    }

    discoverConnectors();
    return () => controller.abort();
  }, []);
  const measure = (space) => (stage, ms, items) => record({ stage, ms, items, space, backend: 'wasm', precision });
  async function process(spaceId, entries, remove) {
    if (busyRef.current || registryInfo.loading) return;
    busyRef.current = true; setBusy(true);
    try {
      for (const [entryIndex, entry] of entries.entries()) {
        if (removedSpaces.current.has(spaceId)) break;
        const key = spaceId + ':' + entry.key;
        setJobs((old) => ({ ...old, [key]: { state: 'running', stage: 'read' } }));
        try {
          const doc = await runWithModel((embedder) => indexFile({ file: entry.file, spaceId, registry: registryInfo.registry, store, embedder,
            measure: measure(spaceId), onStage: (stage) => {
              if (removedSpaces.current.has(spaceId)) return;
              setJobs((old) => ({ ...old, [key]: { ...old[key], state: 'running', stage } }));
              setStages((old) => ({ ...old, [spaceId]: { ...(stage === 'read' ? {} : old[spaceId]), stage, fileName: entry.file.name, batchIndex: entryIndex + 1, batchTotal: entries.length } }));
            }, onProgress: (progress) => {
              if (removedSpaces.current.has(spaceId)) return;
              setJobs((old) => ({ ...old, [key]: { ...old[key], ...progress } }));
              setStages((old) => ({ ...old, [spaceId]: { ...old[spaceId], ...progress } }));
            } }));
          if (removedSpaces.current.has(spaceId)) continue;
          setJobs((old) => ({ ...old, [key]: { state: 'done', chunks: doc.chunks.length } }));
          setStages((old) => ({ ...old, [spaceId]: { stage: 'done', fileName: entry.file.name, batchIndex: entryIndex + 1, batchTotal: entries.length, chunks: doc.chunks.length, processed: doc.chunks.length, saved: doc.chunks.length } }));
          remove(entry.key);
          update((n) => n + 1);
        } catch (error) {
          if (removedSpaces.current.has(spaceId)) continue;
          setJobs((old) => ({ ...old, [key]: { state: 'error', code: error.code ?? 'model_failed', message: error.message } }));
          setStages((old) => ({ ...old, [spaceId]: { ...old[spaceId], stage: 'error', fileName: entry.file.name, saved: 0 } }));
        }
      }
    } finally { busyRef.current = false; setBusy(false); }
  }
  return { store, revision, registry: registryInfo.registry, failures: registryInfo.failures, loading: registryInfo.loading,
    busy, jobs, stages, initialized: loadedPrecision === precision,
    process, search: (text, spaceId) => runWithModel((embedder) => queryKnowledge({ text, spaceId, store, embedder, measure: measure(spaceId) })),
    dropSpace(id) {
      removedSpaces.current.add(id);
      for (const index of Object.values(stores)) index.dropSpace(id);
      for (const setter of [setJobsByPrecision, setStagesByPrecision]) setter((old) => Object.fromEntries(Object.entries(old).map(([p, states]) => [p, Object.fromEntries(Object.entries(states).filter(([key]) => key !== id && !key.startsWith(id + ':')))])));
      update((n) => n + 1);
    },
    removeDocument(spaceId, id) { store.removeDocument(spaceId, id); update((n) => n + 1); },
  };
}
