import { Icon } from '../../components/Icon.jsx';
import { Phrases } from '../../components/Phrases.jsx';
import { t } from '../../i18n/index.js';
import './documents.css';

// Library tab content. Only an empty state for now: nothing is indexed until processing exists.
export function LibraryEmpty({ onAdd }) {
  return (
    <div className="empty-state documents-empty">
      <div className="documents-visual" aria-hidden="true">
        <span className="documents-sheet documents-sheet--left" />
        <span className="documents-sheet documents-sheet--right" />
        <span className="documents-sheet documents-sheet--front"><Icon name="book" /></span>
      </div>
      <h3>{t('documents.emptyTitle')}</h3>
      <p><Phrases text={t('documents.emptyDescription')} /></p>
      <button className="button button--tonal" type="button" onClick={onAdd}><Icon name="plus" /><span>{t('documents.add')}</span></button>
    </div>
  );
}
