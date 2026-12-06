import { useEffect, useId, useState } from 'react';
import { Dialog, DialogHeader } from '../../components/Dialog.jsx';
import { Icon } from '../../components/Icon.jsx';
import { Phrases } from '../../components/Phrases.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { TabList, panelId, tabId } from '../../components/Tabs.jsx';
import { modelConfig } from '../../config/model.js';
import { useAnchoredPopover } from '../../hooks/useAnchoredPopover.js';
import { usePerfLog } from '../../hooks/usePerfLog.js';
import { getLocale, t } from '../../i18n/index.js';
import { cx, formatNumber, formatSize } from '../../lib/format.js';
import { STAGES, clear as clearLog, toCsv } from '../../lib/perfLog.js';
import { BackendStatus } from './BackendStatus.jsx';
import { ModelChip } from './ModelProgress.jsx';
import { modelOptions } from './ModelSelect.jsx';
import './engine.css';

const PREFIX = 'engine';
const RECENT = 20;
const FOOTER_NOTES = { models: { icon: 'info', text: 'engine.sizeNote' } };
const formatRatio = (value) => formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const formatMs = (ms) => (ms >= 1000
  ? t('perf.seconds', { value: formatNumber(ms / 1000, { maximumFractionDigits: 2 }) })
  : t('perf.ms', { value: formatNumber(ms, { maximumFractionDigits: ms < 10 ? 1 : 0 }) }));

// Entries written by another version of the app may carry a stage this one has no name for.
function label(group, stage, fallback) {
  try { return t(`perf.${group}.${stage}`); } catch { return fallback; }
}
// What each stage measures, on demand: one popover instead of a note on every row.
function StageGuide() {
  const guideId = useId();
  const popover = useAnchoredPopover();
  return (
    <>
      <button ref={popover.anchorRef} className="icon-button icon-button--sm" type="button" popoverTarget={guideId} aria-expanded={popover.open} aria-label={t('perf.guide')} title={t('perf.guide')}>
        <Icon name="info" />
      </button>
      <div ref={popover.popoverRef} id={guideId} className="popover-menu stage-guide" popover="auto" role="dialog" aria-label={t('perf.guide')}>
        <dl>
          {STAGES.map((stage) => (
            <div key={stage}><dt>{t(`perf.stages.${stage}`)}</dt><dd>{t(`perf.notes.${stage}`)}</dd></div>
          ))}
        </dl>
        <p>{t('perf.guideContext')}</p>
      </div>
    </>
  );
}

// Raw log for inspecting single runs: the 20 most recent entries by default, the full log on
// request; CSV export always contains everything that is stored.
function PerfLog() {
  const entries = usePerfLog();
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? entries : entries.slice(0, RECENT);
  const time = new Intl.DateTimeFormat(getLocale(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([toCsv(entries)], { type: 'text/csv' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `seeknote-perf-${new Date().toISOString().slice(0, 10)}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="perf-log-panel" aria-labelledby="perf-log-title">
      <div className="perf-log-head">
        <h3 className="engine-heading" id="perf-log-title">{t('perf.logTitle')}</h3>
        <span className="perf-log-count">{entries.length > shown.length ? t('perf.recentOf', { shown: shown.length, total: entries.length }) : t('perf.count', { count: entries.length })}</span>
        <StageGuide />
        <button className="text-button" type="button" onClick={exportCsv} disabled={!entries.length}><Icon name="download" />{t('perf.export')}</button>
        <button className="icon-button icon-button--sm" type="button" onClick={clearLog} disabled={!entries.length} aria-label={t('perf.clear')} title={t('perf.clear')}><Icon name="trash" /></button>
      </div>
      {entries.length ? (
        <ScrollArea as="ol" className="perf-log-scroll" viewportClassName="perf-log">
          {shown.map((entry) => (
            <li key={entry.id}>
              <span className="perf-log-stage" title={label('notes', entry.stage, '')}>{label('stages', entry.stage, entry.stage)}</span>
              <span className="perf-log-ms">{formatMs(entry.ms)}</span>
              <span className="perf-log-meta">
                <time dateTime={new Date(entry.at).toISOString()}>{time.format(entry.at)}</time>
                {[entry.backend ? t(`backend.${entry.backend}Short`) : null, entry.precision, entry.bytes ? formatSize(entry.bytes) : null, entry.items ? t('perf.items', { count: entry.items }) : null].filter(Boolean).map((part) => <span key={part}>{part}</span>)}
              </span>
            </li>
          ))}
          {entries.length > RECENT && (
            <li className="perf-log-more">
              <button className="text-button" type="button" onClick={() => setShowAll((all) => !all)}>{showAll ? t('perf.showRecent', { count: RECENT }) : t('perf.showAll', { count: entries.length })}</button>
            </li>
          )}
        </ScrollArea>
      ) : (
        <p className="perf-empty"><Icon name="clock" /><span><Phrases text={t('perf.empty')} /></span></p>
      )}
    </section>
  );
}

// Overview = runtime status (left) + timing log (right), on one page.
function Overview({ probe, model }) {
  const cached = model.weight && model.cached[model.weight.precision];
  return (
    <div className="engine-overview">
      <section className="overview-status" aria-labelledby="overview-status-title">
        <h3 className="engine-heading" id="overview-status-title">{t('engine.statusTitle')}</h3>
        <dl className="engine-status">
          <div><dt><Icon name="zap" /><span>{t('engine.backend')}</span></dt><dd><BackendStatus probe={probe} /></dd></div>
          <div><dt><Icon name="cpu" /><span>{t('runtime.thread')}</span></dt><dd>{t(`runtime.threads.${probe.mode}`)}{probe.mode === 'worker' && probe.parsers > 1 && ` · ${t('runtime.parsers', { count: probe.parsers })}`}</dd></div>
          <div>
            <dt><Icon name="layers" /><span>{t('engine.model')}</span></dt>
            <dd>{model.precision ?? t('common.emptyValue')}{model.choice === 'auto' && <span className="badge badge--accent">{t('model.autoTag')}</span>}</dd>
          </div>
          <div><dt><Icon name="download" /><span>{t('model.cacheTitle')}</span></dt><dd className={cx(cached && 'is-ok')}>{t(cached ? 'model.cachedShort' : 'model.notCached')}</dd></div>
          <div><dt><Icon name="database" /><span>{t('engine.database')}</span></dt><dd>{t('engine.databaseValue')}</dd></div>
        </dl>
        <p className="engine-note"><Phrases text={t('engine.backendNote')} /></p>
      </section>
      <PerfLog />
    </div>
  );
}

// One line per choice: radio · name · size, and a compact status chip on the right that
// downloads, shows progress inside itself, or reads "cached".
function ModelRow({ option, model, baseline }) {
  const checked = option.value === model.choice;
  const meta = !option.weight
    ? (option.target ? t('model.autoSub', { precision: option.target }) : t('model.autoPending'))
    : t(option.weight.device === 'webgpu' ? 'model.sizeGpu' : 'model.sizeCpu', { size: option.size });

  return (
    <div className={cx('model-row', checked && 'is-checked')}>
      <label className="model-row-main">
        <input className="sr-only" type="radio" name="model-choice" value={option.value} checked={checked} disabled={model.selectionLocked} onChange={() => model.setChoice(option.value)} />
        <span className="radio-dot" aria-hidden="true" />
        <span className="model-row-text">
          <span className="model-row-title"><strong>{option.title}</strong>{option.recommended && <span className="badge badge--accent">{t('model.recommended')}</span>}</span>
          <span className="model-row-meta">{meta}</span>
        </span>
      </label>
      {option.weight && <ModelChip model={model} weight={option.weight} />}
    </div>
  );
}

// Left: choose and download. Right: what is stored on this device (and removal), then the
// model facts. Choosing and storage management are separate, so neither crowds the other.
function ModelFiles({ model }) {
  const baseline = modelConfig.weights.find((weight) => weight.baseline) ?? modelConfig.weights[0];
  const { usage, quota, persisted, canPersist } = model.storage;
  const cachedWeights = modelConfig.weights.filter((weight) => model.cached[weight.precision]);

  return (
    <div className="engine-models">
      <div className="model-list" role="radiogroup" aria-labelledby="model-list-title">
        <h3 className="engine-heading" id="model-list-title">{t('model.chooseTitle')}</h3>
        {modelOptions(model).map((option) => <ModelRow key={option.value} option={option} model={model} baseline={baseline} />)}
      </div>

      <div className="model-side">
        <section className="cache-panel" aria-labelledby="cache-title">
          <h3 className="engine-heading" id="cache-title">{t('model.cacheTitle')}</h3>
          <p className="cache-usage"><strong>{formatSize(usage)}</strong><span>{t('model.quota', { quota: formatSize(quota) })}</span></p>
          {cachedWeights.length ? (
            <ul className="cache-list">
              {cachedWeights.map((weight) => (
                <li key={weight.precision}>
                  <span className="cache-name">{weight.precision}</span>
                  <span className="cache-size">{formatSize(weight.bytes)}</span>
                  {model.sources?.[weight.precision] === 'server'
                    ? <span className="cache-source">{t('model.sourceLocal')}</span>
                    : <button className="text-button" type="button" onClick={() => model.remove(weight.precision)} disabled={Boolean(model.job)} aria-label={t('model.remove', { precision: weight.precision })}>{t('model.removeShort')}</button>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="cache-empty">{t('model.cacheEmpty')}</p>
          )}
          <div className="cache-pin">
            <span><Icon name="pin" />{t('model.storagePin')}</span>
            {persisted ? <span className="is-ok">{t('model.pinned')}</span>
              : canPersist ? <button className="text-button" type="button" onClick={model.persist}>{t('model.persist')}</button>
                : <span>{t('model.notPinned')}</span>}
          </div>
        </section>

        <section className="model-facts-panel" aria-labelledby="model-facts-title">
          <h3 className="engine-heading" id="model-facts-title">{t('engine.model')}</h3>
          <dl className="model-facts">
            <div><dt>{modelConfig.id}</dt><dd>{model.precision && <span className="badge badge--accent">{model.precision}</span>}</dd></div>
            <div><dt>{t('runtime.vector')}</dt><dd>{t('runtime.dimensions', { count: modelConfig.dimensions })}</dd></div>
            <div><dt>{t('engine.quality')}</dt><dd>{t('common.emptyValue')}</dd></div>
          </dl>
        </section>
        <p className="engine-note phone-note"><Phrases text={t('engine.sizeNote')} /></p>
        {model.error && <p className="engine-error" role="alert">{t('model.errorDetail', { precision: model.error.precision, message: model.error.message })}</p>}
      </div>
    </div>
  );
}

export function EngineDialog({ open, initialTab = 'overview', onClose, probe, model }) {
  const [tab, setTab] = useState(initialTab);
  // Each opening starts on the requested tab ("change model" opens the model list directly).
  useEffect(() => { if (open) setTab(initialTab); }, [open, initialTab]);
  const tabs = [
    { value: 'overview', label: t('engine.tabs.overview') },
    { value: 'models', label: t('engine.tabs.models') },
  ];
  return (
    <Dialog open={open} onClose={onClose} titleId="engine-title" className="dialog--engine" lazy>
      <DialogHeader id="engine-title" icon="cpu" title={t('engine.title')} closeLabel={t('engine.close')} onClose={onClose} />
      <div className="engine-tabs">
        <TabList idPrefix={PREFIX} items={tabs} value={tab} onChange={setTab} label={t('engine.title')} className="segmented" indicatorClassName="segmented-thumb" />
      </div>
      <ScrollArea key={tab} className="dialog-scroll" viewportClassName="dialog-body engine-body" role="tabpanel" id={panelId(PREFIX, tab)} aria-labelledby={tabId(PREFIX, tab)}>
        {tab === 'overview' && <Overview probe={probe} model={model} />}
        {tab === 'models' && <ModelFiles model={model} />}
      </ScrollArea>
      <div className="dialog-footer">
        {FOOTER_NOTES[tab] && <span className="dialog-footer-note"><Icon name={FOOTER_NOTES[tab].icon} /><span><Phrases text={t(FOOTER_NOTES[tab].text)} /></span></span>}
        <button className="button button--secondary" type="button" onClick={onClose}>{t('common.close')}</button>
      </div>
    </Dialog>
  );
}
