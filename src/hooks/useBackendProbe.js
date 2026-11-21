import { useEffect, useState } from 'react';

// Capability check for the inference backend: WebGPU when an adapter is available,
// otherwise automatic fallback to WASM. This only detects support; it does not run a model.
// Append ?backend=wasm to the URL to force the fallback path for testing.
async function probe() {
  const forced = new URLSearchParams(window.location.search).get('backend');
  if (forced === 'wasm') return { backend: 'wasm', reason: 'forced' };
  if (!('gpu' in navigator)) return { backend: 'wasm', reason: 'unsupported' };
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return adapter ? { backend: 'webgpu', reason: 'available' } : { backend: 'wasm', reason: 'noAdapter' };
  } catch {
    return { backend: 'wasm', reason: 'noAdapter' };
  }
}

export function useBackendProbe() {
  const [state, setState] = useState({ backend: 'checking', reason: 'checking' });
  useEffect(() => {
    let active = true;
    probe().then((result) => { if (active) setState(result); });
    return () => { active = false; };
  }, []);
  return state;
}
