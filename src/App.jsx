import { useEffect, useMemo, useRef, useState } from 'react';
import { IconSprite } from './components/Icon.jsx';
import { ToastProvider, useToast } from './components/Toast.jsx';
import { AppearanceDialog } from './features/appearance/AppearanceDialog.jsx';
import { AppearanceProvider } from './features/appearance/AppearanceProvider.jsx';
import { EngineDialog } from './features/engine/EngineDialog.jsx';
import { DropOverlay } from './features/intake/DropOverlay.jsx';
import { IntakePanel } from './features/intake/IntakePanel.jsx';
import { BrowseView } from './features/results/BrowseView.jsx';
import { SearchHero } from './features/search/SearchHero.jsx';
import { AppShell } from './features/shell/AppShell.jsx';
import { DeleteSpaceDialog } from './features/shell/DeleteSpaceDialog.jsx';
import { SpaceDialog } from './features/shell/SpaceDialog.jsx';
import { useConnectors } from './hooks/useConnectors.js';
import { useLocale } from './hooks/useLocale.js';
import { useStableCallback } from './hooks/useStableCallback.js';
import { useModel } from './hooks/useModel.js';
import { useSearch } from './hooks/useSearch.js';
import { useSpaces } from './hooks/useSpaces.js';
import { useWindowFileDrop } from './hooks/useWindowFileDrop.js';
import { useWorkspaceServices } from './hooks/useWorkspaceServices.js';
import { t } from './i18n/index.js';
import { prefersReducedMotion } from './lib/format.js';
import { BASE, EASE } from './lib/motion.js';
import { candidateCount, pickSuggestions } from './lib/suggestions.js';
import { isBusy, isWorking, pendingCount, summarize } from './services/ingestion.js';

const EMPTY = [];
const SESSION_STATE = { ready: 'wasm', loading: 'loading', error: 'error' };
// The entrance is an opacity fade (compositor only), so models can start right after the first
// frames instead of waiting for it to end.
const PRELOAD_AFTER_MS = 500;

// The file in focus for step 3: the running one, else the one that finished last in the batch.
function focusItem(snapshot, spaceId, summary) {
  if (summary?.running) return summary.running;
  const keys = snapshot.batches[spaceId]?.keys ?? EMPTY;
  return (snapshot.spaces[spaceId] ?? EMPTY).filter((item) => keys.includes(item.key) && item.finishedAt).sort((a, b) => b.finishedAt - a.finishedAt)[0] ?? null;
}

function Workspace() {
  // Subscribing here re-renders the whole tree on a language switch without losing state.
  const locale = useLocale();
  const notify = useToast();
  const spaces = useSpaces(t('workspace.defaultName'));
  const modelSelection = useModel();
  const connectors = useConnectors();
  const spaceName = (id) => {
    const space = spaces.spaces.find((item) => item.id === id);
    return space ? spaces.labelOf(space) : '';
  };
  const { engine, library, ingestion, engineStatus, libraryVersion, ingest } = useWorkspaceServices({
    connectors,
    onBatchFinished: (id, summary) => {
      if (!summary.total || summary.done + summary.failed === 0) return;
      notify(t(summary.failed ? 'pipeline.toastPartial' : 'pipeline.toastDone', { name: spaceName(id), done: summary.done, failed: summary.failed }), { tone: summary.failed ? 'warning' : 'success', key: `batch:${id}` });
    },
  });
  const busy = isBusy(ingest);
  const model = { ...modelSelection, selectionLocked: busy || Boolean(modelSelection.job) };
  // FP16 that failed its warm-up on this device runs as INT8 for the rest of the session.
  const precision = engineStatus.fallback && model.precision === 'FP16' ? 'INT8' : model.precision;
  const spaceId = spaces.active;
  const search = useSearch({ engine, spaceId, precision });
  const ready = SESSION_STATE[engineStatus.state];
  const backend = engineStatus.precision === precision && ready ? (ready === 'wasm' && engineStatus.device === 'webgpu' ? 'webgpu' : ready) : engineStatus.state === 'loading' ? 'loading' : 'checking';
  // One object while nothing in it changes, so memoized parts of the page keep it.
  const probe = useMemo(() => ({ backend, persistent: engineStatus.persistent, align: engineStatus.align, mode: engineStatus.mode, parsers: engineStatus.parsers }), [backend, engineStatus.persistent, engineStatus.align, engineStatus.mode, engineStatus.parsers]);

  // dialog: 'engine' | 'models' (engine dialog on its model tab) | 'appearance' | null
  const [dialog, setDialog] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  // Space dialog request: { mode: 'create' } | { mode: 'rename', space } | null
  const [spaceRequest, setSpaceRequest] = useState(null);
  const [view, setView] = useState('results');
  const intakeRef = useRef(null);
  const dropZoneRef = useRef(null);
  const mainRef = useRef(null);
  const contentRef = useRef(null);
  const openDialog = (name) => (name === 'space' ? setSpaceRequest({ mode: 'create' }) : setDialog(name));
  const closeDialog = () => setDialog(null);
  const focusIntake = useStableCallback(() => intakeRef.current?.focus());
  // Handlers for the memoized search hero and results (stable identity, latest code).
  const openEngine = useStableCallback(() => setDialog('engine'));
  const typeQuestion = useStableCallback((text) => { setView('results'); search.type(text); });
  const askQuestion = useStableCallback((text) => { setView('results'); search.submit(text); });
  const refreshSuggestions = useStableCallback(() => setSuggestionRound((round) => round + 1));
  const removeDocument = useStableCallback((id) => { library.removeDocument(spaceId, id).catch(() => { }); search.dropDocument(id); });

  useEffect(() => setView('results'), [spaceId]);

  // Switching space keeps the canvas mounted (typed text, paste draft and scroll survive) and
  // only plays a short cross-fade so the change is still visible.
  const firstSpace = useRef(true);
  useEffect(() => {
    if (firstSpace.current) { firstSpace.current = false; return; }
    if (!prefersReducedMotion()) mainRef.current?.animate([{ opacity: .4 }, { opacity: 1 }], { duration: BASE, easing: EASE });
  }, [spaceId]);

  // One index for all precisions (same-model vectors stay comparable): on a switch, documents
  // embedded with the other precision are re-encoded in idle time, without blocking anything.
  const lastPrecision = useRef(null);
  useEffect(() => {
    engine.request('align', { precision }).catch(() => { });
    if (lastPrecision.current && lastPrecision.current !== precision) {
      const other = library.missing(spaceId, precision);
      if (other) notify(t('model.realign', { precision, count: other }));
    }
    lastPrecision.current = precision;
  }, [precision]); // eslint-disable-line react-hooks/exhaustive-deps

  // FP16 picked without a usable GPU, or FP16 failing its warm-up: say that INT8 runs instead.
  useEffect(() => { if (model.fallback) notify(t('model.fp16NeedsGpu'), { tone: 'warning', key: 'fp16' }); }, [model.fallback]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (engineStatus.fallback) notify(t('model.fp16Unstable'), { tone: 'warning', key: 'fp16' }); }, [engineStatus.fallback]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (engineStatus.persistent === false) notify(t('kb.notPersistent'), { tone: 'warning', key: 'storage', sticky: true }); }, [engineStatus.persistent, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  // The saved index was from before 768-dim vectors and has been cleared: say why it's empty.
  useEffect(() => { if (engineStatus.indexCleared) notify(t('kb.indexCleared'), { tone: 'info', key: 'index-cleared' }); }, [engineStatus.indexCleared]); // eslint-disable-line react-hooks/exhaustive-deps

  // Models stay ready: once their files are known to be on this device (no silent download),
  // the embedding model (engine worker) loads, then the reranker (its own worker). The
  // start waits until the entrance animation is over: uploading ~600 MB of weights to the GPU
  // would otherwise make it stutter.
  // The same happens on every switch of the model (or once a missing one has been downloaded):
  // the new weights are initialized right away, not on the first import or search. While the
  // device is still being probed ('auto' could still become FP16), nothing loads yet.
  const warmed = useRef(null);
  const probing = model.choice === 'auto' && model.device.backend === 'checking';
  useEffect(() => {
    if (probing || !model.cached[precision] || warmed.current === precision) return;
    const first = warmed.current === null;
    warmed.current = precision;
    const wait = first ? Math.max(0, PRELOAD_AFTER_MS - performance.now()) : 0;
    setTimeout(() => {
      // Import encoder and question encoder, then the reranker.
      // INT8 runs on the CPU, so the two encoders load side by side; FP16 sessions load one
      // after the other: two ~600 MB sessions created at once can exhaust GPU memory.
      const encoderReady = engine.preloadEncoder(precision).catch(() => null);
      const queryReady = precision === 'INT8'
        ? engine.preloadQuery(precision).catch(() => null)
        : encoderReady.then((ready) => engine.preloadQuery(ready ?? precision).catch(() => null));
      Promise.all([encoderReady, queryReady]).then(([ready]) => engine.preloadReranker(ready ?? precision).catch(() => { }));
    }, wait);
  }, [model.cached, precision, probing]); // eslint-disable-line react-hooks/exhaustive-deps

  const documents = library.documents(spaceId);
  const items = ingest.spaces[spaceId] ?? EMPTY;
  const summary = summarize(ingest, spaceId);
  const focus = focusItem(ingest, spaceId, summary);
  // Another space currently holds the engine (running or waiting in line).
  const busyId = Object.keys(ingest.spaces).find((id) => isWorking(ingest.spaces[id])) ?? Object.keys(ingest.batches).find((id) => summarize(ingest, id)?.active);
  const busyElsewhere = busyId && busyId !== spaceId && !summary?.active ? spaceName(busyId) : null;
  const download = model.job?.precision === precision ? model.job : null;

  const actions = {
    add: (files) => {
      const result = ingestion.add(spaceId, files);
      if (result.added) intakeRef.current?.reveal();
      // Files added while this space is processing start right away, in the same batch.
      if (result.joined) notify(t('import.joined', { count: result.added }));
      return result;
    },
    start: () => ingestion.start(spaceId, precision),
    retry: (key) => ingestion.retry(spaceId, key, precision),
    remove: (key) => ingestion.remove(spaceId, key),
    clear: (which) => ingestion.clear(spaceId, which),
    cancel: () => ingestion.cancel(spaceId),
  };

  // Files dropped anywhere on the page land in the intake queue, which scrolls into view.
  const { dragging, overZone } = useWindowFileDrop((files) => {
    if (connectors.loading) { notify(t('import.formatsLoading')); return; }
    const { skipped, existing } = actions.add(files);
    if (skipped) notify(t('import.unsupported', { count: skipped }), { tone: 'warning' });
    else if (existing) notify(t('import.alreadyQueued', { count: existing }));
  }, dropZoneRef);

  // Sidebar view of every space: documents in the current precision, files waiting, live work.
  const spaceItems = spaces.spaces.map((space) => {
    const name = spaces.labelOf(space);
    const spaceCounts = library.precisions(space.id);
    const spaceSummary = summarize(ingest, space.id);
    const running = isWorking(ingest.spaces[space.id]);
    return {
      id: space.id, name, initial: [...name][0].toLocaleUpperCase(),
      count: library.count(space.id), counts: spaceCounts, total: library.count(space.id),
      queued: pendingCount(ingest.spaces[space.id]),
      activity: running ? { running: true, position: spaceSummary.position, total: spaceSummary.total } : spaceSummary?.active ? { waiting: true } : null,
    };
  });
  // Totals over every space, for the engine dialog's details.
  const knowledge = useMemo(() => {
    const all = spaces.spaces.flatMap((space) => library.documents(space.id));
    return { spaces: spaces.spaces.length, documents: all.length, chunks: all.reduce((sum, doc) => sum + (doc.chunks ?? 0), 0) };
  }, [libraryVersion, spaces.spaces]); // eslint-disable-line react-hooks/exhaustive-deps
  // Refresh (the button next to the suggestions) moves to the next round of headings.
  const [suggestionRound, setSuggestionRound] = useState(0);
  useEffect(() => setSuggestionRound(0), [spaceId]);
  // No documents in the space → nothing to suggest (not even earlier questions).
  const suggestions = useMemo(() => (documents.length ? pickSuggestions({ documents, history: search.history, round: suggestionRound }) : []), [search.history, libraryVersion, spaceId, precision, suggestionRound]); // eslint-disable-line react-hooks/exhaustive-deps
  const canRefreshSuggestions = useMemo(() => documents.length > 0 && candidateCount(documents) > 3 || (suggestionRound === 0 && search.history.length > 0 && candidateCount(documents) > 0), [libraryVersion, spaceId, suggestionRound, search.history]); // eslint-disable-line react-hooks/exhaustive-deps

  function selectSpace(id) {
    if (id !== spaceId) spaces.select(id);
  }
  // Deleting drops the space everywhere: running work, queue, every precision's index, history.
  function deleteSpace() {
    const space = pendingDelete;
    setPendingDelete(null);
    if (!space || !spaces.remove(space.id).ok) return;
    ingestion.dropSpace(space.id);
    library.dropSpace(space.id).catch(() => { });
    search.forgetSpace(space.id);
    notify(t('spaces.deleted', { name: space.name }), { tone: 'success' });
  }

  return (
    <>
      <AppShell
        spaces={spaceItems}
        activeSpace={spaceId}
        onSelectSpace={selectSpace}
        onRenameSpace={(space) => setSpaceRequest({ mode: 'rename', space })}
        onDeleteSpace={setPendingDelete}
        probe={probe}
        model={model}
        onOpenDialog={openDialog}
        contentRef={contentRef}
      >
        <main ref={mainRef} className="canvas">
          <SearchHero probe={probe} suggestions={suggestions} suggestionRound={suggestionRound} onRefreshSuggestions={canRefreshSuggestions ? refreshSuggestions : null} search={search} onOpenEngine={openEngine} onType={typeQuestion} onSearch={askQuestion} />
          <IntakePanel
            ref={intakeRef}
            items={items}
            summary={summary}
            focus={focus}
            busyElsewhere={busyElsewhere}
            connectors={connectors}
            model={model}
            documentCount={documents.length}
            download={download}
            actions={actions}
            dropZoneRef={dropZoneRef}
            overZone={overZone}
          />
          <BrowseView
            view={view}
            onViewChange={setView}
            search={search}
            documents={documents}
            documentCount={documents.length}
            indexing={busy}
            library={library}
            onAddDocuments={focusIntake}
            onRemoveDocument={removeDocument}
          />
        </main>
      </AppShell>
      {dragging && !overZone && <DropOverlay />}
      <EngineDialog open={dialog === 'engine' || dialog === 'models'} initialTab={dialog === 'models' ? 'models' : 'overview'} onClose={closeDialog} probe={probe} model={model} knowledge={knowledge} />
      <DeleteSpaceDialog space={pendingDelete} onCancel={() => setPendingDelete(null)} onConfirm={deleteSpace} />
      <AppearanceDialog open={dialog === 'appearance'} onClose={closeDialog} />
      <SpaceDialog
        request={spaceRequest}
        spaces={spaces}
        onClose={(result) => {
          setSpaceRequest(null);
          if (result?.created) {
            notify(t('workspace.created', { name: result.created.name }), { tone: 'success' });
            // A new space starts empty: lead straight to adding its first documents.
            requestAnimationFrame(() => requestAnimationFrame(focusIntake));
          }
          if (result?.renamed) notify(t('spaces.renamed', { name: result.renamed }), { tone: 'success' });
        }}
      />
    </>
  );
}

export function App() {
  return (
    <AppearanceProvider>
      <ToastProvider>
        <IconSprite />
        <Workspace />
      </ToastProvider>
    </AppearanceProvider>
  );
}
