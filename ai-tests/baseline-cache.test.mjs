// Run with: npm test
// Cache Storage and fetch are replaced by small in-memory fakes, so this runs under Node.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { cacheStatus, downloadModel, filesFor, removeModel } from '../src/lib/modelCache.js';

const stores = new Map();
globalThis.caches = {
  async open(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      async match(url) { return store.get(url)?.clone(); },
      async put(url, response) { store.set(url, new Response(await response.arrayBuffer(), { headers: response.headers })); },
      async delete(url) { return store.delete(url); },
    };
  },
};
const cachedUrls = () => [...stores.values()].flatMap((store) => [...store.keys()]).sort();

// Every file is 10 bytes, except weights, which are 100.
const sizeOf = (url) => (url.endsWith('.onnx') ? 100 : 10);
let requested = [];
globalThis.fetch = async (url, { method = 'GET' } = {}) => {
  requested.push(`${method} ${url}`);
  const size = sizeOf(url);
  return new Response(method === 'HEAD' ? null : new Uint8Array(size), { headers: { 'content-length': String(size) } });
};

beforeEach(() => {
  stores.clear();
  requested = [];
});

test('a second precision reuses the shared tokenizer and config', async () => {
  await downloadModel('FP32');
  requested = [];
  const { downloaded } = await downloadModel('FP16');
  assert.equal(downloaded, 100);
  assert.deepEqual(requested.filter((line) => line.startsWith('GET')), ['GET /models/multilingual-e5-small/onnx/model_fp16.onnx']);
  assert.equal((await cacheStatus('FP32')).complete, true);
  assert.equal((await cacheStatus('FP16')).complete, true);
});

test('removing one precision keeps the others complete', async () => {
  await downloadModel('FP32');
  await downloadModel('FP16');
  await removeModel('FP16');
  assert.equal((await cacheStatus('FP16')).complete, false);
  assert.equal((await cacheStatus('FP32')).complete, true);
  assert.deepEqual(cachedUrls(), filesFor('FP32').sort());
});

test('removing the last precision also clears the shared files', async () => {
  await downloadModel('INT8');
  await removeModel('INT8');
  assert.deepEqual(cachedUrls(), []);
});
