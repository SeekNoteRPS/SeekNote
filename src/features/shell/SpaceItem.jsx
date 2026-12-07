import { useId } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { moveFocus, useAnchoredPopover } from '../../hooks/useAnchoredPopover.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/format.js';

// One space in the sidebar: select, plus a "more" menu for rename / delete. Both actions open
// dialogs, so the row itself never changes shape. The card and the "more" button are siblings
// (no nested buttons); the menu is a top-layer popover anchored to the button.
export function SpaceItem({ space, active, canDelete, onSelect, onRename, onDelete }) {
  const menuId = useId();
  const menu = useAnchoredPopover({ onOpen: (node) => node.querySelector('button:not(:disabled)')?.focus() });
  const label = t('spaces.actions', { name: space.name });
  const run = (action) => () => { menu.close(); action(); };

  return (
    <li className={cx('space-row', active && 'is-active', menu.open && 'has-menu')}>
      <button className={cx('space-card', active && 'is-active')} type="button" aria-current={active ? 'true' : undefined} onClick={onSelect} onDoubleClick={onRename}>
        <span className="space-avatar" aria-hidden="true">{space.initial}</span>
        <span className="space-main">
          <span className="space-name">{space.name}</span>
          <span className="space-meta">
            <span>{t('spaces.docs', { count: space.count })}</span>
            {space.queued > 0 && <span className="space-queued">{t('spaces.queued', { count: space.queued })}</span>}
          </span>
          {active && <span className="space-collection"><Icon name="database" /><code>{space.collection}</code></span>}
        </span>
      </button>
      <button ref={menu.anchorRef} className="icon-button icon-button--sm space-more" type="button" popoverTarget={menuId} aria-haspopup="menu" aria-expanded={menu.open} aria-label={label} title={label}>
        <Icon name="more" />
      </button>
      <div ref={menu.popoverRef} id={menuId} className="popover-menu" popover="auto" role="menu" aria-label={label} onKeyDown={(event) => moveFocus(event, 'button:not(:disabled)')}>
        <button type="button" role="menuitem" onClick={run(onRename)}><Icon name="edit" /><span>{t('spaces.rename')}</span></button>
        <button type="button" role="menuitem" className="is-danger" disabled={!canDelete} onClick={run(onDelete)}>
          <Icon name="trash" />
          <span>{t('spaces.delete')}{!canDelete && <small>{t('spaces.lastSpace')}</small>}</span>
        </button>
      </div>
    </li>
  );
}
