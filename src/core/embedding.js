import { downloadModel, readFromCache } from '../lib/modelCache.js';
import { record } from '../lib/perfLog.js';

let session = null;
export function getEmbedder() {
  if (!session) session = initialize().catch((error) => { session = null; throw error; });
  return session;
}
async function initialize() {
  const startDownload = performance.now();
  const { downloaded } = await downloadModel('INT8');
  if (downloaded) record({ stage: 'model.download', ms: performance.now() - startDownload, bytes: downloaded, backend: 'wasm', precision: 'INT8' });
  const readStart = performance.now();
  const bytes = await readFromCache('INT8');
  record({ stage: 'model.read', ms: performance.now() - readStart, bytes, backend: 'wasm', precision: 'INT8' });
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/models/';
  env.useBrowserCache = false;
  env.useCustomCache = true;
  const cache = await caches.open('seeknote-models-v1');
  env.customCache = { match: (key) => cache.match(key), put: (key, value) => cache.put(key, value) };
  env.backends.onnx.wasm.wasmPaths = '/runtime/';
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
  const started = performance.now();
  const extractor = await pipeline('feature-extraction', 'multilingual-e5-small', { dtype: 'q8', device: 'wasm' });
  record({ stage: 'model.load', ms: performance.now() - started, backend: 'wasm', precision: 'INT8' });
  return {
    countTokens: (text) => extractor.tokenizer.encode(text).length,
    async encode(text) {
      const output = await extractor(text, { pooling: 'mean', normalize: true, truncation: true, max_length: 512 });
      if (output.dims.at(-1) !== 384) throw new Error('Unexpected embedding shape: ' + output.dims);
      return Array.from(output.data);
    },
  };
}
