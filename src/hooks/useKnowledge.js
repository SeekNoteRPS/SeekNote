import { useEffect, useRef, useState } from 'react';
import { ConnectorRegistry, loadRegistry } from '../core/registry.js';
import { KnowledgeStore, indexFile, queryKnowledge } from '../core/knowledge.js';
import { getEmbedder } from '../core/embedding.js';
import { record } from '../lib/perfLog.js';

export function useKnowledge() {
  const [store] = useState(() => new KnowledgeStore());
  const [revision, update] = useState(0);
  const [registryInfo, setRegistryInfo] = useState({ registry: new ConnectorRegistry(), failures: [], loading: true });
  const [busy, setBusy] = useState(false);
  const [jobs, setJobs] = useState({});
  const [stages, setStages] = useState({});
  const [markdown, setMarkdown] = useState(false);
  const [markdownAvailable, setMarkdownAvailable] = useState(false);
  const manifest = useRef([]);
  const busyRef = useRef(false);
  const [initialized, setInitialized] = useState(false);
  const embedder = async () => { const engine = await getEmbedder(); setInitialized(true); return engine; };
  const rebuildRegistry = async (enabled) => {
    setRegistryInfo((previous) => ({ ...previous, loading: true }));
    const result = await loadRegistry({ manifest: manifest.current.map((item) => ({ ...item, enabled: item.enabled && (item.id !== 'markdown' || enabled) })),
      base: new URL('/extensions/', window.location.href).href,
      loadModule: (url) => import(/* @vite-ignore */ url) });
    setRegistryInfo({ ...result, loading: false });
    setMarkdown(result.registry.list().some((connector) => connector.id === 'markdown'));
  };
  useEffect(() => {
    fetch('/extensions/extensions.json').then((r) => { if (!r.ok) throw new Error('Extension manifest unavailable'); return r.json(); })
      .then((items) => { if (!Array.isArray(items)) throw new Error('Invalid manifest'); manifest.current = items; setMarkdownAvailable(items.some((item) => item.id === 'markdown' && item.enabled)); return rebuildRegistry(true); })
      .catch((error) => setRegistryInfo({ registry: new ConnectorRegistry(), failures: [{ id: 'manifest', message: error.message }], loading: false }));
  }, []);
  async function toggleMarkdown(enabled) {
    if (busyRef.current || !markdownAvailable || registryInfo.loading) return;
    await rebuildRegistry(enabled);
  }
  const measure = (space) => (stage, ms, items) => record({ stage, ms, items, space, backend: 'wasm', precision: 'INT8' });
  async function process(spaceId, entries, remove) {
    if (busyRef.current || registryInfo.loading) return;
    busyRef.current = true; setBusy(true);
    try {
      for (const entry of entries) {
        const key = spaceId + ':' + entry.key;
        setJobs((old) => ({ ...old, [key]: { state: 'running', stage: 'read' } }));
        try {
          const doc = await indexFile({ file: entry.file, spaceId, registry: registryInfo.registry, store, embedder,
            measure: measure(spaceId), onStage: (stage) => {
              setJobs((old) => ({ ...old, [key]: { ...old[key], state: 'running', stage } }));
              setStages((old) => ({ ...old, [spaceId]: { ...(stage === 'read' ? {} : old[spaceId]), stage, fileName: entry.file.name } }));
            }, onProgress: (progress) => {
              setJobs((old) => ({ ...old, [key]: { ...old[key], ...progress } }));
              setStages((old) => ({ ...old, [spaceId]: { ...old[spaceId], ...progress } }));
            } });
          setJobs((old) => ({ ...old, [key]: { state: 'done', chunks: doc.chunks.length } }));
          setStages((old) => ({ ...old, [spaceId]: { stage: 'done', fileName: entry.file.name, chunks: doc.chunks.length, processed: doc.chunks.length, saved: doc.chunks.length } }));
          remove(entry.key);
          update((n) => n + 1);
        } catch (error) {
          setJobs((old) => ({ ...old, [key]: { state: 'error', code: error.code ?? 'model_failed', message: error.message } }));
          setStages((old) => ({ ...old, [spaceId]: { ...old[spaceId], stage: 'error', fileName: entry.file.name, saved: 0 } }));
        }
      }
    } finally { busyRef.current = false; setBusy(false); }
  }
  return { store, revision, registry: registryInfo.registry, failures: registryInfo.failures, loading: registryInfo.loading,
    markdown, markdownAvailable, toggleMarkdown, busy, jobs, stages, initialized,
    process, search: (text, spaceId) => queryKnowledge({ text, spaceId, store, embedder, measure: measure(spaceId) }),
    dropSpace(id) { store.dropSpace(id); update((n) => n + 1); },
    removeDocument(spaceId, id) { store.removeDocument(spaceId, id); update((n) => n + 1); },
  };
}
