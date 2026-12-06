import { probeDevice } from '../core/device.js';

// Hardware probe for precision routing. The page waits at most 50 ms for it before the first
// render; a cold WebGPU adapter request can take longer, in which case the last known result
// (cached) or the CPU default is used first and the real result is applied when it arrives.
// That switch is harmless: all precisions share one index and models load on first use.
const KEY = 'seeknote:device';
const START_BUDGET_MS = 50;
const PROBE_LIMIT_MS = 5000;
const listeners = new Set();
let device = readCache() ?? { backend: 'wasm', reason: 'pending', shaderF16: false };

function readCache() {
  try { const saved = JSON.parse(localStorage.getItem(KEY)); return saved?.backend ? { ...saved, cached: true } : null; } catch { return null; }
}
function apply(next) {
  device = next;
  try { localStorage.setItem(KEY, JSON.stringify({ backend: next.backend, reason: next.reason, shaderF16: next.shaderF16 })); } catch { /* storage unavailable */ }
  listeners.forEach((listener) => listener());
}

export function detectDevice() {
  const started = performance.now();
  const probe = probeDevice({ timeout: PROBE_LIMIT_MS }).then((fresh) => {
    if (fresh.reason !== 'timeout') apply({ ...fresh, cached: false, probeMs: Math.round(performance.now() - started) });
  }).catch(() => { });
  return Promise.race([probe, new Promise((resolve) => setTimeout(resolve, START_BUDGET_MS))]);
}
export const getDevice = () => device;
export function subscribeDevice(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
