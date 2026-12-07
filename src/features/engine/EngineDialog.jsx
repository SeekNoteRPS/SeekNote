import { useEffect, useId, useState } from 'react';
import { Dialog, DialogHeader } from '../../components/Dialog.jsx';
import { Icon } from '../../components/Icon.jsx';
import { Phrases } from '../../components/Phrases.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { Swap } from '../../components/Swap.jsx';
import { TabList, panelId, tabId } from '../../components/Tabs.jsx';
import { modelConfig } from '../../config/model.js';
import { useAnchoredPopover } from '../../hooks/useAnchoredPopover.js';
import { usePerfLog } from '../../hooks/usePerfLog.js';
import { getLocale, t } from '../../i18n/index.js';
import { cx, formatNumber, formatSize } from '../../lib/format.js';
import { STAGES, clear as clearLog, toCsv } from '../../lib/perfLog.js';
import { ConfirmButton } from '../../components/ConfirmButton.jsx';
import { ModelAction } from './ModelProgress.jsx';
import { modelOptions } from './ModelSelect.jsx';
import { modelState } from './modelState.js';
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
        <ConfirmButton className="icon-button icon-button--sm" icon="trash" ariaLabel={t('perf.clear')} confirmAriaLabel={t('perf.clearConfirm')} onConfirm={clearLog} disabled={!entries.length} />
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

// One grouped list of short label → value rows (overview, storage); `hint` is a quieter line
// under the label that says what the row means.
function Facts({ rows }) {
  return (
    <dl className="engine-status">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.icon && <Icon name={row.icon} />}<span>{row.label}{row.hint && <small>{row.hint}</small>}</span></dt>
          <dd className={cx(row.warn && 'is-warn')}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------- Overview ----------
// A few plain facts for everyday use, for people who don't think in models and backends: how
// much is in the knowledge base, whether it is kept, how quick a search is, and one tip.
// The technical state (backend, where it runs, vector size) is on the sidebar card.
function searchSeconds(entries) {
  const times = entries.filter((entry) => entry.stage === 'query.total').slice(0, RECENT).map((entry) => entry.ms).sort((a, b) => a - b);
  if (!times.length) return null;
  const mid = times.length >> 1;
  const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  return Math.max(0.1, median / 1000);
}

function Overview({ probe, knowledge }) {
  const seconds = searchSeconds(usePerfLog());
  const kept = probe.persistent;
  const rows = [
    { icon: 'database', label: t('engine.knowledge'), hint: t('engine.knowledgeHint'), value: t('engine.knowledgeValue', { count: formatNumber(knowledge.documents) }) },
    { icon: 'shield', label: t('engine.indexKept'), hint: kept == null ? undefined : t(kept ? 'engine.keptHint' : 'engine.memoryHint'), value: kept == null ? t('common.emptyValue') : t(kept ? 'engine.persistent' : 'engine.memoryOnly'), warn: kept === false },
    { icon: 'search', label: t('engine.searchSpeed'), hint: t('engine.searchSpeedHint'), value: seconds ? t('engine.searchSpeedValue', { seconds: formatNumber(seconds, { maximumFractionDigits: 1 }) }) : t('engine.noSearches') },
  ];
  return (
    <div className="engine-overview">
      <section className="overview-status" aria-labelledby="overview-status-title" aria-describedby="overview-status-intro">
        <h3 className="engine-heading" id="overview-status-title">{t('engine.statusTitle')}</h3>
        <p className="engine-intro" id="overview-status-intro">{t('engine.overviewIntro')}</p>
        <Facts rows={rows} />
        <p className="engine-tip"><Icon name="sparkle" /><span>{t('engine.tip')}</span></p>
      </section>
      <PerfLog />
    </div>
  );
}

// ---------- Models ----------
// The list picks which model the right side shows; the right side explains it in plain words,
// says where it stands, and holds its buttons (use it, download, remove). Using a model is its
// own press, because that gets it ready at once; looking at another one doesn't.

// Where a precision stands: downloading, missing, on this computer, and for the one in use,
// getting ready / ready. `short` for the list, `sentence` for the details.
const STATE_ICONS = { ready: 'check', loading: 'clock', here: 'check', missing: 'download', downloading: 'download', failed: 'alert', initFailed: 'alert' };
function runState(model, probe, precision) {
  const status = modelState(model, precision);
  let key = { loading: 'downloading', error: 'failed', idle: 'missing' }[status.state];
  if (!key) key = precision !== model.precision ? 'here' : ({ loading: 'loading', wasm: 'ready', webgpu: 'ready', error: 'initFailed' }[probe.backend] ?? 'here');
  const values = { percent: status.percent, size: formatSize(modelConfig.weights.find((weight) => weight.precision === precision).bytes) };
  return { key, short: t(`model.state.${key}`, values), sentence: t(`model.status.${key}`, values) };
}

function ModelItem({ option, model, probe, viewed, onView }) {
  const inUse = option.value === model.choice;
  const state = inUse ? { key: 'in-use', short: t('model.inUse') } : option.weight ? runState(model, probe, option.value) : null;
  return (
    <button
      id={`model-item-${option.value}`}
      className={cx('model-item', viewed && 'is-viewed')}
      type="button"
      role="tab"
      aria-selected={viewed}
      aria-controls="model-detail"
      tabIndex={viewed ? 0 : -1}
      onClick={() => onView(option.value)}
    >
      <span className="model-item-text">
        <span className="model-item-title"><strong>{option.title}</strong>{option.recommended && <span className="badge badge--accent">{t('model.recommended')}</span>}</span>
        <span className="model-item-meta">{t(`model.plain.${option.weight ? option.value : 'auto'}`)}</span>
      </span>
      {state && <span className={cx('model-state', `is-${state.key}`)}>{state.key === 'in-use' && <Icon name="check" />}{state.short}</span>}
    </button>
  );
}

// Details: what it is (a sentence), where it stands (a sentence), a short plain list (size,
// what it runs on, which computers it suits; for "auto", what this computer can do and what
// it picked), then the buttons. The one in use says so instead of offering a dead button.
function ModelDetail({ option, model, probe, onView }) {
  const weight = option.weight;
  const inUse = option.value === model.choice;
  const locked = model.selectionLocked;
  const state = weight ? runState(model, probe, weight.precision) : null;
  const failed = weight && model.error?.precision === weight.precision;
  const note = locked ? 'model.lockedNote' : inUse ? null : 'model.switchNote';
  const rows = weight ? [
    { label: t('model.facts.size'), value: formatSize(model.sizes?.[weight.precision] || weight.bytes) },
    { label: t('model.facts.runsOn'), value: t(`model.runsOn.${weight.device}`) },
    { label: t('model.facts.bestFor'), value: t(`model.bestFor.${weight.precision}`) },
  ] : [
    { label: t('model.facts.thisComputer'), value: t(`model.device.${model.device.backend}`) },
    {
      label: t('model.facts.now'),
      value: option.target
        ? <button className="text-button tone-accent is-forward" type="button" onClick={() => onView(option.target)} aria-label={t('model.viewTarget', { precision: option.target })}>{option.target}<Icon name="chevron-right" /></button>
        : t('model.autoPending'),
    },
  ];
  return (
    <section className="model-detail" aria-labelledby={`model-detail-title-${option.value}`}>
      <div className="model-detail-head">
        <h3 id={`model-detail-title-${option.value}`}>{option.title}</h3>
        {option.recommended && <span className="badge badge--accent">{t('model.recommended')}</span>}
      </div>
      <p className="model-detail-about">{t(`model.about.${weight ? weight.precision : 'auto'}`)}</p>
      {state && <p className={cx('model-detail-status', `is-${state.key}`)}><Icon name={STATE_ICONS[state.key]} /><span>{state.sentence}</span></p>}
      <Facts rows={rows} />
      <div className="model-detail-actions">
        {inUse
          ? <span className="model-in-use"><Icon name="check" /><span>{t('model.inUse')}</span></span>
          : <button className="button button--primary" type="button" disabled={locked} onClick={() => model.setChoice(option.value)}>{t(weight ? 'model.useThis' : 'model.useAuto')}</button>}
        {weight && <ModelAction model={model} weight={weight} locked={locked} />}
      </div>
      {note && <p className="engine-note">{t(note)}</p>}
      {failed && <p className="engine-error" role="alert">{t(model.error.action === 'remove' ? 'model.removeFailed' : 'model.errorDetail', { precision: model.error.precision, message: model.error.message })}</p>}
    </section>
  );
}

function Storage({ model }) {
  const { usage, persisted, canPersist } = model.storage;
  const [checking, setChecking] = useState(false);
  const modelBytes = modelConfig.weights
    .filter((weight) => model.cached[weight.precision])
    .reduce((sum, weight) => sum + (model.sizes?.[weight.precision] || weight.bytes), 0);
  async function recheck() {
    setChecking(true);
    try { await model.refresh(); } catch { /* the rows keep the last known state */ } finally { setChecking(false); }
  }
  const rows = [
    { label: t('model.modelFiles'), value: modelBytes ? formatSize(modelBytes) : t('common.emptyValue') },
    { label: t('model.browserStorage'), value: formatSize(usage) },
    {
      label: t('model.storagePin'),
      value: persisted ? <span className="is-ok">{t('model.pinned')}</span>
        : canPersist ? <button className="text-button tone-accent" type="button" onClick={model.persist}>{t('model.persist')}</button>
          : t('model.notPinned'),
    },
  ];
  return (
    <section className="storage-panel" aria-labelledby="storage-title">
      <div className="storage-head">
        <h3 className="engine-heading" id="storage-title">{t('model.storageTitle')}</h3>
        <button className="text-button storage-recheck" type="button" onClick={recheck} disabled={checking} aria-busy={checking} title={model.managed && model.folder ? t('model.recheckFolderHint', { folder: model.folder }) : t('model.recheckHint')}>
          <Icon name="retry" className={cx(checking && 'is-spinning')} /><span>{t('model.recheck')}</span>
        </button>
      </div>
      <Facts rows={rows} />
    </section>
  );
}

function ModelFiles({ model, probe }) {
  const options = modelOptions(model);
  // Starts on the model in use; each opening of the tab starts there again.
  const [viewed, setViewed] = useState(model.choice);
  const option = options.find((item) => item.value === viewed) ?? options[0];
  function onKeyDown(event) {
    const index = options.indexOf(option);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: options.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = options[(next + options.length) % options.length].value;
    setViewed(target);
    document.getElementById(`model-item-${target}`)?.focus();
  }
  return (
    <div className="engine-models">
      <div className="model-master">
        <section className="model-list" aria-labelledby="model-list-title" aria-describedby="model-list-intro">
          <h3 className="engine-heading" id="model-list-title">{t('model.chooseTitle')}</h3>
          <p className="engine-intro" id="model-list-intro">{t('model.listIntro')}</p>
          <div className="model-items" role="tablist" aria-orientation="vertical" aria-labelledby="model-list-title" onKeyDown={onKeyDown}>
            {options.map((item) => <ModelItem key={item.value} option={item} model={model} probe={probe} viewed={item.value === option.value} onView={setViewed} />)}
          </div>
        </section>
        <Storage model={model} />
        <p className="engine-note phone-note"><Phrases text={t('engine.sizeNote')} /></p>
      </div>
      {/* The details follow the list: a model further down comes in from below. */}
      <Swap className="model-detail-swap" current={option.value} index={options.indexOf(option)} axis="y" id="model-detail" role="tabpanel" aria-labelledby={`model-item-${option.value}`}>
        <ModelDetail option={option} model={model} probe={probe} onView={setViewed} />
      </Swap>
    </div>
  );
}

export function EngineDialog({ open, initialTab = 'overview', onClose, probe, model, knowledge }) {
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
      {/* The two tabs take turns in one place and slide (Swap), in tab order. */}
      <Swap className="dialog-scroll" current={tab} index={tabs.findIndex((item) => item.value === tab)}>
        <ScrollArea className="dialog-scroll" viewportClassName="dialog-body engine-body" role="tabpanel" id={panelId(PREFIX, tab)} aria-labelledby={tabId(PREFIX, tab)}>
          {tab === 'overview' ? <Overview probe={probe} knowledge={knowledge} /> : <ModelFiles model={model} probe={probe} />}
        </ScrollArea>
      </Swap>
      <div className="dialog-footer">
        {FOOTER_NOTES[tab] && <span className="dialog-footer-note"><Icon name={FOOTER_NOTES[tab].icon} /><span><Phrases text={t(FOOTER_NOTES[tab].text)} /></span></span>}
        <button className="button button--secondary" type="button" onClick={onClose}>{t('common.close')}</button>
      </div>
    </Dialog>
  );
}
