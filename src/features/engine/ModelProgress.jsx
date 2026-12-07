import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { cx, formatSize } from '../../lib/format.js';
import './model.css';
import { modelState } from './modelState.js';

const STATUS = { idle: 'model.notCached', cached: 'model.cachedShort', error: 'model.failedShort' };

// Second line under a model choice: a slim track + status + one icon action, all fixed width.
//   idle     empty track · 未下载 · ↓ download
//   loading  track fills (scaleX) · 26% · × cancel
//   cached   full track (success) · ✓ 已缓存 · 🗑 remove (only where `removable`)
//   error    empty track · 下载失败 · ↓ retry
// Nothing changes size between states, so the surrounding layout never moves.
export function ModelProgress({ model, weight, removable = false }) {
  const precision = weight.precision;
  const status = modelState(model, precision);
  const size = formatSize(weight.bytes);
  const fill = status.state === 'cached' ? 1 : status.fraction;

  let action = null;
  if (status.state === 'loading') {
    action = { icon: 'x', label: t('model.cancelLabel', { precision }), onClick: model.cancel };
  } else if (status.state === 'cached') {
    if (removable) action = { icon: 'trash', label: t('model.remove', { precision }), onClick: () => model.remove(precision), disabled: status.busy };
  } else {
    action = { icon: 'download', label: t(status.state === 'error' ? 'model.retryLabel' : 'model.downloadLabel', { precision, size }), onClick: () => model.download(precision), disabled: status.busy };
  }

  return (
    <div className={cx('model-progress', `is-${status.state}`)} style={{ '--p': fill }} title={status.state === 'error' ? model.error.message : undefined}>
      <span className="model-track" aria-hidden="true"><span /></span>
      <span className="model-progress-status">
        {status.state === 'cached' && <Icon name="check" />}
        {status.state === 'loading' ? t('model.percent', { percent: status.percent }) : t(STATUS[status.state])}
      </span>
      {action
        ? <button className="icon-button icon-button--sm" type="button" onClick={action.onClick} disabled={action.disabled} aria-label={action.label} title={action.label}><Icon name={action.icon} /></button>
        : <span className="model-progress-slot" aria-hidden="true" />}
      {/* Announce coarse progress (quarters) and completion, not every percent. */}
      <span className="sr-only" role="status">{status.state === 'loading' ? t('model.downloadingPercent', { precision, percent: Math.floor(status.percent / 25) * 25 }) : status.state === 'cached' ? t('model.cachedLabel', { precision }) : ''}</span>
    </div>
  );
}

// Compact status chip for the engine dialog's model list. One fixed-size pill per state:
//   idle     "↓ 下载"   → click downloads
//   loading  "42% ×"   the pill fills from the left (scaleX) → click cancels
//   cached   "✓ 已缓存" static (removal lives in the cache panel)
//   error    "↓ 重试"   → click retries
export function ModelChip({ model, weight }) {
  const precision = weight.precision;
  const status = modelState(model, precision);
  const size = formatSize(weight.bytes);

  if (status.state === 'cached') {
    return <span className="model-chip is-cached"><Icon name="check" /><span>{t('model.cachedShort')}</span></span>;
  }
  const loading = status.state === 'loading';
  return (
    <button
      className={cx('model-chip', `is-${status.state}`)}
      style={{ '--p': status.fraction }}
      type="button"
      onClick={loading ? model.cancel : () => model.download(precision)}
      disabled={status.busy}
      aria-label={loading ? t('model.cancelLabel', { precision }) : t(status.state === 'error' ? 'model.retryLabel' : 'model.downloadLabel', { precision, size })}
      title={status.state === 'error' ? model.error.message : undefined}
    >
      <span className="model-chip-fill" aria-hidden="true" />
      {loading
        ? <><span className="model-chip-value">{t('model.percent', { percent: status.percent })}</span><Icon name="x" /></>
        : <><Icon name="download" /><span>{t(status.state === 'error' ? 'model.retryShort' : 'model.getShort')}</span></>}
      <span className="sr-only" role="status">{loading ? t('model.downloadingPercent', { precision, percent: Math.floor(status.percent / 25) * 25 }) : ''}</span>
    </button>
  );
}
