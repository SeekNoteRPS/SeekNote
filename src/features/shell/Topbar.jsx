import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/format.js';
import { LocaleToggle } from '../appearance/LocaleToggle.jsx';
import { ThemeToggle } from '../appearance/ThemeToggle.jsx';

// No full-width bar: two floating islands over the canvas. A soft fade appears behind them
// once the page scrolls, so content passing underneath stays readable without any blur.
export function Topbar({ isDrawer, drawerOpen, onOpenDrawer, menuRef, sidebarId, spaceName, documentCount, onOpenDialog }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={cx('topbar', scrolled && 'is-scrolled')}>
      <div className="island island--crumb">
        {isDrawer && (
          <button ref={menuRef} className="icon-button" type="button" onClick={onOpenDrawer} aria-controls={sidebarId} aria-expanded={drawerOpen} aria-label={t('workspace.openMenu')}><Icon name="menu" /></button>
        )}
        <span className="crumb">
          {!isDrawer && <Icon name="folder" />}
          <strong>{spaceName}</strong>
          <span className="badge">{t('workspace.documentCount', { count: documentCount })}</span>
        </span>
      </div>
      <div className="island island--tools">
        <LocaleToggle />
        <ThemeToggle />
        <button className="icon-button" type="button" onClick={() => onOpenDialog('appearance')} aria-label={t('appearance.open')} title={t('appearance.open')}><Icon name="palette" /></button>
      </div>
    </header>
  );
}
