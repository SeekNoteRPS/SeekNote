import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { modelConfig } from '../src/config/model.js';

// The model files on this machine, managed from the page (engine dialog, sidebar):
//   GET  /api/models                        { manageable, folder, precisions: { INT8: { complete, bytes }, … }, job }
//                                           folder: name of the models folder (for the page's hint)
//   POST /api/models/download  {precision}  downloads what is missing; the response streams
//                                           NDJSON lines {loaded, total} …, then {done} or {error}.
//                                           Closing the request cancels; a later download resumes
//                                           the partial file (HTTP Range).
//   POST /api/models/remove    {precision}  deletes that precision's two ONNX weight files
// Files: <root>/<model id>/onnx/<weight file>, next to each model's tokenizer and config (kept:
// small, shared by both precisions and needed to split documents). Source: the onnx-community
// exports on Hugging Face, or the mirror in SEEKNOTE_MODEL_MIRROR / HF_ENDPOINT.
// Only the page itself may call this: a custom header (a foreign site's request would need a
// CORS preflight, which is never granted), a same-origin Origin, and a local Host.
const REPOS = {
  [modelConfig.embedding.id]: 'onnx-community/gte-multilingual-base',
  [modelConfig.reranker.id]: 'onnx-community/gte-multilingual-reranker-base',
};
const SHARED = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json'];
const PRECISIONS = modelConfig.weights.map((weight) => weight.precision);
const HEADER = 'x-seeknote-request';
const mirror = () => (process.env.SEEKNOTE_MODEL_MIRROR || process.env.HF_ENDPOINT || 'https://huggingface.co').replace(/\/+$/, '');
const sizeOf = async (path) => { try { return (await stat(path)).size; } catch { return -1; } };

// Every file a precision needs: { id, path, file, expected } (expected = -1: any size).
function filesOf(root, precision) {
  const weight = modelConfig.weights.find((item) => item.precision === precision);
  return Object.keys(REPOS).flatMap((id) => [
    ...SHARED.map((path) => ({ id, path, file: join(root, id, path), expected: -1 })),
    { id, path: `onnx/${weight.file}`, file: join(root, id, 'onnx', weight.file), expected: weight.files[id] ?? -1, weight: true },
  ]);
}
async function present(entry) {
  const size = await sizeOf(entry.file);
  return entry.expected > 0 ? size === entry.expected : size >= 0;
}
async function status(root) {
  const precisions = {};
  for (const precision of PRECISIONS) {
    const files = filesOf(root, precision);
    const flags = await Promise.all(files.map(present));
    const bytes = (await Promise.all(files.filter((f) => f.weight).map((f) => sizeOf(f.file)))).reduce((a, b) => a + Math.max(0, b), 0);
    precisions[precision] = { complete: flags.every(Boolean), weights: files.filter((f, i) => f.weight && flags[i]).length, bytes };
  }
  return precisions;
}

// One file, resumable: <file>.part grows until it has the expected size, then is renamed.
async function fetchFile(entry, { signal, onBytes }) {
  const url = `${mirror()}/${REPOS[entry.id]}/resolve/main/${entry.path}`;
  const part = `${entry.file}.part`;
  await mkdir(dirname(entry.file), { recursive: true });
  let start = Math.max(0, await sizeOf(part));
  if (entry.expected > 0 && start > entry.expected) { await rm(part, { force: true }); start = 0; }
  const response = await fetch(url, { redirect: 'follow', signal, headers: start ? { Range: `bytes=${start}-` } : {} });
  if (response.status === 416 && entry.expected > 0 && start === entry.expected) { await rename(part, entry.file); return; }
  if (!response.ok || !response.body) throw Object.assign(new Error(`HTTP ${response.status} ${url}`), { code: 'download_failed' });
  const resumed = response.status === 206;
  if (!resumed) start = 0;
  onBytes(start);
  const body = Readable.fromWeb(response.body);
  body.on('data', (chunk) => onBytes(chunk.length));
  await pipeline(body, createWriteStream(part, { flags: resumed ? 'a' : 'w' }), { signal });
  const size = await sizeOf(part);
  if (entry.expected > 0 && size !== entry.expected) throw Object.assign(new Error(`Incomplete file ${entry.path}: ${size} of ${entry.expected} bytes`), { code: 'download_failed' });
  await rename(part, entry.file);
}

export function createModelService({ root }) {
  let job = null; // { precision, loaded, total, controller }

  async function download(precision, { signal, onProgress }) {
    const missing = [];
    for (const entry of filesOf(root, precision)) if (!(await present(entry))) missing.push(entry);
    // Sizes: the weights are known; the small shared files are counted as they arrive.
    const total = missing.reduce((sum, entry) => sum + Math.max(0, entry.expected), 0);
    let loaded = 0;
    onProgress({ loaded, total });
    for (const entry of missing) {
      await fetchFile(entry, { signal, onBytes: (bytes) => { loaded += bytes; onProgress({ loaded, total: Math.max(total, loaded) }); } });
    }
    return { downloaded: loaded };
  }

  async function remove(precision) {
    for (const entry of filesOf(root, precision).filter((item) => item.weight)) {
      try {
        await rm(entry.file, { force: true });
        await rm(`${entry.file}.part`, { force: true });
      } catch (error) {
        // Windows keeps a file that is being read (a browser still loading it) locked.
        throw Object.assign(new Error(`${entry.path} is in use; try again in a moment`), { code: 'model_in_use', cause: error });
      }
    }
  }

  const answer = (res, code, value) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
  const allowed = (req) => {
    const host = String(req.headers.host ?? '');
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)) return false;
    if (req.headers.origin && req.headers.origin !== `http://${host}`) return false;
    if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) return false;
    return req.headers[HEADER] === '1';
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    let text = '';
    req.on('data', (chunk) => { text += chunk; if (text.length > 1024) reject(new Error('Body too large')); });
    req.on('end', () => { try { resolve(JSON.parse(text || '{}')); } catch (error) { reject(error); } });
    req.on('error', reject);
  });

  return async function modelMiddleware(req, res, next = () => { }) {
    const path = req.url?.split('?')[0];
    if (path !== '/api/models' && !path?.startsWith('/api/models/')) return next();
    if (!allowed(req)) return answer(res, 403, { code: 'forbidden', message: 'Only the SeekNote page on this machine may manage models' });
    if (path === '/api/models' && req.method === 'GET') {
      return answer(res, 200, { manageable: true, folder: basename(root), precisions: await status(root), job: job && { precision: job.precision, loaded: job.loaded, total: job.total } });
    }
    if (req.method !== 'POST') return answer(res, 405, { code: 'method', message: 'POST required' });
    let precision;
    try { ({ precision } = await readBody(req)); } catch { return answer(res, 400, { code: 'bad_request', message: 'JSON body required' }); }
    if (!PRECISIONS.includes(precision)) return answer(res, 400, { code: 'bad_request', message: `Unknown precision: ${precision}` });

    if (path === '/api/models/remove') {
      if (job?.precision === precision) return answer(res, 409, { code: 'busy', message: `${precision} is downloading` });
      try { await remove(precision); } catch (error) { return answer(res, 409, { code: error.code ?? 'remove_failed', message: error.message }); }
      return answer(res, 200, { precisions: await status(root) });
    }
    if (path !== '/api/models/download') return answer(res, 404, { code: 'not_found', message: 'Unknown model action' });
    if (job) return answer(res, 409, { code: 'busy', message: `${job.precision} is already downloading` });

    const controller = new AbortController();
    job = { precision, loaded: 0, total: 0, controller };
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
    // The page closing the request (cancel, reload) stops the download; the partial file stays
    // and the next download continues from it.
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    let sent = 0;
    const line = (value) => { if (!res.writableEnded) res.write(`${JSON.stringify(value)}\n`); };
    try {
      const result = await download(precision, {
        signal: controller.signal,
        onProgress: ({ loaded, total }) => {
          job.loaded = loaded; job.total = total;
          if (Date.now() - sent > 200) { sent = Date.now(); line({ loaded, total }); }
        },
      });
      line({ loaded: job.loaded, total: job.total });
      line({ done: true, downloaded: result.downloaded, precisions: await status(root) });
    } catch (error) {
      if (!controller.signal.aborted) line({ error: String(error.message ?? error), code: error.code ?? 'download_failed' });
    } finally {
      job = null;
      res.end();
    }
  };
}
