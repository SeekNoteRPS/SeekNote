import { useId } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { modelConfig } from '../../config/model.js';
import { moveFocus, useAnchoredPopover } from '../../hooks/useAnchoredPopover.js';
import { t } from '../../i18n/index.js';
import { cx, formatSize } from '../../lib/format.js';
import './model.css';

// Choices shared by the sidebar selector and the engine dialog: "auto" follows the backend's
// recommendation, the rest pin one precision.
export function modelOptions(model) {
  return [
    { value: 'auto', title: t('model.auto'), target: model.recommended },
    ...modelConfig.weights.map((weight) => ({
      value: weight.precision,
      title: weight.precision,
      weight,
      size: formatSize(weight.bytes),
      baseline: Boolean(weight.baseline),
      recommended: weight.precision === model.recommended,
      cached: Boolean(model.cached[weight.precision]),
    })),
  ];
}

// Select trigger + listbox (top-layer popover). The trigger shows the precision that will
// load ("INT8 自动" while on auto); its files and their size sit on the line below
// (ModelProgress).
export function ModelSelect({ model, labelledBy, boxRef }) {
  const listId = useId();
  const popover = useAnchoredPopover({ align: 'stretch', boxRef, onOpen: (node) => (node.querySelector('[aria-selected="true"]') ?? node.querySelector('button'))?.focus() });

  return (
    <>
      <button
        ref={popover.anchorRef}
        className="model-select"
        type="button"
        popoverTarget={listId}
        aria-haspopup="listbox"
        aria-expanded={popover.open}
        aria-labelledby={`${labelledBy} ${listId}-value`}
        disabled={!model.weight || model.selectionLocked}
      >
        <span id={`${listId}-value`}>
          <strong>{model.precision ?? t('common.emptyValue')}</strong>
          {model.choice === 'auto' && <span className="model-select-size">{t('model.autoTag')}</span>}
        </span>
        <Icon name="chevron" />
      </button>
      <div ref={popover.popoverRef} id={listId} className="popover-menu model-options" popover="auto" role="listbox" aria-labelledby={labelledBy} onKeyDown={(event) => moveFocus(event, '[role="option"]')}>
        {modelOptions(model).map((option) => {
          const selected = option.value === model.choice;
          return (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={model.selectionLocked}
              className={cx('model-option', selected && 'is-selected')}
              onClick={() => { model.setChoice(option.value); popover.close(); popover.anchorRef.current?.focus(); }}
            >
              <span className="model-option-check" aria-hidden="true"><Icon name="check" /></span>
              <span className="model-option-title">
                {option.title}
                {option.target && <span className="model-option-target">{option.target}</span>}
                {option.recommended && <span className="badge badge--accent">{t('model.recommended')}</span>}
              </span>
              <span className="model-option-meta">
                {option.size}
                {option.cached && <Icon name="check" />}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}
