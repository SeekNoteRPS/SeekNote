import { memo, useId } from 'react';
import { useLocale } from '../../hooks/useLocale.js';
import { Icon } from '../../components/Icon.jsx';
import { useAnchoredPopover } from '../../hooks/useAnchoredPopover.js';
import { t } from '../../i18n/index.js';
import { modelConfig } from '../../config/model.js';

const STEPS = ['extract', 'chunk', 'embed', 'search'];

// What "processing" means, on demand: the four steps from file to searchable vectors and the
// two rules users trip over (precisions don't share an index; the index lives in memory).
export const HowItWorks = memo(function HowItWorks({ precision }) {
  useLocale(); // memoized: re-render on a language switch
  const id = useId();
  const popover = useAnchoredPopover({ align: 'start' });
  return (
    <>
      <button ref={popover.anchorRef} className="text-button how-trigger" type="button" popoverTarget={id} aria-expanded={popover.open}>
        <Icon name="help" /><span>{t('guide.trigger')}</span>
      </button>
      <div ref={popover.popoverRef} id={id} className="popover-menu how-it-works" popover="auto" role="dialog" aria-labelledby={`${id}-title`}>
        <h3 id={`${id}-title`}>{t('guide.title')}</h3>
        <ol>
          {STEPS.map((step, index) => (
            <li key={step}>
              <span className="how-num" aria-hidden="true">{index + 1}</span>
              <span><strong>{t(`guide.steps.${step}.title`)}</strong><span>{t(`guide.steps.${step}.text`, { dimensions: modelConfig.dimensions })}</span></span>
            </li>
          ))}
        </ol>
        <p className="how-note"><Icon name="layers" /><span>{t('guide.precisionNote', { precision: precision ?? '—' })}</span></p>
        <p className="how-note"><Icon name="info" /><span>{t('guide.memoryNote')}</span></p>
      </div>
    </>
  );
});
