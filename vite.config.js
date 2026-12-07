import react from '@vitejs/plugin-react';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { docMiddleware } from './scripts/doc-service.mjs';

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
    res.setHeader('Cache-Control', 'no-cache');
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  };
  return {
    name: 'seeknote-serve-models',
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}

export default defineConfig({
  plugins: [react(), serveModels(), { name: 'local-doc-parser', configureServer(server) { server.middlewares.use(docMiddleware); }, configurePreviewServer(server) { server.middlewares.use(docMiddleware); } }],
});
