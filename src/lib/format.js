import { getLocale, t } from '../i18n/index.js';

export function formatSize(bytes) {
  const [divisor, key] = bytes < 1000 ? [1, 'units.bytes']
    : bytes < 1e6 ? [1000, 'units.kilobytes'] : bytes < 1e9 ? [1e6, 'units.megabytes'] : [1e9, 'units.gigabytes'];
  const number = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: divisor === 1 ? 0 : 1 }).format(bytes / divisor);
  return `${number} ${t(key)}`;
}

export const formatNumber = (value, options) => new Intl.NumberFormat(getLocale(), options).format(value);

export const cx = (...names) => names.filter(Boolean).join(' ');
// "Report.final.PDF" → "PDF" (shown as a short format tag)
export const fileExtension = (name) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toUpperCase();
// For the small file badges: up to five letters in full (IPYNB), longer ones cut to four (MARK).
export const badgeExtension = (name) => { const ext = fileExtension(name); return ext.length <= 5 ? ext : ext.slice(0, 4); };
// Locale list: "a、b、c" in Chinese, "a, b, c" in English.
export const formatList = (items) => items.map(String).join(getLocale() === 'en' ? ', ' : '、');

export const prefersReducedMotion = () => document.documentElement.dataset.motion === 'reduce';

export function scrollIntoViewIfNeeded(element, block = 'start') {
  if (!element) return;
  const { top, bottom } = element.getBoundingClientRect();
  if (top >= 0 && bottom <= window.innerHeight) return;
  element.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block });
}
