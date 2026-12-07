import { KnowledgeError } from './internals/core/contracts.js';
import { createModelCache } from './internals/lib/modelCache.js';
let initialization = Promise.resolve();
export function createLocalEngine(options) {
  const next = initialization.then(() => initialize(options));initialization = next.catch(() => {});return next;
}
async function initialize({ modelBaseURL, wasmBaseURL, precision, onProgress }) {
  try {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.allowRemoteModels = false;env.allowLocalModels = true;env.localModelPath = modelBaseURL;
    env.backends.onnx.wasm.wasmPaths = wasmBaseURL;env.backends.onnx.wasm.numThreads = 1;env.backends.onnx.wasm.proxy = false;
    env.useBrowserCache = false;env.useCustomCache = typeof caches !== 'undefined';
    if (!env.useCustomCache) throw new KnowledgeError('model_failed', 'A secure browser context with Cache Storage is required');
    const cache = env.customCache = createModelCache(await caches.open('seeknote-sdk-models-v1'));
    // Preload known local resources: Transformers v4 metadata discovery does not
    // probe absolute HTTP localModelPath when remote models are disabled.
    const weight = { INT8: 'model_quantized.onnx', FP16: 'model_fp16.onnx', FP32: 'model.onnx' }[precision];
    const names = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'onnx/' + weight];
    const resources = await Promise.all(names.map(async (name) => {
      const url = new URL('multilingual-e5-small/' + name, modelBaseURL).href;
      const head = await fetch(url, { method: 'HEAD' });if (!head.ok) throw new Error(`Missing plugin resource ${head.status}: ${url}`);
      return { name, url, size: Number(head.headers.get('content-length')) || 0 };
    }));
    const total = resources.every((r) => r.size > 0) ? resources.reduce((sum, r) => sum + r.size, 0) : undefined;let loaded = 0;
    for (const resource of resources) {
      if (await cache.match(resource.url)) { loaded += resource.size;onProgress?.({ stage: 'model', resource: resource.name, modelEvent: 'cached', loaded, total });continue; }
      const response = await fetch(resource.url);if (!response.ok || !response.body) throw new Error(`Model resource unavailable: ${resource.url}`);
      const body = response.body.pipeThrough(new TransformStream({ transform(part, controller) {
        loaded += part.byteLength;onProgress?.({ stage: 'model', resource: resource.name, modelEvent: 'download', loaded, total });controller.enqueue(part);
      } }));
      await cache.put(resource.url, new Response(body, { headers: response.headers }));
    }
    const extractor = await pipeline('feature-extraction', 'multilingual-e5-small', {
      device: 'wasm', dtype: { INT8: 'q8', FP16: 'fp16', FP32: 'fp32' }[precision],
      progress_callback: (event) => onProgress?.({ stage: 'model', modelEvent: event.status, resource: event.file, loaded: event.loaded, total: event.total }),
    });
    return { precision, countTokens: (text) => extractor.tokenizer.encode(text).length, dispose: () => extractor.dispose(),
      async encode(text) {
        try {
          const output = await extractor(text, { pooling: 'mean', normalize: true, truncation: true, max_length: 512 });
          if (output.dims.at(-1) !== 384) throw new KnowledgeError('invalid_embedding', 'E5 output must have 384 dimensions');return Array.from(output.data);
        } catch(e) { if (e instanceof KnowledgeError) throw e;throw new KnowledgeError('model_failed', String(e.message ?? e), { cause:e }); }
      } };
  } catch (e) { if (e instanceof KnowledgeError) throw e;throw new KnowledgeError('model_failed', String(e.message ?? e), { cause: e }); }
}
