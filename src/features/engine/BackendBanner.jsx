import { useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';

// Explicit notice when WebGPU is unavailable and the app falls back to WASM.
export function BackendBanner({ probe }) {
  const [dismissed, setDismissed] = useState(false);
  if (probe.backend !== 'wasm' || dismissed) return null;
  return (
    <div className="backend-banner" role="status">
      <span className="backend-banner-icon" aria-hidden="true"><Icon name="zap" /></span>
      <p><strong>{t('backend.bannerTitle')}</strong><span>{t(`backend.reasons.${probe.reason}`)}</span></p>
      <button className="icon-button icon-button--sm" type="button" onClick={() => setDismissed(true)} aria-label={t('backend.dismiss')}><Icon name="x" /></button>
    </div>
  );
}
