// Model identifiers and numeric file metadata are configuration, not UI copy.
// These values describe the local model files; they are not runtime benchmarks.
export const modelConfig = {
  id: 'multilingual-e5-small',
  dimensions: 384,
  weights: [
    { precision: 'FP32', dtype: 'fp32', file: 'model.onnx', bytes: 470268533, baseline: true },
    { precision: 'FP16', dtype: 'fp16', file: 'model_fp16.onnx', bytes: 235336732 },
    { precision: 'INT8', dtype: 'q8', file: 'model_quantized.onnx', bytes: 118308185 },
  ],
  precisionByBackend: { checking: 'INT8', wasm: 'INT8' },
};

