// Model identifiers and numeric file metadata are configuration, not UI copy.
// These values describe the local model files; they are not runtime benchmarks.
export const modelConfig = {
  id: 'multilingual-e5-small',
  dimensions: 384,
  weights: [
    { precision: 'FP32', bytes: 470268533, baseline: true },
    { precision: 'FP16', bytes: 235336732 },
    { precision: 'INT8', bytes: 118308185 },
  ],
  // Recommended weights per backend (used when the user's choice is "auto"): WebGPU runs
  // FP16 natively; the WASM fallback uses INT8 for the smallest download.
  precisionByBackend: { webgpu: 'FP16', wasm: 'INT8' },
};

