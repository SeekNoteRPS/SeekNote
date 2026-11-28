import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogHeader } from '../../components/Dialog.jsx';
import { Icon } from '../../components/Icon.jsx';
import { Phrases } from '../../components/Phrases.jsx';
import { TabList, panelId, tabId } from '../../components/Tabs.jsx';
import { t } from '../../i18n/index.js';
import { cx, scrollIntoViewIfNeeded } from '../../lib/format.js';
import { LibraryEmpty } from '../documents/LibraryEmpty.jsx';
import './results.css';
import { sourceLabel } from '../../lib/source.js';
import { getLocale } from '../../i18n/index.js';

const PREFIX = 'browse';
const TIPS = [
  { key: 'Meaning', icon: 'sparkle' },
  { key: 'Keyword', icon: 'type' },
  { key: 'Source', icon: 'quote' },
];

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

export function BrowseView({ view, onViewChange, query, documentCount, documents = [], onAddDocuments, onRemoveDocument }) {
  const sectionRef = useRef(null);
  const [source, setSource] = useState(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const openSource = (value) => { setSource(value); setSourceOpen(true); };
  const closeSource = () => setSourceOpen(false);
  const location = (value) => sourceLabel(value, getLocale() === 'en');
  useEffect(() => { if (query) scrollIntoViewIfNeeded(sectionRef.current, 'start'); }, [query]);

  const items = [
    { value: 'results', icon: 'sparkle', label: t('results.tab') },
    { value: 'library', icon: 'book', label: t('documents.tab'), extra: <span className="tab-count">{documentCount}</span> },
  ];
  const title = query ? t('results.pendingTitle', { query: query.text }) : t('results.emptyTitle');
  const text = documentCount ? t('results.emptyText') : query ? t('results.noDocsQuery') : t('results.noDocsText');

  return (
    <section ref={sectionRef} className="browse reveal" style={{ '--i': 2 }} aria-label={t('results.regionLabel')}>
      <div className="browse-head">
        <TabList idPrefix={PREFIX} items={items} value={view} onChange={onViewChange} label={t('results.tabsLabel')} className="segmented browse-switch" indicatorClassName="segmented-thumb" />
      </div>
      {/* Both panes share one grid cell, so the well keeps one height when switching. */}
      <div className="well">
        <div className={cx('pane', view === 'results' && 'is-active')} role="tabpanel" id={panelId(PREFIX, 'results')} aria-labelledby={tabId(PREFIX, 'results')} inert={view !== 'results'}>
          {query ? <div className="live-results" aria-live="polite" aria-busy={query.state === 'loading'}>
            <h3>{t('results.pendingTitle', { query: query.text })}</h3>
            {query.state === 'loading' && <p role="status">{t('kb.searching')}</p>}
            {query.state === 'error' && <p role="alert">{t(`kb.errors.${query.code}`)}</p>}
            {query.state === 'done' && !query.results.length && <p>{t('kb.noResults')}</p>}
            <ol className="result-list">
              {query.results.map((hit) => <li key={hit.chunkId} className="result-card">
                <div className="result-meta"><strong>{hit.fileName}</strong><span>{t('kb.score')} {hit.score.toFixed(4)}</span></div>
                {hit.sectionPath.length > 0 && <p className="section-path">{hit.sectionPath.join(' › ')}</p>}
                {hit.source && <p className="section-path">{location(hit.source)}</p>}
                {hit.source?.warning && <p role="status">{t(hit.source.warning.startsWith('formula_missing') ? 'kb.formulaWarning' : 'kb.pdfWarning')}</p>}
                <p className="result-excerpt">{hit.text}</p>
                <button className="text-button" type="button" onClick={() => openSource(hit)}>{t('kb.source')}</button>
              </li>)}
            </ol>
          </div> : <div className="results-split">
            <GhostResults />
            <div className="results-copy">
              <h3 key={query?.id ?? 'idle'}>{title}</h3>
              <p><Phrases text={text} /></p>
              <ul className="tips">
                {TIPS.map((tip) => (
                  <li key={tip.key}>
                    <Icon name={tip.icon} />
                    <span><strong>{t(`results.tip${tip.key}Title`)}</strong><span><Phrases text={t(`results.tip${tip.key}Text`)} /></span></span>
                  </li>
                ))}
              </ul>
            </div>
          </div>}
        </div>
        <div className={cx('pane', view === 'library' && 'is-active')} role="tabpanel" id={panelId(PREFIX, 'library')} aria-labelledby={tabId(PREFIX, 'library')} inert={view !== 'library'}>
          {documents.length ? <ul className="library-list">{documents.map((doc) => <li key={doc.id}>
            <span><strong>{doc.fileName}</strong><small>{t('kb.chunks', { count: doc.chunks.length })}</small></span>
            {doc.warnings?.length > 0 && <small>{t('kb.documentWarning')}</small>}
            <div><button className="text-button" type="button" onClick={() => openSource({ fileName: doc.fileName, sectionPath: [], text: doc.chunks.map((chunk) => [chunk.sectionPath.join(' › '), location(chunk.source), chunk.text].filter(Boolean).join('\n')).join('\n\n') })}>{t('kb.source')}</button>
            <button className="text-button" type="button" onClick={() => onRemoveDocument(doc.id)}>{t('kb.remove')}</button></div>
          </li>)}</ul> : <LibraryEmpty onAdd={onAddDocuments} />}
        </div>
      </div>
      <Dialog open={sourceOpen} onClose={closeSource} onAfterClose={() => setSource(null)} titleId="source-title" className="dialog--source">
        <DialogHeader id="source-title" icon="file" title={source?.fileName ?? t('kb.sourceTitle')} closeLabel={t('common.close')} onClose={closeSource} />
        <div className="source-body"><p>{[source?.sectionPath?.join(' › '), location(source?.source)].filter(Boolean).join(' · ')}</p><pre>{source?.text}</pre></div>
      </Dialog>
    </section>
  );
}
