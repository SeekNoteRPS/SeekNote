import { useEffect, useLayoutEffect, useRef } from 'react';
import { cx } from '../lib/format.js';
import { Icon } from './Icon.jsx';

// Moves an indicator element under the child marked data-active="true".
// The transition is switched on only after the indicator has been placed once. A control that
// is first laid out later (inside a dialog that opens later, a hidden pane) is placed then,
// without sliding in from the left edge on its own after the dialog has opened.
// The element's own class says whether that happened (not a ref): a ref survives an unmount
// and remount (React StrictMode does this on every mount in development), while the pending
// frame that would have switched the transition on doesn't, and the slide was lost for good.
function useSlidingIndicator(containerRef, activeKey) {
  const indicatorRef = useRef(null);
  const frame = useRef(0);
  useLayoutEffect(() => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!container || !indicator) return undefined;
    const place = () => {
      const active = container.querySelector('[data-active="true"]');
      if (!active?.offsetWidth) return;
      // Only transform is animated (compositor); --s scales a 100px-wide bar to the tab width.
      indicator.style.setProperty('--x', `${active.offsetLeft}px`);
      indicator.style.setProperty('--w', `${active.offsetWidth}px`);
      indicator.style.setProperty('--s', String(active.offsetWidth / 100));
      if (indicator.classList.contains('is-ready') || frame.current) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = requestAnimationFrame(() => { frame.current = 0; indicator.classList.add('is-ready'); });
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, activeKey]);
  useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);
  return indicatorRef;
}

export const tabId = (prefix, value) => `${prefix}-tab-${value}`;
export const panelId = (prefix, value) => `${prefix}-panel-${value}`;

// WAI-ARIA tablist with arrow-key navigation. Panels are rendered by the caller using panelId().
export function TabList({ idPrefix, items, value, onChange, label, className, tabClassName, indicatorClassName }) {
  const listRef = useRef(null);
  const indicatorRef = useSlidingIndicator(listRef, value);

  function onKeyDown(event) {
    const index = items.findIndex((item) => item.value === value);
    const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: items.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = items[(target + items.length) % items.length];
    onChange(next.value, { keyboard: true });
    document.getElementById(tabId(idPrefix, next.value))?.focus();
  }

  return (
    <div ref={listRef} className={className} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            id={tabId(idPrefix, item.value)}
            className={tabClassName}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId(idPrefix, item.value)}
            tabIndex={selected ? 0 : -1}
            data-active={selected}
            onClick={() => { if (!selected) onChange(item.value, { keyboard: false }); }}
          >
            {item.icon && <Icon name={item.icon} />}
            <span>{item.label}</span>
            {item.extra}
          </button>
        );
      })}
      <span ref={indicatorRef} className={indicatorClassName} aria-hidden="true" />
    </div>
  );
}

// Radio group rendered as an Apple-style segmented control.
export function SegmentedRadio({ name, value, options, onChange, className }) {
  const groupRef = useRef(null);
  const thumbRef = useSlidingIndicator(groupRef, value);
  return (
    <div ref={groupRef} className={cx('segmented', className)}>
      {options.map((option) => (
        <label key={option.value} data-active={option.value === value} title={option.title}>
          <input className="sr-only" type="radio" name={name} value={option.value} checked={option.value === value} onChange={(event) => onChange(option.value, event.currentTarget.closest('label'))} />
          <span lang={option.lang}>{option.label}</span>
        </label>
      ))}
      <span ref={thumbRef} className="segmented-thumb" aria-hidden="true" />
    </div>
  );
}
