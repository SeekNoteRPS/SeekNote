import { modelConfig } from '../config/model.js';

// Model files: downloaded once into Cache Storage, then read from there on every later load.
// Nothing is fetched again unless the user removes the cache. Persistent storage can be
// requested so the browser doesn't evict the files under storage pressure.
const CACHE_NAME = 'seeknote-models-v1';
const BASE = `/models/${modelConfig.id}/`;
const SHARED = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json'];
const WEIGHTS = Object.fromEntries(modelConfig.weights.map(({ precision, file }) => [precision, `onnx/${file}`]));

export const filesFor = (precision) => [...SHARED, WEIGHTS[precision]].map((path) => BASE + path);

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
        for (;;) {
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
        await reader.cancel(error).catch(() => {});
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
export async function cacheStatus(precision) {
  if (!supported()) return { complete: false, bytes: 0, files: [] };
  const cache = await openModelCache();
  const files = await Promise.all(filesFor(precision).map(async (url) => {
    const hit = await cache.match(url);
    return { url, cached: Boolean(hit), bytes: Number(hit?.headers.get('content-length')) || 0 };
  }));
  return { complete: files.every((file) => file.cached), bytes: files.reduce((sum, file) => sum + file.bytes, 0), files };
}

// Streams every missing file into the cache. Progress counts real bytes received.
export async function downloadModel(precision, { signal, onProgress } = {}) {
  const cache = await openModelCache();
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
export async function readFromCache(precision) {
  const cache = await openModelCache();
  let bytes = 0;
  for (const url of filesFor(precision)) {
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
