import { memo, useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { useSearchQuery } from '../../hooks/useSearch.js';
import { useLocale } from '../../hooks/useLocale.js';
import { CategoryFilter } from '../../components/CategoryFilter.jsx';
import { categoryCounts, categoryOf } from '../../lib/categories.js';
import { Phrases } from '../../components/Phrases.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { TabList, panelId, tabId } from '../../components/Tabs.jsx';
import { t } from '../../i18n/index.js';
import { cx, prefersReducedMotion } from '../../lib/format.js';
import { SLOW, easeAt } from '../../lib/motion.js';
import { DocumentList } from '../documents/DocumentList.jsx';
import { LibraryEmpty } from '../documents/LibraryEmpty.jsx';
import { LibraryToolbar, useLibraryView } from '../documents/LibraryToolbar.jsx';
import { errorText } from '../intake/QueueStage.jsx';
import { ResultCard } from './ResultCard.jsx';
import { ReaderPanel } from './ReaderPanel.jsx';
import './results.css';

const PREFIX = 'browse';

function GhostResults() {
  return (
    <div className="ghost-results" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <div key={index} className="ghost-card" style={{ '--i': index }}>
          <span className="ghost-rank">{index + 1}</span>
          <span className="ghost-lines">
            <span className="ghost-title" />
            <span className="ghost-line">{index === 0 && <mark />}</span>
            {index < 2 && <span className="ghost-line ghost-line--short">{index === 1 && <mark />}</span>}
          </span>
          <span className="ghost-score" />
        </div>
      ))}
    </div>
  );
}

// Placeholder cards while the query is embedded and ranked.
function LoadingResults() {
  return (
    <ol className="result-list result-list--loading" aria-hidden="true">
      {[0, 1, 2].map((index) => <li key={index} className="result-skeleton" style={{ '--i': index }}><span /><span /><span /></li>)}
    </ol>
  );
}

// The result cards. `terms` defaults to one shared empty list, so the memoized cards aren't
// re-rendered by a new [] on every update.
const NO_TERMS = [];
function ResultList({ cards, terms = NO_TERMS, onOpen }) {
  return <ol className="result-list">{cards.map((card, index) => <ResultCard key={card.parentId} card={card} rank={index + 1} terms={terms} onOpen={onOpen} />)}</ol>;
}

// Scrolls the content column so the results well is fully in view, once, with an eased curve
// (not the browser's smooth scroll, which can be restarted by layout changes). The well has a
// fixed height, so skeleton → results never moves it; scroll anchoring is off on the column.
function revealResults(section) {
  const scroller = section?.closest('.content-viewport');
  if (!section || !scroller) return;
  const topbar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-height')) || 52;
  const box = section.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (box.top >= view.top + topbar && box.bottom <= view.bottom) return;
  const from = scroller.scrollTop;
  const to = Math.min(scroller.scrollHeight - scroller.clientHeight, from + box.top - view.top - topbar - 12);
  if (prefersReducedMotion() || Math.abs(to - from) < 2) { scroller.scrollTop = to; return; }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / SLOW);
    scroller.scrollTop = from + (to - from) * easeAt(t);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// The library tab only re-renders when its documents change, not on every search update.
const LibraryPane = memo(function LibraryPane({ ready, documents, onOpen, onRemove, onAdd }) {
  useLocale(); // memoized: re-render on a language switch, not only when props change
  const view = useLibraryView(documents);
  // Until the index has answered (first moments after a reload): rows of the real size.
  if (!ready) return <ul className="library-list library-skeleton" aria-hidden="true">{[0, 1, 2].map((index) => <li key={index} className="doc-row"><span className="doc-icon" /><span className="skeleton-lines"><span /><span /></span></li>)}</ul>;
  if (!documents.length) return <LibraryEmpty onAdd={onAdd} />;
  return (
    <>
      <LibraryToolbar view={view} total={documents.length} onDeleteSelected={(ids) => ids.forEach(onRemove)} />
      <DocumentList documents={view.shown} selected={view.selected} onToggle={view.toggle} onOpen={onOpen} onRemove={onRemove} />
    </>
  );
});

// Search results and the document library of the active space, as two tabs over one well.
// Memoized: re-renders for its own props (results, documents, view) and the language, not for
// import progress elsewhere on the page.
export const BrowseView = memo(function BrowseView({ view, onViewChange, search, documents, documentCount, indexing, library, onAddDocuments, onRemoveDocument }) {
  useLocale();
  const query = useSearchQuery(search);
  // Results narrowed to one kind of material; back to all for every new question.
  const [category, setCategory] = useState({ id: null, value: 'all' });
  const resultCategory = category.id === query?.text ? category.value : 'all';
  const cards = query?.cards ?? [];
  const counts = categoryCounts(cards, (card) => card.fileName);
  const shownCards = resultCategory === 'all' ? cards : cards.filter((card) => categoryOf(card.fileName) === resultCategory);
  const libraryReady = library.isReady();
  const sectionRef = useRef(null);
  const [target, setTarget] = useState(null);
  const [readerOpen, setReaderOpen] = useState(false);
  // Only an explicit search (Enter or a suggestion) scrolls to the results, once.
  useEffect(() => { if (query?.reveal) revealResults(sectionRef.current); }, [query?.reveal]); // eslint-disable-line react-hooks/exhaustive-deps
  // Handlers read the latest props through a ref, so their identity never changes (memoized
  // children such as the result cards and the library list stay untouched).
  const latest = useRef(null);
  latest.current = { documents, terms: query?.terms ?? [], cards: query?.cards ?? [], onRemoveDocument, onAddDocuments };
  const metaOf = (docId) => { const doc = latest.current.documents.find((item) => item.id === docId); return doc ? { chunks: doc.chunks, size: doc.size } : null; };
  const [handlers] = useState(() => ({
    openCard(card) {
      // Every match of this document in the current results, so the reader can step through
      // them; the opened card's own match comes first and is where the reader opens.
      const same = latest.current.cards.filter((item) => item.docId === card.docId && item !== card);
      const hits = [...card.hits, ...same.flatMap((item) => item.hits)];
      const parentIds = [card.parentId, ...same.map((item) => item.parentId)];
      setTarget({ meta: metaOf(card.docId), docId: card.docId, fileName: card.fileName, format: card.format, page: card.page, parentId: card.parentId, parentIds, sectionPath: card.sectionPath, hits, terms: latest.current.terms });
      setReaderOpen(true);
    },
    openDocument(document) {
      setTarget({ docId: document.id, fileName: document.fileName, format: document.format, page: 1, hits: [], meta: metaOf(document.id) });
      setReaderOpen(true);
    },
    remove: (id) => latest.current.onRemoveDocument(id),
    add: () => latest.current.onAddDocuments(),
    closeReader: () => setReaderOpen(false),
  }));
  const openCard = handlers.openCard;
  const items = [
    { value: 'results', icon: 'sparkle', label: t('results.tab') },
    { value: 'library', icon: 'book', label: t('documents.tab'), extra: <span className="tab-count">{documentCount}</span> },
  ];
  const text = documentCount ? t('results.emptyText') : t('results.noDocsText');
  return (
    <section ref={sectionRef} className="browse reveal" style={{ '--i': 3 }} aria-label={t('results.regionLabel')}>
      <div className="browse-head">
        <TabList idPrefix={PREFIX} items={items} value={view} onChange={onViewChange} label={t('results.tabsLabel')} className="segmented browse-switch" indicatorClassName="segmented-thumb" />
      </div>
      {/* Both tabs share one fixed-height well; each pane fills it and scrolls inside. */}
      <div className="well">
        <div className={cx('pane', view === 'results' && 'is-active')} role="tabpanel" id={panelId(PREFIX, 'results')} aria-labelledby={tabId(PREFIX, 'results')} inert={view !== 'results'}>
          {query ? (
            <div className="live-results" aria-live="polite" aria-busy={query.state === 'loading'}>
              <div className="results-head">
                <h3>{t('results.pendingTitle', { query: query.text })}</h3>
                {query.state === 'done' && query.cards.length > 0 && <span className="results-count">{t('results.count', { count: query.cards.length })}</span>}
              </div>
              <ScrollArea className="pane-scroll" viewportClassName="pane-body">
                {query.state === 'loading' && !query.cards?.length && <p className="results-status" role="status"><span className="status-dot status-dot--busy" aria-hidden="true" />{t(query.warmup ? 'kb.searchingWarmup' : indexing ? 'kb.searchingBusy' : 'kb.searching')}</p>}
                {query.state === 'loading' && !query.cards?.length && <LoadingResults />}
                {query.state === 'error' && <p className="results-status is-error" role="alert"><Icon name="alert" /><span>{errorText(query.code)}</span></p>}
                {query.state === 'done' && !query.cards.length && <p className="results-status">{t(documentCount ? (query.belowThreshold ? 'results.belowThreshold' : 'kb.noMatches') : 'kb.noResults')}</p>}
                {query.state === 'done' && query.reranked === false && <p className="results-status">{t('results.noReranker')}</p>}
                {query.state === 'done' && query.weak && query.cards.length > 0 && <p className="results-status">{t('results.weakMatches')}</p>}
                {cards.length > 0 && query.state === 'done' && <CategoryFilter counts={counts} value={resultCategory} onChange={(value) => setCategory({ id: query.text, value })} total={cards.length} label={t('results.categoriesLabel')} />}
                {shownCards.length > 0 && <ResultList cards={shownCards} terms={query.terms} onOpen={openCard} />}
              </ScrollArea>
            </div>
          ) : (
            <ScrollArea className="pane-scroll" viewportClassName="pane-body is-centered">
              <div className="results-split">
                <GhostResults />
                <div className="results-copy">
                  <h3>{t('results.emptyTitle')}</h3>
                  <p><Phrases text={text} /></p>
                </div>
              </div>
            </ScrollArea>
          )}
        </div>
        <div className={cx('pane', view === 'library' && 'is-active')} role="tabpanel" id={panelId(PREFIX, 'library')} aria-labelledby={tabId(PREFIX, 'library')} inert={view !== 'library'}>
          <ScrollArea className="pane-scroll" viewportClassName={cx('pane-body', !documents.length && 'is-centered')}>
            <LibraryPane ready={libraryReady} documents={documents} onOpen={handlers.openDocument} onRemove={handlers.remove} onAdd={handlers.add} />
          </ScrollArea>
        </div>
      </div>
      <ReaderPanel open={readerOpen} target={target} library={library} onClose={handlers.closeReader} />
    </section>
  );
});
