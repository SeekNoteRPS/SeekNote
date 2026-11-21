import { useMemo, useRef, useState } from 'react';
import { IconSprite } from './components/Icon.jsx';
import { ToastProvider, useToast } from './components/Toast.jsx';
import { AppearanceDialog } from './features/appearance/AppearanceDialog.jsx';
import { AppearanceProvider } from './features/appearance/AppearanceProvider.jsx';
import { BackendBanner } from './features/engine/BackendBanner.jsx';
import { EngineDialog } from './features/engine/EngineDialog.jsx';
import { DropOverlay } from './features/intake/DropOverlay.jsx';
import { IntakePanel } from './features/intake/IntakePanel.jsx';
import { BrowseView } from './features/results/BrowseView.jsx';
import { SearchHero } from './features/search/SearchHero.jsx';
import { AppShell } from './features/shell/AppShell.jsx';
import { DeleteSpaceDialog } from './features/shell/DeleteSpaceDialog.jsx';
import { SpaceDialog } from './features/shell/SpaceDialog.jsx';
import { useBackendProbe } from './hooks/useBackendProbe.js';
import { useFileQueue } from './hooks/useFileQueue.js';
import { useLocale } from './hooks/useLocale.js';
import { useModel } from './hooks/useModel.js';
import { useSpaces } from './hooks/useSpaces.js';
import { useWindowFileDrop } from './hooks/useWindowFileDrop.js';
import { t } from './i18n/index.js';
import { pickSuggestions } from './lib/suggestions.js';

// Indexed documents per space. Empty until local processing writes to seekdb; each entry will
// carry { id, addedAt, candidates } (see lib/suggestions.js → extractCandidates).
const INDEXED_DOCUMENTS = [];
const HISTORY_LIMIT = 8;

function Workspace() {
  // Subscribing here re-renders the whole tree on a language switch without losing state.
  useLocale();
  const spaces = useSpaces(t('workspace.defaultName'));
  const queue = useFileQueue(spaces.active);
  const probe = useBackendProbe();
  const model = useModel(probe.backend);
  const notify = useToast();
  const [dialog, setDialog] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  // Space dialog request: { mode: 'create' } | { mode: 'rename', space } | null
  const [spaceRequest, setSpaceRequest] = useState(null);
  const openDialog = (name) => (name === 'space' ? setSpaceRequest({ mode: 'create' }) : setDialog(name));
  const [view, setView] = useState('results');
  const [query, setQuery] = useState(null);
  const [historyBySpace, setHistoryBySpace] = useState({});
  const intakeRef = useRef(null);
  const dropZoneRef = useRef(null);
  const closeDialog = () => setDialog(null);
  const focusIntake = () => intakeRef.current?.focus();
  const documentCount = INDEXED_DOCUMENTS.length;
  const history = historyBySpace[spaces.active] ?? [];

  // Files dropped anywhere on the page land in the intake queue, which scrolls into view.
  const { dragging, overZone } = useWindowFileDrop((files) => {
    const { added, skipped } = queue.add(files);
    if (skipped) notify(t('import.unsupported', { count: skipped }));
    if (added) intakeRef.current?.reveal();
  }, dropZoneRef);

  // Sidebar view of every space: indexed docs, pending files, backing seekdb collection.
  const spaceItems = spaces.spaces.map((space) => {
    const name = spaces.labelOf(space);
    return { id: space.id, name, initial: [...name][0].toLocaleUpperCase(), count: 0, queued: queue.countOf(space.id), collection: spaces.collectionOf(space) };
  });

  const suggestions = useMemo(() => pickSuggestions({ documents: INDEXED_DOCUMENTS, history }), [history]);

  function search(text) {
    setView('results');
    setQuery({ text, id: Date.now() });
    setHistoryBySpace((previous) => {
      const list = previous[spaces.active] ?? [];
      return { ...previous, [spaces.active]: [text, ...list.filter((item) => item !== text)].slice(0, HISTORY_LIMIT) };
    });
  }

  function selectSpace(id) {
    if (id === spaces.active) return;
    spaces.select(id);
    setQuery(null);
    setView('results');
  }

  // Deleting drops the space, its pending files and its search history together.
  function deleteSpace() {
    const space = pendingDelete;
    setPendingDelete(null);
    if (!space || !spaces.remove(space.id).ok) return;
    queue.dropSpace(space.id);
    setHistoryBySpace(({ [space.id]: _removed, ...rest }) => rest);
    if (space.id === spaces.active) {
      setQuery(null);
      setView('results');
    }
    notify(t('spaces.deleted', { name: space.name }));
  }

  return (
    <>
      <AppShell
        spaces={spaceItems}
        activeSpace={spaces.active}
        onSelectSpace={selectSpace}
        onRenameSpace={(space) => setSpaceRequest({ mode: 'rename', space })}
        onDeleteSpace={setPendingDelete}
        probe={probe}
        model={model}
        onOpenDialog={openDialog}
      >
        {/* Keyed by space: switching re-scopes and re-enters the whole canvas, so the change is visible. */}
        <main className="canvas" key={spaces.active}>
          <BackendBanner probe={probe} />
          <SearchHero probe={probe} suggestions={suggestions} onOpenEngine={() => setDialog('engine')} onSearch={search} />
          <IntakePanel ref={intakeRef} queue={queue} documentCount={documentCount} dropZoneRef={dropZoneRef} overZone={overZone} model={model} />
          <BrowseView view={view} onViewChange={setView} query={query} documentCount={documentCount} onAddDocuments={focusIntake} />
        </main>
      </AppShell>
      {dragging && !overZone && <DropOverlay />}
      <EngineDialog open={dialog === 'engine'} onClose={closeDialog} probe={probe} model={model} />
      <DeleteSpaceDialog space={pendingDelete} onCancel={() => setPendingDelete(null)} onConfirm={deleteSpace} />
      <AppearanceDialog open={dialog === 'appearance'} onClose={closeDialog} />
      <SpaceDialog
        request={spaceRequest}
        spaces={spaces}
        onClose={(result) => {
          setSpaceRequest(null);
          if (result?.created) {
            setQuery(null);
            notify(t('workspace.created', { name: result.created.name }));
          }
          if (result?.renamed) notify(t('spaces.renamed', { name: result.renamed }));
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
