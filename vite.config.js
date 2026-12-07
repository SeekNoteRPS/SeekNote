import react from '@vitejs/plugin-react';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { docMiddleware } from './scripts/doc-service.mjs';
import { createModelService } from './scripts/model-service.mjs';

const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
const MODEL_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), 'model');
const PUBLIC_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), 'public');
const TYPES = { '.json': 'application/json', '.onnx': 'application/octet-stream', '.model': 'application/octet-stream', '.wasm': 'application/wasm', '.mjs': 'text/javascript', '.js': 'text/javascript' };

// Serves ./model at /models/ for dev and preview without copying ~800 MB into dist.
// The browser downloads once into Cache Storage; Content-Length enables real progress.
function serveModels() {
  const handler = (req, res, next) => {
    const prefix = ['/models/', '/runtime/', '/extensions/'].find((p) => req.url?.startsWith(p));
    if (!prefix || !['GET', 'HEAD'].includes(req.method)) return next();
    const root = prefix === '/models/' ? MODEL_ROOT : resolve(PUBLIC_ROOT, prefix.slice(1));
    let relative;
    try { relative = decodeURIComponent(req.url.slice(prefix.length).split('?')[0]); }
    catch { res.statusCode = 400; return res.end(); }
    const file = normalize(join(root, relative));
    if (!file.startsWith(root + sep)) { res.statusCode = 403; return res.end(); }
    let stats;
    try { stats = statSync(file); } catch { stats = null; }
    if (!stats?.isFile()) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.setHeader('Content-Length', String(stats.size));
    // Revalidated on every load (no-cache) but answered with 304 while the file is unchanged,
    // so the browser reuses its cached copy instead of receiving ~600 MB again.
    const etag = `"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`;
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', etag);
    for (const [name, value] of Object.entries(ISOLATION)) res.setHeader(name, value);
    if (req.headers['if-none-match'] === etag) { res.statusCode = 304; res.removeHeader('Content-Length'); return res.end(); }
    if (req.method === 'HEAD') return res.end();
    // Large reads: the default 64 KB chunks make a 600 MB weight file take many seconds here.
    createReadStream(file, { highWaterMark: 4 * 1024 * 1024 }).on('error', () => res.destroy()).pipe(res);
  };
  return {
    name: 'seeknote-serve-models',
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}

export default defineConfig({
  // The engine worker imports the parsers and transformers.js; ES output keeps code splitting.
  worker: { format: 'es' },
  // sqlite-wasm locates its .wasm next to its module; pre-bundling would break that path.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  // Cross-origin isolation enables SharedArrayBuffer: multi-threaded WASM inference. Every asset
  // is same-origin, so require-corp blocks nothing.
  server: { headers: ISOLATION },
  preview: { headers: ISOLATION },
  plugins: [
    react(), serveModels(),
    { name: 'local-doc-parser', configureServer(server) { server.middlewares.use(docMiddleware); }, configurePreviewServer(server) { server.middlewares.use(docMiddleware); } },
    // Download / remove the model weights in ./model from the page (scripts/model-service.mjs).
    { name: 'local-model-files', configureServer(server) { server.middlewares.use(createModelService({ root: MODEL_ROOT })); }, configurePreviewServer(server) { server.middlewares.use(createModelService({ root: MODEL_ROOT })); } },
  ],
});
