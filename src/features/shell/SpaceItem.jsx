import { useId } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { moveFocus, useAnchoredPopover } from '../../hooks/useAnchoredPopover.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/format.js';

// One space in the sidebar: select it, or open the "more" menu to rename / delete (both in
// dialogs, so the row never changes shape). The meta line shows documents, files waiting and,
// while files of this space are being processed, live progress, also when another space is open.
export function SpaceItem({ space, active, canDelete, onSelect, onRename, onDelete }) {
  const menuId = useId();
  const menu = useAnchoredPopover({ onOpen: (node) => node.querySelector('button:not(:disabled)')?.focus() });
  const label = t('spaces.actions', { name: space.name });
  const run = (action) => () => { menu.close(); action(); };
  const { activity } = space;
  return (
    <li className={cx('space-row', active && 'is-active', menu.open && 'has-menu')}>
      <button className={cx('space-card', active && 'is-active')} type="button" aria-current={active ? 'true' : undefined} onClick={onSelect}>
        <span className="space-avatar" aria-hidden="true">{space.initial}</span>
        <span className="space-main">
          <span className="space-name">{space.name}</span>
          <span className="space-meta">
            <span>{t('spaces.docs', { count: space.count })}</span>
            {activity?.running
              ? <span className="space-activity"><span className="status-dot status-dot--busy" aria-hidden="true" />{t('spaces.processing', { current: activity.position, total: activity.total })}</span>
              : activity?.waiting
                ? <span className="space-activity">{t('spaces.waiting')}</span>
                : space.queued > 0 && <span className="space-queued">{t('spaces.queued', { count: space.queued })}</span>}
          </span>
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
