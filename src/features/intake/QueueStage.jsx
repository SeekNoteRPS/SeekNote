import { useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { ProgressBar } from '../../components/ProgressBar.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { t } from '../../i18n/index.js';
import { cx, formatSize, prefersReducedMotion, badgeExtension } from '../../lib/format.js';
import { WAITING, finishedCount, startableCount } from '../../services/ingestion.js';
import { modelState } from '../engine/modelState.js';
import { StageHead } from './StageHead.jsx';
import { isRunning, itemFraction, pipelineStage } from './stages.js';

const SIZED = new Set(['pending', 'scheduled', 'parsing', 'parsed', 'embedding']);

// Localized reason for an error code; codes from third-party connectors fall back to a generic line.
export function errorText(code) {
  try { return t(`kb.errors.${code}`); } catch { return t('kb.errors.unknown'); }
}

function statusLine(item) {
  switch (item.status) {
    case 'scheduled': return t('queue.status.scheduled');
    case 'parsed': return t('queue.status.parsed');
    case 'parsing':
    case 'embedding': {
      const stage = pipelineStage(item) ?? 'read';
      if (stage === 'embed') return t('queue.status.embedding', { current: item.processed, total: item.chunks });
      if (stage === 'parse' && item.parsePages) return t('queue.status.parsingPages', { current: item.parsePage, total: item.parsePages });
      return t(`pipeline.stages.${stage}`);
    }
    case 'done': return t('queue.status.done', { count: item.chunks ?? 0, precision: item.precision });
    case 'duplicate': return t('queue.status.duplicate', { name: item.duplicateOf ?? item.name });
    case 'error': return t('queue.status.error');
    case 'cancelled': return t('queue.status.cancelled');
    default: return t('queue.status.pending');
  }
}

const STATUS_ICON = { done: 'check', duplicate: 'layers', error: 'alert', cancelled: 'stop' };

function QueueItem({ item, index, download, onRemove, onRetry }) {
  const [leaving, setLeaving] = useState(false);
  const waiting = WAITING.has(item.status);
  const retryable = item.status === 'error' || item.status === 'cancelled';
  const remove = () => (prefersReducedMotion() ? onRemove(item.key) : setLeaving(true));
  const fraction = itemFraction(item, download);
  return (
    <li
      className={cx('queued-file', `is-${item.status}`, isRunning(item) && 'is-running', leaving && 'is-leaving')}
      style={{ '--i': index }}
      onAnimationEnd={(event) => { if (leaving && event.animationName === 'item-out') onRemove(item.key); }}
    >
      <span className="queued-file-icon" aria-hidden="true">
        {STATUS_ICON[item.status] ? <Icon name={STATUS_ICON[item.status]} /> : <span>{badgeExtension(item.name) || '?'}</span>}
      </span>
      <div className="queued-file-details">
        <strong title={item.name}>{item.name}</strong>
        {/* Size matters before processing; afterwards the result line replaces it, so a narrow
            column never wraps a separator onto its own line. */}
        <span className="queued-file-meta">
          {SIZED.has(item.status) && <span>{formatSize(item.size)}</span>}
          {/* A failure shows its reason in place of the status, so the row keeps two lines. */}
          {item.status === 'error'
            ? <span className="file-error" role="alert" title={item.error?.message ?? ''}>{errorText(item.error?.code)}</span>
            : <span role={isRunning(item) ? undefined : 'status'}>{statusLine(item)}</span>}
        </span>
        {/* Progress: a thin bar along the row's bottom edge, outside the text lines. */}
        {isRunning(item) && <ProgressBar className="queued-file-progress" value={fraction} label={t('queue.fileProgress', { name: item.name })} />}
      </div>
      <div className="queued-file-actions">
        {retryable && <button className="icon-button icon-button--sm" type="button" onClick={() => onRetry(item.key)} aria-label={t('queue.retryFile', { name: item.name })} title={t('queue.retry')}><Icon name="retry" /></button>}
        {!waiting && <button className="icon-button icon-button--sm" type="button" onClick={remove} aria-label={t('queue.removeFile', { name: item.name })} title={t('common.remove')}><Icon name="x" /></button>}
      </div>
    </li>
  );
}

// Step 2: the files of this space and the one button that processes them.
export function QueueStage({ state, items, summary, busyElsewhere, model, connectorsLoading, download, onStart, onRetry, onRemove, onClear, onCancel }) {
  const startable = startableCount(items);
  const finished = finishedCount(items);
  const activeHere = Boolean(summary?.active);
  const retryOnly = startable > 0 && items.every((item) => item.status !== 'pending');
  const modelStatus = modelState(model, model.precision);
  const allWaiting = items.length > 0 && items.every((item) => WAITING.has(item.status));

  let label;
  let hint = null;
  if (activeHere && startable) label = t('queue.join', { count: startable });
  else if (activeHere) {
    // Count finished files; the second line says how many are parsed at the same time.
    label = t('queue.running', { current: summary.settled, total: summary.total });
    if (summary.parsing > 1) hint = t('queue.parallelHint', { count: summary.parsing });
  }
  else if (busyElsewhere && startable) { label = t('queue.queueBehind', { count: startable }); hint = t('queue.waitFor', { name: busyElsewhere }); }
  else if (startable) label = retryOnly ? t('queue.retryCount', { count: startable }) : t('intake.startCount', { count: startable });
  else label = finished && !items.some((item) => item.status === 'pending') ? t('queue.allDone') : t('progress.start');
  // The only model note in the queue: a short second line on the button while the weights
  // that will run are not cached yet (or are downloading).
  if (!hint && !activeHere && model.weight && modelStatus.state !== 'cached') {
    hint = modelStatus.state === 'loading' ? t('intake.modelLoading', { percent: modelStatus.percent }) : t('intake.modelFirst', { precision: model.weight.precision, size: formatSize(model.weight.bytes) });
  }
  const fill = activeHere ? summary.fraction : modelStatus.state === 'loading' ? modelStatus.fraction : 0;
  // A download started from the model list (not by processing) must finish first.
  const manualDownload = Boolean(model.job) && !activeHere && !busyElsewhere;
  const disabled = !startable || connectorsLoading || manualDownload;

  const clear = finished > 0
    ? <button className="text-button" type="button" onClick={() => onClear('finished')}>{t('queue.clearFinished')}</button>
    : items.length > 0 && <button className="text-button" type="button" disabled={allWaiting} onClick={() => onClear('all')}>{t('progress.clear')}</button>;

  return (
    <li className={cx('intake-stage', 'stage-queue', state && `is-${state}`)} aria-current={state === 'current' ? 'step' : undefined}>
      <span className={cx('flow-arrow', items.length > 0 && 'is-active')} aria-hidden="true"><Icon name="chevron-right" /></span>
      <StageHead index={2} step="process" state={state} aside={clear} />
      <p className="sr-only" role="status" aria-live="polite">{startable ? t('progress.description', { count: startable }) : ''}</p>
      {items.length > 0 ? (
        <ScrollArea as="ul" className="queue-scroll" viewportClassName="queue-list" aria-label={t('progress.filesLabel')}>
          {items.map((item, index) => <QueueItem key={item.key} item={item} index={index} download={download} onRemove={onRemove} onRetry={onRetry} />)}
        </ScrollArea>
      ) : (
        <div className="queue-empty">
          <span className="queue-ghost" aria-hidden="true"><i /><i /><i /></span>
          <span>{t('intake.queueEmpty')}</span>
        </div>
      )}
      <div className={cx('queue-footer', activeHere && 'is-running')}>
        <button
          className={cx('button button--primary button--block process-button', (activeHere || modelStatus.state === 'loading') && 'is-loading')}
          style={{ '--p': fill }}
          type="button"
          disabled={disabled}
          aria-describedby={hint ? 'process-hint' : undefined}
          onClick={onStart}
        >
          <span className="process-fill" aria-hidden="true" />
          <span className="process-main"><Icon name={activeHere && !startable ? 'clock' : 'zap'} /><span>{label}</span></span>
          {hint && <span className="process-hint" id="process-hint">{hint}</span>}
        </button>
        {/* Second row: a plain text button, clearly red, without a frame. */}
        {activeHere && <button className="text-button tone-danger queue-cancel" type="button" onClick={onCancel}><Icon name="stop" /><span>{t('queue.cancel')}</span></button>}
      </div>
    </li>
  );
}
