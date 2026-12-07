import { cx } from '../lib/format.js';
import './progress.css';

// Slim progress track. `value` is a 0–1 fraction when the total is known; null means the work
// has no measurable total yet (reading, parsing, initializing) and the track shows a moving
// segment instead of a fake percentage.
export function ProgressBar({ value, label, valueText, tone, className }) {
  const known = typeof value === 'number' && Number.isFinite(value);
  return (
    <div
      className={cx('progress-track', !known && 'is-indeterminate', tone && `is-${tone}`, className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round(value * 100) : undefined}
      aria-valuetext={valueText}
      style={{ '--p': known ? Math.max(0, Math.min(1, value)) : 0 }}
    >
      <span className="progress-fill" />
    </div>
  );
}
