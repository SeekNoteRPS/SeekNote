import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/format.js';
import { LocaleToggle } from '../appearance/LocaleToggle.jsx';
import { ThemeToggle } from '../appearance/ThemeToggle.jsx';

// Two floating islands over the content column (outside its scroll region, so they never
// move). A soft fade appears behind them once the content is scrolled.
export function Topbar({ isDrawer, sidebarShown, onToggleSidebar, menuRef, sidebarId, spaceName, documentCount, onOpenDialog, scrollRef }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const scroller = scrollRef?.current;
    if (!scroller) return undefined;
    const onScroll = () => setScrolled(scroller.scrollTop > 4);
    onScroll();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [scrollRef]);
  const toggleLabel = isDrawer ? t('workspace.openMenu') : t(sidebarShown ? 'workspace.hideSidebar' : 'workspace.showSidebar');
  return (
    <header className={cx('topbar', 'reveal', scrolled && 'is-scrolled')} style={{ '--i': 0 }}>
      <div className="island island--crumb">
        {/* One place for the sidebar control: it moves with this bar while the sidebar slides. */}
        <button ref={menuRef} className="icon-button" type="button" onClick={onToggleSidebar} aria-controls={sidebarId} aria-expanded={sidebarShown} aria-label={toggleLabel} title={toggleLabel}>
          <Icon name={isDrawer ? 'menu' : 'sidebar'} />
        </button>
        <span className="crumb">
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
