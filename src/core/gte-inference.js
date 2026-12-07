import { modelConfig } from '../config/model.js';
import { KnowledgeError } from './contracts.js';
import { matryoshka, sigmoid } from './vectors.js';

export async function encodeGte(extractor, texts) {
  const output = await extractor(texts, {
    pooling: modelConfig.embedding.pooling, normalize: false,
    truncation: true, max_length: modelConfig.embedding.maxTokens,
  });
  const width = output.dims.at(-1);
  if (width !== modelConfig.embedding.outputDimensions) {
    throw new KnowledgeError('invalid_embedding', 'Unexpected embedding shape: ' + output.dims);
  }
  return texts.map((_, row) => matryoshka(output.data.subarray(row * width, (row + 1) * width), modelConfig.dimensions));
}

// `signal`: a cancelled search stops between two batches, so the next question doesn't wait
// for the rest of the old one's scoring.
export async function scoreGte(tokenizer, model, query, passages, { batch, maxLength, signal }) {
  const scores = [];
  for (let start = 0; start < passages.length; start += batch) {
    if (signal?.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
    const part = passages.slice(start, start + batch);
    const inputs = tokenizer(new Array(part.length).fill(query), {
      text_pair: part, padding: true, truncation: true, max_length: maxLength,
    });
    const { logits } = await model(inputs);
    scores.push(...Array.from(logits.data, sigmoid));
  }
  return scores;
}
