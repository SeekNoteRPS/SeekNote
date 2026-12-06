import { useEffect, useRef, useState } from 'react';
import { useHeightTransition } from '../../hooks/useHeightTransition.js';
import { Icon } from '../../components/Icon.jsx';
import { getLocale, t } from '../../i18n/index.js';
import { cx, formatSize, badgeExtension } from '../../lib/format.js';
import { documentCoverage, documentWarnings } from '../../lib/source.js';

const CONFIRM_MS = 4000;

// Delete asks once more in place: the first press arms the button for a few seconds.
function DeleteButton({ name, onConfirm }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      className={cx('text-button', armed && 'is-danger')}
      type="button"
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      onBlur={() => setArmed(false)}
      aria-label={armed ? t('library.confirmDelete', { name }) : t('library.delete', { name })}
    >
      <Icon name="trash" /><span>{t(armed ? 'library.confirmShort' : 'kb.remove')}</span>
    </button>
  );
}

function DocumentRow({ document, selected, onToggle, onOpen, onRemove }) {
  const [showWarnings, setShowWarnings] = useState(false);
  const mainRef = useRef(null);
  const captureHeight = useHeightTransition(mainRef, showWarnings);
  const time = new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit' }).format(document.addedAt);
  const coverage = documentCoverage(document);
  const warnings = documentWarnings(document);
  const meta = [t('kb.chunks', { count: document.chunks }), coverage, document.size ? formatSize(document.size) : null, (document.precisions ?? []).join(' · '), t('library.addedAt', { time })].filter(Boolean);
  return (
    <li className={cx('doc-row', selected && 'is-selected')}>
      <label className="doc-check">
        <input type="checkbox" checked={selected} onChange={() => onToggle(document.id)} aria-label={t('library.select', { name: document.fileName })} />
        <span className="doc-icon" aria-hidden="true">{badgeExtension(document.fileName)}</span>
      </label>
      <div ref={mainRef} className="doc-main">
        <strong title={document.fileName}>{document.fileName}</strong>
        <span className="doc-meta">{meta.map((part) => <span key={part}>{part}</span>)}</span>
        {warnings.length > 0 && (
          <>
            <button className="doc-warning-toggle" type="button" aria-expanded={showWarnings} onClick={() => { captureHeight(); setShowWarnings((value) => !value); }}>
              <Icon name="info" /><span>{t('library.warningCount', { count: warnings.length })}</span><Icon name="chevron" className={cx(showWarnings && 'is-flipped')} />
            </button>
            {showWarnings && <ul className="doc-warnings">{warnings.map((note) => <li key={note}>{note}</li>)}</ul>}
          </>
        )}
      </div>
      <div className="doc-actions">
        <button className="text-button" type="button" onClick={() => onOpen(document)}><Icon name="file" /><span>{t('kb.source')}</span></button>
        <DeleteButton name={document.fileName} onConfirm={() => onRemove(document.id)} />
      </div>
    </li>
  );
}

// Documents in the order given (the toolbar filters and sorts); a checkbox per row for batch
// actions, which also shows on the file icon on hover.
export function DocumentList({ documents, selected, onToggle, onOpen, onRemove }) {
  if (!documents.length) return <p className="library-none">{t('library.noMatch')}</p>;
  return <ul className="library-list">{documents.map((document) => <DocumentRow key={document.id} document={document} selected={selected.has(document.id)} onToggle={onToggle} onOpen={onOpen} onRemove={onRemove} />)}</ul>;
}
