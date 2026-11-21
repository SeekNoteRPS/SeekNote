// Model identifiers and numeric file metadata are configuration, not UI copy.
// These values describe the local model files; they are not runtime benchmarks.
export const modelConfig = {
  id: 'multilingual-e5-small',
  dimensions: 384,
  weights: [
    { precision: 'INT8', bytes: 118308185, baseline: true },
  ],
  // Recommended weights per backend (used when the user's choice is "auto"): WebGPU runs
  // FP16 natively; the WASM fallback uses INT8 for the smallest download.
  precisionByBackend: { checking: 'INT8', webgpu: 'INT8', wasm: 'INT8' },
};

