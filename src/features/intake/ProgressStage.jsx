import { Icon } from '../../components/Icon.jsx';
import { ProgressBar } from '../../components/ProgressBar.jsx';
import { t } from '../../i18n/index.js';
import { cx, fileExtension, formatNumber, formatSize } from '../../lib/format.js';
import { StageHead } from './StageHead.jsx';
import { PIPELINE, isRunning, itemFraction, pipelineStage, pipelineStates } from './stages.js';

const percent = (fraction) => `${formatNumber(Math.floor(fraction * 100))}%`;

function stageDetail(stage, item, download) {
  switch (stage) {
    case 'read': return t('pipeline.detail.read', { size: formatSize(item.size) });
    case 'parse': if (item.parsePages) return t('pipeline.detail.parsePages', { current: item.parsePage, total: item.parsePages });
      return t('pipeline.detail.parse', { format: fileExtension(item.name) || '?' });
    case 'model': return download?.total
      ? t('pipeline.detail.download', { percent: percent(download.loaded / download.total), loaded: formatSize(download.loaded), total: formatSize(download.total) })
      : t('pipeline.detail.model', { precision: item.precision });
    case 'chunk': return t('pipeline.detail.chunk');
    case 'embed': return t('pipeline.detail.embed', { current: item.processed, total: item.chunks });
    default: return t('pipeline.detail.write');
  }
}

function fileValue(item, download) {
  if (isRunning(item)) {
    const stage = pipelineStage(item);
    if (stage === 'embed') return `${item.processed} / ${item.chunks}`;
    if (stage === 'model' && download?.total) return percent(download.loaded / download.total);
    return t(`pipeline.stages.${stage ?? 'read'}`);
  }
  return t(`pipeline.result.${item.status}`);
}

// Step 3: the file in focus (running, else the last one finished) stage by stage, its own
// progress, the batch's progress, and the batch totals. Percentages appear only where a total
// is known: model bytes while downloading, chunks while embedding, files for the batch.
export function ProgressStage({ state, summary, focus, download }) {
  const states = pipelineStates(focus);
  const fraction = itemFraction(focus, download);
  const fileTone = focus?.status === 'error' ? 'error' : focus?.status === 'cancelled' ? 'muted' : undefined;
  // One fixed two-line note under the stages: what the current stage is doing, else how the
  // last batch ended. Every slot below is always rendered, so the column never changes height.
  const current = PIPELINE.find((stage) => states[stage] === 'current');
  const doneSteps = PIPELINE.filter((stage) => states[stage] === 'done' || states[stage] === 'skipped').length;
  const rail = Math.min(1, (doneSteps + (current ? fraction ?? 0.5 : 0)) / (PIPELINE.length - 1));
  // While files are parsed in parallel, say how many, next to the focused file's stage.
  const others = summary?.active ? [summary.parsing - (focus?.status === 'parsing' ? 1 : 0), summary.parsed] : [0, 0];
  const parallel = [others[0] > 0 ? t('pipeline.parallel', { parsing: others[0] }) : '', others[1] > 0 ? t('pipeline.parsedWaiting', { parsed: others[1] }) : ''].filter(Boolean).join(' · ');
  const note = isRunning(focus) && current ? [stageDetail(current, focus, download), parallel].filter(Boolean).join(' · ')
    : summary && !summary.active ? t('pipeline.finished', { done: summary.done, duplicates: summary.duplicates, failed: summary.failed + summary.cancelled })
      : t('pipeline.idleNote');
  const noteTone = isRunning(focus) ? 'is-active' : summary && !summary.active && summary.failed + summary.cancelled > 0 ? 'is-warning' : '';
  return (
    <li className={cx('intake-stage', 'stage-progress', state && `is-${state}`)}>
      <span className={cx('flow-arrow', summary && 'is-active')} aria-hidden="true"><Icon name="chevron-right" /></span>
      <StageHead index={3} step="index" state={state} />
      {/* The rail fills as the file moves through the steps; the current step shows its own
          progress (pages, chunks, download) or a sweep when it has no known total. */}
      <ol className="pipeline" aria-label={t('progress.stagesLabel')} style={{ '--rail': rail }}>
        {PIPELINE.map((stage) => {
          const value = states[stage];
          const own = value === 'current' ? fraction : null;
          return (
            <li key={stage} className={`is-${value}`} aria-current={value === 'current' ? 'step' : undefined}>
              <span className="pipeline-dot" aria-hidden="true"><Icon name={value === 'error' ? 'x' : 'check'} /></span>
              <span className="pipeline-name">{t(`pipeline.stages.${stage}`)}</span>
              <span className="pipeline-state">{value === 'current' && own !== null ? percent(own) : t(`pipeline.state.${value}`)}</span>
              {value === 'current' && <span className={cx('pipeline-mini', own === null && 'is-indeterminate')} aria-hidden="true"><span style={{ '--p': own ?? 0 }} /></span>}
            </li>
          );
        })}
      </ol>
      <p className={cx('pipeline-note', noteTone)} role="status" title={note}>{note}</p>
      <div className="pipeline-progress">
        <div className="pipeline-label">
          <span className="pipeline-file" title={focus?.name}>{focus ? focus.name : t('pipeline.idle')}</span>
          <span>{focus ? fileValue(focus, download) : ''}</span>
        </div>
        <ProgressBar value={focus ? fraction : 0} tone={fileTone} label={t('progress.barLabel')} valueText={focus ? fileValue(focus, download) : t('pipeline.idle')} />
        <div className="pipeline-label">
          <span>{summary ? t('pipeline.batch', { current: summary.position, total: summary.total }) : t('pipeline.batchLabel')}</span>
          <span>{summary ? percent(summary.fraction) : ''}</span>
        </div>
        <ProgressBar value={summary ? summary.fraction : 0} label={t('pipeline.batchLabel')} valueText={summary ? percent(summary.fraction) : t('pipeline.idle')} />
      </div>
      <dl className="pipeline-stats">
        <div><dt>{t('pipeline.stats.files')}</dt><dd>{summary ? `${summary.settled} / ${summary.total}` : '—'}</dd></div>
        <div><dt>{t('pipeline.stats.saved')}</dt><dd>{summary ? t('pipeline.stats.docs', { count: summary.done }) : '—'}</dd></div>
        <div><dt>{t('pipeline.stats.unfinished')}</dt><dd className={cx(summary?.failed > 0 && 'is-error')}>{summary ? summary.failed + summary.cancelled : '—'}</dd></div>
      </dl>
    </li>
  );
}