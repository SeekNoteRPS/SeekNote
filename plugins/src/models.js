import { resolve } from 'node:path';
import { KnowledgeError } from './core/contracts.js';
import { FUNNEL } from './core/retrieval.js';
import { modelConfig } from './config/model.js';
import { encodeGte, scoreGte } from './core/gte-inference.js';

const options = {
  device: 'cpu',
  dtype: 'int8',
  local_files_only: true,
};

const modelError = (error) => new KnowledgeError('model_unavailable', 'Local GTE model failed', { cause: error });

export function createCpuModels(directory) {
  const localPath = (id) => resolve(directory, id).replaceAll('\\', '/');
  let embedding;
  let reranker;
  let embeddingReady = false;
  let rerankerReady = false;
  return {
    async getEmbedder(onLoading) {
      if (!embeddingReady && onLoading) await onLoading();
      embedding ??= (async () => {
        const { pipeline } = await import('@huggingface/transformers');
        const extractor = await pipeline('feature-extraction', localPath(modelConfig.embedding.id), options);
        embeddingReady = true;
        return {
          countTokens: (text) => extractor.tokenizer.encode(text, { add_special_tokens: false }).length,
          encode: (texts) => encodeGte(extractor, texts).catch((error) => { throw modelError(error); }),
          dispose: () => extractor.dispose(),
        };
      })().catch((error) => {
        embedding = undefined;
        throw modelError(error);
      });
      return embedding;
    },
    async score(query, passages, onLoading) {
      if (!rerankerReady && onLoading) await onLoading();
      reranker ??= (async () => {
        const { AutoTokenizer, AutoModel } = await import('@huggingface/transformers');
        const tokenizer = await AutoTokenizer.from_pretrained(localPath(modelConfig.reranker.id), options);
        const model = await AutoModel.from_pretrained(localPath(modelConfig.reranker.id), options);
        rerankerReady = true;
        return { tokenizer, model };
      })().catch((error) => {
        reranker = undefined;
        throw modelError(error);
      });
      const { tokenizer, model } = await reranker;
      return scoreGte(tokenizer, model, query, passages, {
        batch: modelConfig.weights[0].batch,
        maxLength: FUNNEL.rerankTokens,
      }).catch((error) => { throw modelError(error); });
    },
    async close() {
      if (embedding) await (await embedding).dispose();
      if (reranker) await (await reranker).model.dispose();
    },
  };
}
