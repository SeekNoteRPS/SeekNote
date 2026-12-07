// Local GTE INT8 embedding and reranking specifications.
export const modelConfig = {
  id: 'gte-multilingual-base',
  embedding: { id: 'gte-multilingual-base', outputDimensions: 768, pooling: 'cls', maxTokens: 1024 },
  reranker: { id: 'gte-multilingual-reranker-base', threshold: 0.35, maxTokens: 1024 },
  // Vectors keep all 768 dimensions of the model (L2-normalized). Indexes written with another
  // dimension are cleared when the store opens (services/store.js).
  dimensions: 768,
  warmup: '测试 test テスト тест',
  weights: [
    {
      precision: 'INT8', dtype: 'int8', file: 'model_int8.onnx', device: 'cpu', batch: 8, baseline: true,
      files: { 'gte-multilingual-base': 340318797, 'gte-multilingual-reranker-base': 340858200 },
      bytes: 340318797 + 340858200,
    },
  ],
};
