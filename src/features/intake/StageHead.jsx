import { memo } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { useLocale } from '../../hooks/useLocale.js';
import { t } from '../../i18n/index.js';

// Numbered step header. state: 'current' | 'done' | undefined (not reached yet).
export const StageHead = memo(function StageHead({ index, step, state, aside }) {
  useLocale(); // memoized: re-render on a language switch
  return (
    <div className="stage-head">
      <span className="stage-num" aria-hidden="true"><span>{index}</span><Icon name="check" /></span>
      <strong>{t(`intake.steps.${step}.title`)}</strong>
      {aside && <span className="stage-aside">{aside}</span>}
      <span className="sr-only">{state === 'done' ? t('intake.stateDone') : state === 'current' ? t('intake.stateCurrent') : ''}</span>
    </div>
  );
});
