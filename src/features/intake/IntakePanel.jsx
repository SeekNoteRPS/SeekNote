import { useEffect, useImperativeHandle, useRef } from 'react';
import { useToast } from '../../components/Toast.jsx';
import { getLocale, t } from '../../i18n/index.js';
import { formatList, scrollIntoViewIfNeeded } from '../../lib/format.js';
import { startableCount } from '../../services/ingestion.js';
import { AddStage } from './AddStage.jsx';
import { HowItWorks } from './HowItWorks.jsx';
import { ProgressStage } from './ProgressStage.jsx';
import { QueueStage } from './QueueStage.jsx';
import './intake.css';

// Add → process → index for the active space, on one surface. The panel only arranges the
// three steps; file state, progress and batches come from services/ingestion.js.
export function IntakePanel({ ref, items, summary, focus, busyElsewhere, connectors, model, documentCount, download, actions, dropZoneRef, overZone }) {
  const notify = useToast();
  const sectionRef = useRef(null);
  const addRef = useRef(null);

  useImperativeHandle(ref, () => ({
    reveal() { scrollIntoViewIfNeeded(sectionRef.current, 'center'); },
    focus() {
      scrollIntoViewIfNeeded(sectionRef.current, 'center');
      addRef.current?.focusChoose();
    },
  }), []);

  function addFiles(files) {
    const { skipped, existing } = actions.add(files);
    if (skipped) notify(t('import.unsupported', { count: skipped }), { tone: 'warning' });
    else if (existing) notify(t('import.alreadyQueued', { count: existing }));
  }

  // Format problems are page notices (one toast each, kept until fixed), not lines in the panel.
  // Raised again in the new language after a switch (the switch withdraws what was showing).
  const locale = getLocale();
  const failureKey = connectors.failures.map((failure) => failure.id).join('|');
  useEffect(() => {
    for (const failure of connectors.failures) {
      notify(failure.id === 'manifest' ? t('kb.extensionManifestError') : t('kb.extensionError', { name: failure.id }), { tone: 'warning', key: `extension:${failure.id}`, sticky: true });
    }
  }, [failureKey, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  const unavailableKey = connectors.unavailable.join('|');
  useEffect(() => {
    if (unavailableKey) notify(t('import.serviceUnavailable', { formats: formatList(connectors.unavailable) }), { tone: 'warning', key: 'service', sticky: true });
    else notify.dismiss('service');
  }, [unavailableKey, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  const startable = startableCount(items);
  const steps = {
    add: items.length > 0 || documentCount > 0 ? 'done' : 'current',
    process: startable > 0 || summary?.active ? 'current' : undefined,
    index: summary?.active ? 'current' : (summary ? summary.done > 0 : documentCount > 0) ? 'done' : undefined,
  };

  return (
    <section ref={sectionRef} className="intake reveal" style={{ '--i': 2 }} aria-labelledby="intake-title">
      <header className="intake-head">
        <h2 id="intake-title">{t('intake.title')}</h2>
        <HowItWorks precision={model.precision} />
      </header>
      <ol className="intake-flow">
        <AddStage ref={addRef} state={steps.add} connectors={connectors} dropZoneRef={dropZoneRef} overZone={overZone} onAddFiles={addFiles} />
        <QueueStage
          state={steps.process}
          items={items}
          summary={summary}
          busyElsewhere={busyElsewhere}
          model={model}
          connectorsLoading={connectors.loading}
          download={download}
          onStart={actions.start}
          onRetry={actions.retry}
          onRemove={actions.remove}
          onClear={actions.clear}
          onCancel={actions.cancel}
        />
        <ProgressStage state={steps.index} summary={summary} focus={focus} download={download} />
      </ol>
    </section>
  );
}