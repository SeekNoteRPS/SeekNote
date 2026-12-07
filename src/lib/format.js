import { getLocale, t } from '../i18n/index.js';

export function formatSize(bytes) {
  const [divisor, key] = bytes < 1000 ? [1, 'units.bytes']
    : bytes < 1e6 ? [1000, 'units.kilobytes'] : bytes < 1e9 ? [1e6, 'units.megabytes'] : [1e9, 'units.gigabytes'];
  const number = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: divisor === 1 ? 0 : 1 }).format(bytes / divisor);
  return `${number} ${t(key)}`;
}

export const formatNumber = (value, options) => new Intl.NumberFormat(getLocale(), options).format(value);

export const cx = (...names) => names.filter(Boolean).join(' ');

export const prefersReducedMotion = () => document.documentElement.dataset.motion === 'reduce';

export function scrollIntoViewIfNeeded(element, block = 'start') {
  if (!element) return;
  const { top, bottom } = element.getBoundingClientRect();
  if (top >= 0 && bottom <= window.innerHeight) return;
  element.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block });
}
