import en from './en.json' with { type: 'json' };
import zh from './zh-CN.json' with { type: 'json' };

const CATALOGS = { 'zh-CN': zh, en };
export const LOCALES = ['zh-CN', 'en'];
const STORAGE_KEY = 'seeknote:locale';
const listeners = new Set();

function detect() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (CATALOGS[saved]) return saved;
  } catch { /* storage unavailable */ }
  return /^zh/i.test(navigator.language) ? 'zh-CN' : 'en';
}

let current = detect();

export const getLocale = () => current;

export function subscribeLocale(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setLocale(next) {
  if (!CATALOGS[next] || next === current) return;
  current = next;
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* keep in memory */ }
  applyDocumentMeta();
  listeners.forEach((listener) => listener());
}

// Plain-text lookup in the active catalog. Missing keys / params throw so gaps surface early.
export function t(key, values = {}) {
  const message = key.split('.').reduce((entry, part) => entry?.[part], CATALOGS[current]);
  if (typeof message !== 'string') throw new Error(`Missing translation (${current}): ${key}`);
  return message.replace(/\{(\w+)\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`Missing translation parameter: ${key}.${name}`);
    return String(values[name]);
  });
}

export function applyDocumentMeta() {
  document.documentElement.lang = current;
  document.title = t('app.title');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('app.description'));
}
