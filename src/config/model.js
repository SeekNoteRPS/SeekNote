// Model identifiers and file metadata are configuration, not UI copy. Both models are the
// onnx-community exports of Alibaba-NLP/gte-multilingual-base and -reranker-base, served
// from ./model/<id>/ at /models/<id>/. Byte sizes are the ONNX weight files.
export const modelConfig = {
  // Kept for components that show the embedding model name.
  id: 'gte-multilingual-base',
  embedding: { id: 'gte-multilingual-base', outputDimensions: 768, pooling: 'cls', maxTokens: 1024 },
  reranker: { id: 'gte-multilingual-reranker-base', threshold: 0.35, maxTokens: 1024 },
  // Vectors keep all 768 dimensions of the model (L2-normalized). Indexes written with another
  // dimension are cleared when the store opens (services/store.js).
  dimensions: 768,
  warmup: '测试 test テスト тест',
  // One entry per precision; a precision covers both models.
  weights: [
    {
      precision: 'FP16', dtype: 'fp16', file: 'model_fp16.onnx', device: 'webgpu', batch: 32,
      files: { 'gte-multilingual-base': 627988827, 'gte-multilingual-reranker-base': 629118152 },
      bytes: 627988827 + 629118152,
    },
    {
      precision: 'INT8', dtype: 'int8', file: 'model_int8.onnx', device: 'wasm', batch: 8, baseline: true,
      files: { 'gte-multilingual-base': 340318797, 'gte-multilingual-reranker-base': 340858200 },
      bytes: 340318797 + 340858200,
    },
  ],
  // Auto routing: WebGPU with shader-f16 → FP16, everything else → INT8.
  precisionByBackend: { checking: 'INT8', webgpu: 'FP16', wasm: 'INT8' },
};
