import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { useToast } from '../../components/Toast.jsx';
import { t } from '../../i18n/index.js';
import { cx, formatNumber, formatSize, prefersReducedMotion, scrollIntoViewIfNeeded } from '../../lib/format.js';
import { modelState } from '../engine/modelState.js';
import './intake.css';

const STAGES = ['read', 'parse', 'model', 'embed', 'write', 'refresh'];
const STEPS = ['add', 'process', 'index'];

function StageHead({ index, step, state, aside }) {
  return (
    <div className="stage-head">
      <span className="stage-num" aria-hidden="true"><span>{index}</span><Icon name="check" /></span>
      <strong>{t(`intake.steps.${step}.title`)}</strong>
      {aside && <span className="stage-aside">{aside}</span>}
      <span className="sr-only">{state === 'done' ? t('intake.stateDone') : state === 'current' ? t('intake.stateCurrent') : ''}</span>
    </div>
  );
}

function QueuedFile({ entry, index, onRemove, job, busy }) {
  const [leaving, setLeaving] = useState(false);
  const { file } = entry;
  const remove = () => (prefersReducedMotion() ? onRemove(entry.key) : setLeaving(true));
  return (
    <li
      className={leaving ? 'queued-file is-leaving' : 'queued-file'}
      style={{ '--i': index }}
      onAnimationEnd={(event) => { if (leaving && event.animationName === 'item-out') onRemove(entry.key); }}
    >
      <span className="queued-file-icon" aria-hidden="true"><Icon name="file" /></span>
      <div className="queued-file-details">
        <strong title={file.name}>{file.name}</strong>
        <span>{t('progress.fileDetails', { size: formatSize(file.size) })}</span>
        {job && <span role={job.state === 'error' ? 'alert' : 'status'} className={job.state === 'error' ? 'file-error' : ''}>{job.state === 'error' ? t(`kb.errors.${job.code}`) + (job.message ? ` (${job.message})` : '') + ' ' + t('kb.retryHint') : job.state === 'done' ? t('kb.done') : t(`progress.stages.${job.stage}`)}</span>}
      </div>
      <button className="icon-button icon-button--sm" type="button" onClick={remove} disabled={busy} aria-label={t('progress.removeFile', { name: file.name })} title={t('common.remove')}><Icon name="x" /></button>
    </li>
  );
}

// The whole add → process → index flow, inline in the page centre. Three stages on one
// surface, connected left to right; the stage headers double as the getting-started guide.
export function IntakePanel({ ref, queue, documentCount, dropZoneRef, overZone, model, knowledge, spaceId }) {
  const notify = useToast();
  const modelStatus = modelState(model, model.precision);
  const processHint = !model.weight ? null
    : modelStatus.state === 'loading' ? t('intake.modelLoading', { percent: modelStatus.percent })
      : modelStatus.state === 'cached' ? null
        : t('intake.modelFirst', { precision: model.weight.precision, size: formatSize(model.weight.bytes) });
  const [mode, setMode] = useState('file');
  const [text, setText] = useState('');
  const noteNumber = useRef(0);
  const sectionRef = useRef(null);
  const fileInputRef = useRef(null);
  const chooseRef = useRef(null);
  const textareaRef = useRef(null);
  const clearRef = useRef(null);
  const flowRef = useRef(null);
  const pagerRef = useRef(null);
  const [visibleStage, setVisibleStage] = useState(0);
  const count = queue.entries.length;
  const status = knowledge.stages[spaceId];
  const stageIndex = STAGES.indexOf(status?.stage);
  const determinate = status?.stage === 'embed' && status?.chunks > 0;
  const percent = status?.stage === 'done' ? 100 : determinate ? Math.round((status.processed ?? 0) / status.chunks * 100) : undefined;
  const previousCount = useRef(count);

  // Carousel mode is purely CSS (container query); the pager is only displayed in that mode.
  const isCarousel = () => Boolean(pagerRef.current?.offsetParent);

  function showStage(index) {
    const stage = flowRef.current?.children[index];
    if (!stage) return;
    const flow = flowRef.current;
    flow.scrollTo({ left: stage.offsetLeft - (flow.clientWidth - stage.offsetWidth) / 2, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  // Track which stage is centred while swiping.
  useEffect(() => {
    const flow = flowRef.current;
    if (!flow) return undefined;
    const observer = new IntersectionObserver((records) => {
      for (const record of records) {
        if (record.isIntersecting) setVisibleStage([...flow.children].indexOf(record.target));
      }
    }, { root: flow, threshold: 0.6 });
    [...flow.children].forEach((stage) => observer.observe(stage));
    return () => observer.disconnect();
  }, []);

  // When the first files arrive, bring the queue stage into view on phones.
  useEffect(() => {
    if (count > previousCount.current && isCarousel()) showStage(1);
    previousCount.current = count;
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  const added = count > 0 || documentCount > 0;
  const state = {
    add: added ? 'done' : 'current',
    process: count > 0 ? 'current' : undefined,
    index: documentCount > 0 ? 'done' : undefined,
  };

  useImperativeHandle(ref, () => ({
    reveal() { scrollIntoViewIfNeeded(sectionRef.current, 'center'); },
    focus() {
      setMode('file');
      scrollIntoViewIfNeeded(sectionRef.current, 'center');
      requestAnimationFrame(() => chooseRef.current?.focus({ preventScroll: true }));
    },
  }), []);

  function addFiles(files) {
    const { skipped } = queue.add(files);
    if (skipped) notify(t('import.unsupported', { count: skipped }));
  }

  function openPaste() {
    setMode('paste');
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function closePaste() {
    setMode('file');
    requestAnimationFrame(() => chooseRef.current?.focus());
  }

  function queuePaste() {
    if (!text.trim()) {
      textareaRef.current?.focus();
      notify(t('import.pasteEmpty'));
      return;
    }
    noteNumber.current += 1;
    addFiles([new File([text], t('import.pasteFilename', { number: noteNumber.current }), { type: 'text/plain' })]);
    setText('');
    closePaste();
  }

  function removeOne(key) {
    queue.remove(key);
    requestAnimationFrame(() => (count > 1 ? clearRef.current : chooseRef.current)?.focus());
  }

  return (
    <section ref={sectionRef} className="intake reveal" style={{ '--i': 1 }} aria-labelledby="intake-title">
      <header className="intake-head">
        <h2 id="intake-title">{t('intake.title')}</h2>
        <span className="intake-privacy"><Icon name="lock" /><span>{t('import.privacy')}</span></span>
      </header>

      <div className="intake-notices">
        <span>{t('kb.memoryNote')}</span>
        {knowledge.loading && <span role="status">{t('import.formatsLoading')}</span>}
        {knowledge.failures.map((failure) => (
          <span className="intake-notice-error" role="alert" key={failure.id}>
            {failure.id === 'manifest' ? t('kb.extensionManifestError') : t('kb.extensionError', { name: failure.id })}
          </span>
        ))}
      </div>
      {/* Phones: the stages become a swipe carousel; this pager shows and jumps between them. */}
      <div ref={pagerRef} className="intake-pager" role="group" aria-label={t('intake.pagerLabel')}>
        {STEPS.map((step, index) => (
          <button
            key={step}
            type="button"
            aria-current={visibleStage === index ? 'step' : undefined}
            className={cx('intake-pager-step', visibleStage === index && 'is-visible', `is-${[state.add, state.process, state.index][index] ?? 'idle'}`)}
            onClick={() => showStage(index)}
          >
            <span className="intake-pager-num" aria-hidden="true">{index + 1}</span>
            <span>{t(`intake.steps.${step}.short`)}</span>
            {step === 'process' && count > 0 && <span className="intake-pager-count">{count}</span>}
          </button>
        ))}
      </div>

      <ol ref={flowRef} className="intake-flow">
        {/* 1 · Add */}
        <li className={cx('intake-stage', `is-${state.add}`)} aria-current={state.add === 'current' ? 'step' : undefined}>
          <StageHead index={1} step="add" state={state.add} />
          <input ref={fileInputRef} type="file" disabled={knowledge.loading} accept={knowledge.registry.extensions().join(',')} multiple hidden onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
          {mode === 'file' ? (
            <div ref={dropZoneRef} className={cx('intake-drop', overZone && 'is-dragover')} onClick={(event) => { if (!event.target.closest('button')) fileInputRef.current?.click(); }}>
              <span className="intake-drop-icon" aria-hidden="true"><Icon name="upload" /></span>
              <div>
                <h3>{t('import.dropTitle')}</h3>
                <p>{t('import.dropHint')}</p>
              </div>
              <div className="intake-drop-actions">
                <button ref={chooseRef} className="button button--secondary" type="button" disabled={knowledge.loading} onClick={() => fileInputRef.current?.click()} aria-label={t('import.chooseLabel')}><Icon name="plus" /><span>{t('import.choose')}</span></button>
                <button className="text-button" type="button" onClick={openPaste}><Icon name="paste" /><span>{t('import.paste')}</span></button>
              </div>
              <span className="format-tags" aria-label={t('import.formatsLabel')}>{knowledge.registry.extensions().map((ext) => <span key={ext}>{ext}</span>)}</span>
            </div>
          ) : (
            <div className="intake-paste">
              <label className="sr-only" htmlFor="paste-input">{t('import.pasteLabel')}</label>
              <ScrollArea as="textarea" className="paste-scroll" viewportRef={textareaRef} id="paste-input" value={text} onChange={(event) => setText(event.target.value)} placeholder={t('import.pastePlaceholder')} onKeyDown={(event) => { if (event.key === 'Escape') closePaste(); }} />
              <div className="intake-paste-footer">
                <span>{t('import.charCount', { count: formatNumber(text.length) })}</span>
                <button className="text-button" type="button" onClick={closePaste}>{t('common.cancel')}</button>
                <button className="button button--tonal" type="button" onClick={queuePaste}><Icon name="plus" /><span>{t('import.addToQueue')}</span></button>
              </div>
            </div>
          )}
        </li>

        {/* 2 · Process locally (queue) */}
        <li className={cx('intake-stage', state.process && `is-${state.process}`)} aria-current={state.process === 'current' ? 'step' : undefined}>
          <span className={cx('flow-arrow', added && 'is-active')} aria-hidden="true"><Icon name="chevron-right" /></span>
          <StageHead
            index={2}
            step="process"
            state={state.process}
            aside={count > 0 && <button ref={clearRef} className="text-button" type="button" disabled={knowledge.busy} onClick={() => { queue.clear(); requestAnimationFrame(() => chooseRef.current?.focus()); }}>{t('progress.clear')}</button>}
          />
          <p className="sr-only" role="status" aria-live="polite">{count ? t('progress.description', { count }) : ''}</p>
          {count > 0 ? (
            <ScrollArea as="ul" className="queue-scroll" viewportClassName="queue-list" aria-label={t('progress.filesLabel')}>
              {queue.entries.map((entry, index) => <QueuedFile key={entry.key} entry={entry} index={index} onRemove={removeOne} job={knowledge.jobs[spaceId + ':' + entry.key]} busy={knowledge.busy} />)}
            </ScrollArea>
          ) : (
            <div className="queue-empty">
              <span className="queue-ghost" aria-hidden="true"><i /><i /><i /></span>
              <span>{t('intake.queueEmpty')}</span>
            </div>
          )}
          <div className="queue-footer">
            {/* One button. If the selected weights aren't local yet, processing downloads them
                first; the button says so in its second line and fills while they download. */}
            <button className={cx('button button--primary button--block process-button', modelStatus.state === 'loading' && 'is-loading')} style={{ '--p': modelStatus.fraction }} type="button" disabled={!count || knowledge.busy || knowledge.loading || Boolean(model.job)} onClick={() => knowledge.process(spaceId, [...queue.entries], queue.remove).finally(() => model.refresh().catch(() => {}))}>
              <span className="process-fill" aria-hidden="true" />
              <span className="process-main"><Icon name="zap" /><span>{knowledge.busy ? t('kb.processing') : count ? t('intake.startCount', { count }) : t('progress.start')}</span></span>
              {processHint && <span className="process-hint">{processHint}</span>}
            </button>
          </div>
        </li>

        {/* 3 · Index → searchable */}
        <li className={cx('intake-stage', state.index && `is-${state.index}`)}>
          <span className={cx('flow-arrow', count > 0 && 'is-active')} aria-hidden="true"><Icon name="chevron-right" /></span>
          <StageHead index={3} step="index" state={state.index} />
          <ol className="pipeline" aria-label={t('progress.stagesLabel')}>
            {STAGES.map((stage) => (
              <li key={stage}><span className="pipeline-dot" aria-hidden="true" /><span>{t(`progress.stages.${stage}`)}</span><span className="pipeline-state">{status?.stage === 'done' || STAGES.indexOf(stage) < stageIndex ? t('kb.done') : STAGES.indexOf(stage) === stageIndex ? t('kb.processing') : t('progress.notStarted')}</span></li>
            ))}
          </ol>
          <div className="pipeline-progress">
            <div className="pipeline-label"><span>{status?.fileName ?? t('progress.overall')}</span><span>{percent !== undefined ? `${percent}%` : status?.stage === 'error' ? t('kb.retryHint') : t(`progress.stages.${status?.stage ?? 'read'}`)}</span></div>
            <progress className="progress-bar" value={percent} max={100} aria-label={t('progress.barLabel')} aria-valuetext={percent !== undefined ? `${percent}%` : t('kb.processing')} />
          </div>
          <p role="status">{status?.batchTotal ? t('kb.batch', { current: status.batchIndex, total: status.batchTotal }) : ''} {status?.chunks ? t('kb.encoded', { current: status.processed ?? 0, total: status.chunks }) : ''}</p>
          <dl className="pipeline-stats">
            <div><dt>{t('progress.identified')}</dt><dd className="stat-pending">{status?.chunks ?? t('progress.unidentified')}</dd></div>
            <div><dt>{t('progress.processed')}</dt><dd>{t('progress.entryCount', { count: status?.processed ?? 0 })}</dd></div>
            <div><dt>{t('progress.saved')}</dt><dd>{t('progress.entryCount', { count: status?.saved ?? 0 })}</dd></div>
          </dl>
        </li>
      </ol>
    </section>
  );
}
