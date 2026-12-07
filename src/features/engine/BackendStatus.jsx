import { t } from '../../i18n/index.js';
import { cx } from '../../lib/format.js';

// backend: 'checking' (no session yet) · 'loading' (initializing) · 'wasm' (session ready) · 'error'
export const backendDotClass = (backend) => ({ loading: 'status-dot--busy', wasm: 'status-dot--accent', error: 'status-dot--warn' })[backend];

// Inference backend state of the local engine.
export function BackendStatus({ probe, short = false, className }) {
  return (
    <span className={cx('backend-status', className)}>
      <span className={cx('status-dot', backendDotClass(probe.backend))} />
      <span>{t(`backend.${probe.backend}${short ? 'Short' : ''}`)}</span>
    </span>
  );
}
