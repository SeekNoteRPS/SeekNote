import { modelConfig } from '../config/model.js';

// Model files: downloaded once into Cache Storage, then read from there on every later load.
// Nothing is fetched again unless the user removes the cache. Persistent storage can be
// requested so the browser doesn't evict the files under storage pressure.
const CACHE_NAME = 'seeknote-models-v2';
// Every precision covers both models (embedding + reranker); each model has its own tokenizer
// and config, shared between that model's precisions.
const MODEL_IDS = [modelConfig.embedding.id, modelConfig.reranker.id];
const SHARED = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json'];
const WEIGHTS = Object.fromEntries(modelConfig.weights.map(({ precision, file }) => [precision, `onnx/${file}`]));
const sharedFor = (id) => SHARED.map((path) => `/models/${id}/${path}`);
const weightFor = (id, precision) => `/models/${id}/${WEIGHTS[precision]}`;

// `models` narrows the list, e.g. filesFor('INT8', ['gte-multilingual-base']).
export const filesFor = (precision, models = MODEL_IDS) => models.flatMap((id) => [...sharedFor(id), weightFor(id, precision)]);

const supported = () => typeof caches !== 'undefined';

export async function openModelCache() {
  return createModelCache(await caches.open(CACHE_NAME));
}

// Large ONNX files can exceed the browser's per-entry limit. The manifest is written only
// after the final part, so an interrupted download is never treated as cached.
export function createModelCache(cache, { splitAt = 256 * 1024 ** 2, partSize = 64 * 1024 ** 2 } = {}) {
  const manifestKey = (url) => `${url}?seeknote=parts`;
  const partKey = (url, id, index) => `${url}?seeknote=${id}-${index}`;
  async function readManifest(url) {
    const entry = await cache.match(manifestKey(url));
    return entry?.json();
  }
  async function deleteParts(url, { id, count }) {
    await Promise.all(Array.from({ length: count }, (_, index) => cache.delete(partKey(url, id, index))));
  }

  return {
    async match(url) {
      const direct = await cache.match(url);
      if (direct) return direct;
      const manifest = await readManifest(url);
      if (!manifest) return undefined;
      const parts = await Promise.all(Array.from({ length: manifest.count }, (_, index) =>
        cache.match(partKey(url, manifest.id, index)),
      ));
      if (parts.some((part) => !part)) return undefined;

      let index = 0;
      let reader = parts[index].body.getReader();
      const stream = new ReadableStream({
        async pull(controller) {
          while (reader) {
            const { value, done } = await reader.read();
            if (!done) {
              controller.enqueue(value);
              return;
            }
            reader.releaseLock();
            index += 1;
            reader = index < parts.length ? parts[index].body.getReader() : null;
          }
          controller.close();
        },
        cancel(reason) {
          return reader?.cancel(reason);
        },
      });
      return new Response(stream, { headers: manifest.headers });
    },

    async put(url, response) {
      const size = Number(response.headers.get('content-length'));
      if (size <= splitAt) return cache.put(url, response);

      const old = await readManifest(url);
      const id = crypto.randomUUID();
      const reader = response.body.getReader();
      let count = 0;
      let received = 0;
      let position = 0;
      let part = new Uint8Array(Math.min(partSize, size));
      async function savePart() {
        const index = count++;
        await cache.put(partKey(url, id, index), new Response(part.subarray(0, position)));
        position = 0;
        part = new Uint8Array(Math.min(partSize, size - received));
      }

      try {
        for (; ;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (received + value.length > size) throw new Error('Model response exceeds its declared length');
          let offset = 0;
          while (offset < value.length) {
            const length = Math.min(part.length - position, value.length - offset);
            part.set(value.subarray(offset, offset + length), position);
            offset += length;
            position += length;
            received += length;
            if (position === part.length) await savePart();
          }
        }
        if (received !== size) throw new Error('Model response did not reach its declared length');
        await cache.put(manifestKey(url), new Response(JSON.stringify({ id, count, headers: [...response.headers] })));
      } catch (error) {
        await reader.cancel(error).catch(() => { });
        await deleteParts(url, { id, count });
        throw error;
      } finally {
        reader.releaseLock();
      }
      if (old) await deleteParts(url, old);
    },

    async delete(url) {
      const manifest = await readManifest(url);
      if (manifest) {
        await cache.delete(manifestKey(url));
        await deleteParts(url, manifest);
      }
      return cache.delete(url);
    },
  };
}

// { complete, bytes, files: [{ url, cached, bytes }] }
export async function cacheStatus(precision, models) {
  if (!supported()) return { complete: false, bytes: 0, files: [] };
  const cache = await openModelCache();
  const files = await Promise.all(filesFor(precision, models).map(async (url) => {
    const hit = await cache.match(url);
    return { url, cached: Boolean(hit), bytes: Number(hit?.headers.get('content-length')) || 0 };
  }));
  return { complete: files.every((file) => file.cached), bytes: files.reduce((sum, file) => sum + file.bytes, 0), files };
}

// Streams every missing file into the cache. Progress counts real bytes received.
export async function downloadModel(precision, { signal, onProgress, models } = {}) {
  const cache = await openModelCache();
  const urls = filesFor(precision, models);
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
    const body = response.body.pipeThrough(new TransformStream({
      transform(value, controller) {
        loaded += value.byteLength;
        downloaded += value.byteLength;
        onProgress?.({ loaded, total });
        controller.enqueue(value);
      },
    }));
    const headers = { 'content-type': response.headers.get('content-type') ?? 'application/octet-stream', 'content-length': String(sizes[index]) };
    await cache.put(url, new Response(body, { headers }));
  }
  return { total, downloaded };
}

// Reads every file of the selected weights from the cache (what a session start costs once
// the files are local). Returns the bytes read; the caller times it.
export async function readFromCache(precision, models) {
  const cache = await openModelCache();
  let bytes = 0;
  for (const url of filesFor(precision, models)) {
    const hit = await cache.match(url);
    if (!hit) throw new Error(`Not cached: ${url}`);
    for await (const part of hit.body) bytes += part.byteLength;
  }
  return bytes;
}

// Removes one precision's weights. The tokenizer and config are shared by every precision, so
// they are deleted only once no other precision's weights remain in the cache; otherwise the
// remaining precisions would silently become incomplete.
export async function removeModel(precision) {
  if (!supported()) return;
  const cache = await openModelCache();
  for (const id of MODEL_IDS) {
    await cache.delete(weightFor(id, precision));
    const others = await Promise.all(Object.keys(WEIGHTS).filter((other) => other !== precision).map((other) => cache.match(weightFor(id, other))));
    if (!others.some(Boolean)) await Promise.all(sharedFor(id).map((url) => cache.delete(url)));
  }
}
// Files served by the local SeekNote server (./model at /models/, filled by
// `npm run models:download` or shipped with the release). When they are all there, the models
// load straight from it: nothing has to be copied into browser storage first.
export async function serverStatus(precision, models) {
  const files = await Promise.all(filesFor(precision, models).map(async (url) => {
    try {
      const response = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      return { url, ok: response.ok, bytes: Number(response.headers.get('content-length')) || 0 };
    } catch {
      return { url, ok: false, bytes: 0 };
    }
  }));
  return { complete: files.every((file) => file.ok), bytes: files.reduce((sum, file) => sum + file.bytes, 0), files };
}

// The model files on this machine, through the local server (scripts/model-service.mjs): their
// state, downloading what is missing (resumable) and removing a precision. null when the page
// is served without that API (then only browser copies can be managed).
const API = '/api/models';
const API_HEADERS = { 'X-SeekNote-Request': '1' };
export async function managedModels() {
  try {
    const response = await fetch(API, { headers: API_HEADERS, cache: 'no-store' });
    if (!response.ok) return null;
    const value = await response.json();
    return value?.manageable ? value : null;
  } catch {
    return null;
  }
}
export async function downloadOnServer(precision, { signal, onProgress } = {}) {
  const response = await fetch(`${API}/download`, { method: 'POST', headers: { ...API_HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify({ precision }), signal });
  if (!response.ok || !response.body) {
    const failure = await response.json().catch(() => ({}));
    throw Object.assign(new Error(failure.message ?? `HTTP ${response.status}`), { code: failure.code });
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (; ;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      if (message.error) throw Object.assign(new Error(message.error), { code: message.code });
      if (message.done) return { downloaded: message.downloaded ?? 0 };
      onProgress?.(message);
    }
  }
  throw new Error('Download ended early');
}
export async function removeOnServer(precision) {
  const response = await fetch(`${API}/remove`, { method: 'POST', headers: { ...API_HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify({ precision }) });
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    throw Object.assign(new Error(failure.message ?? `HTTP ${response.status}`), { code: failure.code });
  }
}

// Earlier SeekNote versions copied models into Cache Storage (E5, cache "v1"); free that space.
export async function removeLegacyCaches() {
  if (!supported()) return;
  for (const name of await caches.keys()) {
    if (name.startsWith('seeknote-models-') && name !== CACHE_NAME) await caches.delete(name);
  }
}

export async function storageInfo() {
  const storage = navigator.storage;
  if (!storage) return { persisted: false, canPersist: false, usage: 0, quota: 0 };
  const [persisted, estimate] = await Promise.all([storage.persisted?.() ?? false, storage.estimate?.() ?? {}]);
  return { persisted, canPersist: Boolean(storage.persist), usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 };
}

export const requestPersistence = () => navigator.storage?.persist?.() ?? Promise.resolve(false);
