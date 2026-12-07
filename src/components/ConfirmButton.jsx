import { useArmed } from '../hooks/useArmed.js';
import { cx } from '../lib/format.js';
import { Icon } from './Icon.jsx';
import './confirm-button.css';

// Two presses for destructive actions (delete a document, remove model files, clear a log).
// The first press arms the button: it turns red, says what a second press does, and a bar along
// its bottom runs out over `ms`. Pressing again within that time confirms; waiting, or leaving
// the button, disarms it. Both labels share one grid cell, so the button keeps the width of the
// longer one and nothing next to it moves. Without `label` it is an icon button.
//   <ConfirmButton className="text-button" icon="trash" label="删除" confirmLabel="确认删除"
//     ariaLabel="删除 a.pdf" confirmAriaLabel="再点一次删除 a.pdf" onConfirm={…} />
export function ConfirmButton({ className, icon, label, confirmLabel, confirmIcon = 'check', ariaLabel, confirmAriaLabel, title, onConfirm, disabled = false, ms = 3000 }) {
  const confirm = useArmed(onConfirm, ms);
  const armed = confirm.armed && !disabled;
  const spoken = armed ? confirmAriaLabel ?? confirmLabel : ariaLabel ?? label;
  return (
    <button
      className={cx(className, 'confirm-button', armed && 'is-armed', !label && 'is-icon')}
      type="button"
      style={{ '--confirm-ms': `${ms}ms` }}
      onClick={confirm.press}
      onBlur={confirm.disarm}
      disabled={disabled}
      aria-label={spoken}
      title={title ?? (label ? undefined : spoken)}
    >
      <span className="confirm-faces" aria-hidden="true">
        <span className="confirm-face">{icon && <Icon name={icon} />}{label && <span>{label}</span>}</span>
        <span className="confirm-face is-confirm"><Icon name={confirmIcon} />{confirmLabel && label && <span>{confirmLabel}</span>}</span>
      </span>
      {armed && <span className="confirm-timer" aria-hidden="true" />}
      {armed && <span className="sr-only" role="status">{confirmAriaLabel ?? confirmLabel}</span>}
    </button>
  );
}
