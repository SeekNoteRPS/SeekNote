import { useId } from 'react';
import { moveFocus, useAnchoredPopover } from '../hooks/useAnchoredPopover.js';
import { cx } from '../lib/format.js';
import { Icon } from './Icon.jsx';

// Compact dropdown in the app's own style (instead of the browser's native <select> list):
// a quiet trigger with the current choice, a popover listbox with a check on the selected one.
// Keyboard: arrows move between options, Enter / click picks, Escape closes.
//   options = [{ value, label }]
export function Select({ value, options, onChange, label, className }) {
  const listId = useId();
  const popover = useAnchoredPopover({ align: 'end', onOpen: (node) => (node.querySelector('[aria-selected="true"]') ?? node.querySelector('button'))?.focus() });
  const current = options.find((option) => option.value === value) ?? options[0];
  return (
    <>
      <button ref={popover.anchorRef} className={cx('select-trigger', className)} type="button" popoverTarget={listId} aria-haspopup="listbox" aria-expanded={popover.open} aria-label={`${label}: ${current?.label ?? ''}`}>
        <span>{current?.label}</span>
        <Icon name="chevron" className={cx(popover.open && 'is-flipped')} />
      </button>
      <div ref={popover.popoverRef} id={listId} className="popover-menu select-options" popover="auto" role="listbox" aria-label={label} onKeyDown={(event) => moveFocus(event, '[role="option"]')}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="option"
            aria-selected={option.value === value}
            className={cx(option.value === value && 'is-selected')}
            onClick={() => { onChange(option.value); popover.close(); popover.anchorRef.current?.focus(); }}
          >
            <span className="select-check" aria-hidden="true"><Icon name="check" /></span>
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    </>
  );
}
