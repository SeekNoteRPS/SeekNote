import { useRef } from 'react';
import { Dialog, DialogHeader } from '../../components/Dialog.jsx';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';

// Deleting a space removes its seekdb collection, so it is always confirmed.
export function DeleteSpaceDialog({ space, onCancel, onConfirm }) {
  // Keep showing the last space while the dialog plays its exit animation.
  const last = useRef(null);
  if (space) last.current = space;
  const shown = space ?? last.current;

  return (
    <Dialog open={Boolean(space)} onClose={onCancel} titleId="delete-space-title" className="dialog--confirm">
      <DialogHeader id="delete-space-title" icon="trash" title={t('spaces.deleteTitle', { name: shown?.name ?? '' })} description={t('spaces.deleteDescription')} closeLabel={t('common.cancel')} onClose={onCancel} />
      <div className="dialog-body">
        <dl className="confirm-facts">
          <div><dt>{t('spaces.collection')}</dt><dd><code>{shown?.collection}</code></dd></div>
          <div><dt>{t('spaces.contents')}</dt><dd>{t('spaces.contentsValue', { docs: shown?.count ?? 0, queued: shown?.queued ?? 0 })}</dd></div>
        </dl>
      </div>
      <div className="dialog-footer">
        <button className="button button--secondary" type="button" onClick={onCancel}>{t('common.cancel')}</button>
        <button className="button button--danger" type="button" onClick={onConfirm}><Icon name="trash" /><span>{t('spaces.deleteAction')}</span></button>
      </div>
    </Dialog>
  );
}
