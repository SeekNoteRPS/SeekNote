// Hardware probe and precision routing.
//   WebGPU adapter with native 'shader-f16'  → backend 'webgpu', auto precision FP16
//   anything else (no WebGPU, no adapter, no f16, pure CPU WASM SIMD) → backend 'wasm', INT8
// Native CUDA / DirectML / CoreML providers don't exist in a browser; WebGPU is the GPU path.
// The probe is bounded by a timeout, so a slow or hanging adapter request can't delay startup.
export const PROBE_TIMEOUT_MS = 50;

export async function probeDevice({ gpu = globalThis.navigator?.gpu, timeout = PROBE_TIMEOUT_MS } = {}) {
  if (!gpu?.requestAdapter) return { backend: 'wasm', reason: 'no_webgpu', shaderF16: false };
  let timer;
  try {
    const adapter = await Promise.race([
      gpu.requestAdapter(),
      new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), timeout); }),
    ]);
    if (adapter === 'timeout') return { backend: 'wasm', reason: 'timeout', shaderF16: false };
    if (!adapter) return { backend: 'wasm', reason: 'no_adapter', shaderF16: false };
    const shaderF16 = adapter.features?.has('shader-f16') === true;
    return shaderF16 ? { backend: 'webgpu', reason: 'shader_f16', shaderF16 } : { backend: 'wasm', reason: 'no_shader_f16', shaderF16 };
  } catch {
    return { backend: 'wasm', reason: 'adapter_error', shaderF16: false };
  } finally {
    clearTimeout(timer);
  }
}

// choice: 'auto' | 'FP16' | 'INT8'. Returns the precision to load and, when the user's choice
// can't be honoured on this device, why it was replaced.
export function routePrecision(choice, device) {
  const gpu = device?.backend === 'webgpu';
  if (choice === 'FP16' && !gpu) return { precision: 'INT8', fallback: 'fp16_needs_gpu' };
  if (choice === 'FP16' || choice === 'INT8') return { precision: choice, fallback: null };
  return { precision: gpu ? 'FP16' : 'INT8', fallback: null };
}

// Runtime device for a precision: FP16 runs on WebGPU, INT8 on the WASM CPU backend.
export const deviceFor = (precision) => (precision === 'FP16' ? 'webgpu' : 'wasm');
