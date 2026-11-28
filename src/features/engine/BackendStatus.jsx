import { t } from '../../i18n/index.js';
import { cx } from '../../lib/format.js';

export const backendDotClass = (backend) => ({ checking: 'status-dot--busy', webgpu: 'status-dot--accent', wasm: 'status-dot--accent' })[backend];

// Shows which inference backend this device will use (WebGPU preferred, WASM fallback).
export function BackendStatus({ probe, short = false, className }) {
  return (
    <span className={cx('backend-status', className)}>
      <span className={cx('status-dot', backendDotClass(probe.backend))} />
      <span>{t(`backend.${probe.backend}${short ? 'Short' : ''}`)}</span>
    </span>
  );
}
