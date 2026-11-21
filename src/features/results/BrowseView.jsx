import { useEffect, useRef } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Phrases } from '../../components/Phrases.jsx';
import { TabList, panelId, tabId } from '../../components/Tabs.jsx';
import { t } from '../../i18n/index.js';
import { cx, scrollIntoViewIfNeeded } from '../../lib/format.js';
import { LibraryEmpty } from '../documents/LibraryEmpty.jsx';
import './results.css';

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

export function BrowseView({ view, onViewChange, query, documentCount, onAddDocuments }) {
  const sectionRef = useRef(null);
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
          <div className="results-split">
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
          </div>
        </div>
        <div className={cx('pane', view === 'library' && 'is-active')} role="tabpanel" id={panelId(PREFIX, 'library')} aria-labelledby={tabId(PREFIX, 'library')} inert={view !== 'library'}>
          <LibraryEmpty onAdd={onAddDocuments} />
        </div>
      </div>
    </section>
  );
}
