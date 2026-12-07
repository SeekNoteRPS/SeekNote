import { useRef, useState, useSyncExternalStore } from 'react';
import { getEngine } from '../services/engine.js';
import { createIngestion } from '../services/ingestion.js';
import { createLibrary } from '../services/library.js';

// Creates the page's long-lived services once and subscribes React to them:
//   engine     parsing + E5 inference (worker)        status → `engineStatus`
//   library    metadata of the SQLite index (worker)   version → re-render on change
//   ingestion  import queue / progress for all spaces  snapshot → `ingest`
// Callbacks read the latest connectors and handlers through refs, so the services never need
// to be recreated.
export function useWorkspaceServices({ connectors, onBatchFinished }) {
  const latest = useRef({ connectors, onBatchFinished });
  latest.current = { connectors, onBatchFinished };
  const [services] = useState(() => {
    const engine = getEngine();
    const library = createLibrary({ engine });
    const ingestion = createIngestion({
      engine,
      library,
      supports: (name) => latest.current.connectors.accepts(name),
      limitFor: (name) => latest.current.connectors.limitFor(name),
      onBatchFinished: (...args) => latest.current.onBatchFinished?.(...args),
      // As many parallel parses as the engine has parse workers (1 when it runs in the page).
      parseConcurrency: () => engine.getStatus().parsers,
      minRunMs: 450,
      // Progress reaches the page at most ~8 times a second (see createIngestion).
      notifyMs: 120,
    });
    return { engine, library, ingestion };
  });
  const engineStatus = useSyncExternalStore(services.engine.subscribe, services.engine.getStatus);
  const libraryVersion = useSyncExternalStore(services.library.subscribe, services.library.getVersion);
  const ingest = useSyncExternalStore(services.ingestion.subscribe, services.ingestion.getSnapshot);
  return { ...services, engineStatus, libraryVersion, ingest };
}
