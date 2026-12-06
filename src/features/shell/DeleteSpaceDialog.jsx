import { useRef } from 'react';
import { Dialog, DialogHeader } from '../../components/Dialog.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { formatList } from '../../lib/format.js';

// Deleting a space removes its documents in every precision, its queue and its history, and
// stops work in progress, so it is always confirmed with the actual contents listed.
export function DeleteSpaceDialog({ space, onCancel, onConfirm }) {
  // Keep showing the last space while the dialog plays its exit animation.
  const last = useRef(null);
  if (space) last.current = space;
  const shown = space ?? last.current;
  const perPrecision = Object.entries(shown?.counts ?? {}).filter(([, count]) => count > 0).map(([precision, count]) => `${precision} ${count}`);
  return (
    <Dialog open={Boolean(space)} onClose={onCancel} titleId="delete-space-title" className="dialog--confirm">
      <DialogHeader id="delete-space-title" icon="trash" title={t('spaces.deleteTitle', { name: shown?.name ?? '' })} description={t('spaces.deleteDescription')} closeLabel={t('common.cancel')} onClose={onCancel} />
      <ScrollArea className="dialog-scroll" viewportClassName="dialog-body">
        <dl className="confirm-facts">
          <div><dt>{t('spaces.documents')}</dt><dd>{t('spaces.docs', { count: shown?.total ?? 0 })}{perPrecision.length > 1 && <small>{formatList(perPrecision)}</small>}</dd></div>
          <div><dt>{t('spaces.queuedLabel')}</dt><dd>{t('spaces.files', { count: shown?.queued ?? 0 })}</dd></div>
        </dl>
        {shown?.activity?.running && <p className="confirm-warning" role="alert"><Icon name="alert" /><span>{t('spaces.deleteRunning')}</span></p>}
      </ScrollArea>
      <div className="dialog-footer">
        <button className="button button--secondary" type="button" onClick={onCancel}>{t('common.cancel')}</button>
        <button className="button button--danger" type="button" onClick={onConfirm}><Icon name="trash" /><span>{t('spaces.deleteAction')}</span></button>
      </div>
    </Dialog>
  );
}
