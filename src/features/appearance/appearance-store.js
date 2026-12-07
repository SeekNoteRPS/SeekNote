// Appearance preferences, persisted in localStorage and resolved onto <html>:
//   data-theme="light|dark", data-accent="<name>", data-motion="full|reduce".
// index.html has a tiny inline copy of `resolve` so the first paint already uses the right theme.
import { EASE, SLOW } from '../../lib/motion.js';
export const STORAGE_KEY = 'seeknote:appearance';
export const ACCENTS = ['sage', 'ocean', 'violet', 'amber', 'rose'];
export const DEFAULTS = Object.freeze({ mode: 'system', accent: 'sage', motion: 'system' });
const ALLOWED = { mode: ['system', 'light', 'dark'], accent: ACCENTS, motion: ['system', 'full', 'reduce'] };

export const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
export const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

export function sanitize(value) {
  const result = { ...DEFAULTS };
  for (const key of Object.keys(ALLOWED)) {
    if (ALLOWED[key].includes(value?.[key])) result[key] = value[key];
  }
  return result;
}

export function loadAppearance() {
  try { return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY))); } catch { return { ...DEFAULTS }; }
}

export function saveAppearance(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* private mode: keep in memory */ }
}

export function resolve(state, system) {
  return {
    theme: state.mode === 'system' ? (system.dark ? 'dark' : 'light') : state.mode,
    motion: state.motion === 'system' ? (system.reduce ? 'reduce' : 'full') : state.motion,
  };
}

export function applyToDocument(state, resolved) {
  const root = document.documentElement;
  root.dataset.theme = resolved.theme;
  root.dataset.accent = state.accent;
  root.dataset.motion = resolved.motion;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim();
}

// Centre point of a control, in viewport coordinates.
export function originOf(element) {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

// Runs `update` inside a View Transition. With an origin, the new theme is revealed as a
// circle that grows from that point (the centre of the clicked button) to the farthest corner.
export function runThemeTransition(update, origin) {
  const root = document.documentElement;
  if (!document.startViewTransition || root.dataset.motion === 'reduce') {
    update();
    return;
  }
  if (origin) root.classList.add('theme-reveal');
  const transition = document.startViewTransition(update);
  if (!origin) return;
  transition.ready.then(() => {
    const { x, y } = origin;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: SLOW, easing: EASE, fill: 'both', pseudoElement: '::view-transition-new(root)' },
    );
  }).catch(() => { });
  transition.finished.finally(() => root.classList.remove('theme-reveal'));
}
