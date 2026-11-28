import { KnowledgeError } from './contracts.js';
import { modelConfig } from '../config/model.js';
import { downloadModel, openModelCache, readFromCache } from '../lib/modelCache.js';
import { record } from '../lib/perfLog.js';
import { reportModelDownload } from '../lib/modelEvents.js';

let activeSession = null;
let pendingOperation = Promise.resolve();

// Keep one inference session in memory. A queued operation keeps its session until all
// of its encoding calls are complete, so switching cannot dispose a session in use.
export function withEmbedder(precision, operation) {
  const next = pendingOperation.then(() => operation(async () => {
    try {
      return await getEmbedder(precision);
    } catch (error) {
      console.error('Failed to initialize local model', precision, error);
      throw new KnowledgeError('model_failed', 'Local model initialization failed', { cause: error });
    }
  }));
  pendingOperation = next.catch(() => {});
  return next;
}

async function getEmbedder(precision) {
  if (activeSession?.precision === precision) return activeSession.engine;
  const weight = modelConfig.weights.find((item) => item.precision === precision);
  if (!weight) throw new Error(`Unsupported model precision: ${precision}`);

  if (activeSession) {
    const previous = activeSession;
    activeSession = null;
    await previous.dispose();
  }
  activeSession = await initialize(weight);
  return activeSession.engine;
}

async function initialize({ precision, dtype }) {
  const startDownload = performance.now();
  let downloaded;
  try {
    ({ downloaded } = await downloadModel(precision, { onProgress: ({ loaded, total }) => reportModelDownload({ precision, loaded, total }) }));
  } finally { reportModelDownload(null); }
  if (downloaded) record({ stage: 'model.download', ms: performance.now() - startDownload, bytes: downloaded, backend: 'wasm', precision });
  const readStart = performance.now();
  const bytes = await readFromCache(precision);
  record({ stage: 'model.read', ms: performance.now() - readStart, bytes, backend: 'wasm', precision });
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/models/';
  env.useBrowserCache = false;
  env.useCustomCache = true;
  env.customCache = await openModelCache();
  env.backends.onnx.wasm.wasmPaths = '/runtime/';
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
  const started = performance.now();
  const extractor = await pipeline('feature-extraction', modelConfig.id, { dtype, device: 'wasm' });
  record({ stage: 'model.load', ms: performance.now() - started, backend: 'wasm', precision });
  return {
    precision,
    dispose: () => extractor.dispose(),
    engine: {
      countTokens: (text) => extractor.tokenizer.encode(text).length,
      async encode(text) {
        let output;
        try {
          output = await extractor(text, { pooling: 'mean', normalize: true, truncation: true, max_length: 512 });
        } catch (error) {
          console.error('Local model inference failed', precision, error);
          throw new KnowledgeError('model_failed', 'Local model inference failed', { cause: error });
        }
        if (output.dims.at(-1) !== modelConfig.dimensions) throw new Error('Unexpected embedding shape: ' + output.dims);
        return Array.from(output.data);
      },
    },
  };
}
