import { ConfirmButton } from '../../components/ConfirmButton.jsx';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { cx, formatSize } from '../../lib/format.js';
import './model.css';
import { modelState } from './modelState.js';

// Second line under the sidebar's model choice: a slim track, then a fixed-width end that
// says what to do next.
//   idle     empty track · [↓ 下载 681 MB]          the files are missing: one labelled button
//   loading  track fills (scaleX) · 26% · × cancel
//   cached   full track (success) · ✓ 本机可用 · 🗑 remove (where `removable`; press twice)
//   error    empty track · 下载失败 · ↻ retry
// The end keeps one width in every state, so the track and the layout around it never move.
// locked: an import is running (it may still need the files), so nothing can be changed.
export function ModelProgress({ model, weight, removable = false, locked = false }) {
  const precision = weight.precision;
  const status = modelState(model, precision);
  const size = formatSize(weight.bytes);
  const fill = status.state === 'cached' ? 1 : status.fraction;

  let end;
  if (status.state === 'idle') {
    end = (
      <button className="text-button tone-accent model-get" type="button" onClick={() => model.download(precision)} disabled={status.busy} aria-label={t('model.downloadLabel', { precision, size })}>
        <Icon name="download" /><span>{t('model.getSize', { size })}</span>
      </button>
    );
  } else {
    let action = <span className="model-progress-slot" aria-hidden="true" />;
    if (status.state === 'loading') {
      action = <button className="icon-button icon-button--sm" type="button" onClick={model.cancel} aria-label={t('model.cancelLabel', { precision })} title={t('model.cancelLabel', { precision })}><Icon name="x" /></button>;
    } else if (status.state === 'error') {
      action = <button className="icon-button icon-button--sm tone-accent" type="button" onClick={() => model.download(precision)} disabled={status.busy} aria-label={t('model.retryLabel', { precision, size })} title={t('model.retryLabel', { precision, size })}><Icon name="retry" /></button>;
    } else if (removable) {
      action = <ConfirmButton className="icon-button icon-button--sm" icon="trash" ariaLabel={t('model.remove', { precision })} confirmAriaLabel={t('model.removeConfirm', { precision })} disabled={status.busy || locked} onConfirm={() => model.remove(precision)} />;
    }
    end = (
      <>
        <span className="model-progress-status">
          {status.state === 'cached' && <Icon name="check" />}
          {status.state === 'loading' ? t('model.percent', { percent: status.percent }) : t(status.state === 'cached' ? 'model.cachedShort' : 'model.failedShort')}
        </span>
        {action}
      </>
    );
  }

  return (
    <div className={cx('model-progress', `is-${status.state}`)} style={{ '--p': fill }} title={status.state === 'error' ? model.error.message : undefined}>
      <span className="model-track" aria-hidden="true"><span /></span>
      <span className="model-progress-end">{end}</span>
      {/* Announce coarse progress (quarters) and completion, not every percent. */}
      <span className="sr-only" role="status">{status.state === 'loading' ? t('model.downloadingPercent', { precision, percent: Math.floor(status.percent / 25) * 25 }) : status.state === 'cached' ? t('model.cachedLabel', { precision }) : ''}</span>
    </div>
  );
}

// The one action for a precision's files, as a pill (engine dialog, model details):
//   missing   [↓ 下载 1.3 GB]   downloads
//   loading   [42%  ×]          the pill fills from the left (scaleX); press to cancel
//   failed    [↻ 重试]
//   here      [🗑 移除]          two presses (ConfirmButton), where this page may remove them
// Nothing when the files are here and can't be removed from the page.
export function ModelAction({ model, weight, locked = false }) {
  const precision = weight.precision;
  const status = modelState(model, precision);
  const size = formatSize(weight.bytes);
  if (status.state === 'cached') {
    if (!model.canRemove?.(precision)) return null;
    return (
      <ConfirmButton
        className="model-action tone-danger"
        icon="trash"
        label={t('model.removeShort')}
        confirmLabel={t('model.removeConfirmShort')}
        ariaLabel={t('model.remove', { precision })}
        confirmAriaLabel={t('model.removeConfirm', { precision })}
        disabled={status.busy || locked}
        onConfirm={() => model.remove(precision)}
      />
    );
  }
  const loading = status.state === 'loading';
  const failed = status.state === 'error';
  return (
    <button
      className={cx('model-action tone-accent', `is-${status.state}`)}
      style={{ '--p': status.fraction }}
      type="button"
      onClick={loading ? model.cancel : () => model.download(precision)}
      disabled={status.busy || (locked && !loading)}
      aria-label={loading ? t('model.cancelLabel', { precision }) : t(failed ? 'model.retryLabel' : 'model.downloadLabel', { precision, size })}
      title={failed ? model.error.message : undefined}
    >
      <span className="model-action-fill" aria-hidden="true" />
      {loading
        ? <><span className="model-action-value">{t('model.percent', { percent: status.percent })}</span><Icon name="x" /></>
        : <><Icon name={failed ? 'retry' : 'download'} /><span>{failed ? t('model.retryShort') : t('model.getSize', { size })}</span></>}
      <span className="sr-only" role="status">{loading ? t('model.downloadingPercent', { precision, percent: Math.floor(status.percent / 25) * 25 }) : ''}</span>
    </button>
  );
}
