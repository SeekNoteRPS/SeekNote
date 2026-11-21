// Model files: downloaded once into Cache Storage, then read from there on every later load.
// Nothing is fetched again unless the user removes the cache. Persistent storage can be
// requested so the browser doesn't evict the files under storage pressure.
const CACHE_NAME = 'seeknote-models-v1';
const BASE = '/models/multilingual-e5-small/';
const SHARED = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json'];
const WEIGHTS = { FP32: 'onnx/model.onnx', FP16: 'onnx/model_fp16.onnx', INT8: 'onnx/model_quantized.onnx' };

export const filesFor = (precision) => [...SHARED, WEIGHTS[precision]].map((path) => BASE + path);

const supported = () => typeof caches !== 'undefined';

// { complete, bytes, files: [{ url, cached, bytes }] }
export async function cacheStatus(precision) {
  if (!supported()) return { complete: false, bytes: 0, files: [] };
  const cache = await caches.open(CACHE_NAME);
  const files = await Promise.all(filesFor(precision).map(async (url) => {
    const hit = await cache.match(url);
    return { url, cached: Boolean(hit), bytes: Number(hit?.headers.get('content-length')) || 0 };
  }));
  return { complete: files.every((file) => file.cached), bytes: files.reduce((sum, file) => sum + file.bytes, 0), files };
}

// Streams every missing file into the cache. Progress counts real bytes received.
export async function downloadModel(precision, { signal, onProgress } = {}) {
  const cache = await caches.open(CACHE_NAME);
  const urls = filesFor(precision);
  const sizes = await Promise.all(urls.map(async (url) => {
    const response = await fetch(url, { method: 'HEAD', signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
    return Number(response.headers.get('content-length')) || 0;
  }));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  let loaded = 0;
  let downloaded = 0;
  onProgress?.({ loaded, total });

  for (const [index, url] of urls.entries()) {
    if (await cache.match(url)) {
      loaded += sizes[index];
      onProgress?.({ loaded, total });
      continue;
    }
    const response = await fetch(url, { signal, cache: 'no-store' });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}: ${url}`);
    const [toCache, toCount] = response.body.tee();
    const counting = (async () => {
      const reader = toCount.getReader();
      for (; ;) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        downloaded += value.byteLength;
        onProgress?.({ loaded, total });
      }
    })();
    const headers = { 'content-type': response.headers.get('content-type') ?? 'application/octet-stream', 'content-length': String(sizes[index]) };
    await Promise.all([cache.put(url, new Response(toCache, { headers })), counting]);
  }
  return { total, downloaded };
}

// Reads every file of the selected weights from the cache (what a session start costs once
// the files are local). Returns the bytes read; the caller times it.
export async function readFromCache(precision) {
  const cache = await caches.open(CACHE_NAME);
  let bytes = 0;
  for (const url of filesFor(precision)) {
    const hit = await cache.match(url);
    if (!hit) throw new Error(`Not cached: ${url}`);
    bytes += (await hit.arrayBuffer()).byteLength;
  }
  return bytes;
}

// Removes one precision's weights. The tokenizer and config are shared by every precision, so
// they are deleted only once no other precision's weights remain in the cache; otherwise the
// remaining precisions would silently become incomplete.
export async function removeModel(precision) {
  if (!supported()) return;
  const cache = await caches.open(CACHE_NAME);
  await cache.delete(BASE + WEIGHTS[precision]);
  const others = await Promise.all(Object.entries(WEIGHTS)
    .filter(([other]) => other !== precision)
    .map(([, path]) => cache.match(BASE + path)));
  if (!others.some(Boolean)) await Promise.all(SHARED.map((path) => cache.delete(BASE + path)));
}

export async function storageInfo() {
  const storage = navigator.storage;
  if (!storage) return { persisted: false, canPersist: false, usage: 0, quota: 0 };
  const [persisted, estimate] = await Promise.all([storage.persisted?.() ?? false, storage.estimate?.() ?? {}]);
  return { persisted, canPersist: Boolean(storage.persist), usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 };
}

export const requestPersistence = () => navigator.storage?.persist?.() ?? Promise.resolve(false);
