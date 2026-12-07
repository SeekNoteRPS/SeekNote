import { createPortal } from 'react-dom';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';

// Page-wide drop target shown while files are dragged over the window.
export function DropOverlay() {
  return createPortal(
    <div className="drop-overlay" aria-hidden="true">
      <div className="drop-overlay-card">
        <span className="drop-overlay-icon"><Icon name="upload" /></span>
        <strong>{t('import.overlayTitle')}</strong>
        <span>{t('import.overlayHint')}</span>
      </div>
    </div>,
    document.body,
  );
}
