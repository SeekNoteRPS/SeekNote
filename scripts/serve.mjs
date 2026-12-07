import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { docMiddleware } from './doc-service.mjs';
import { createModelService } from './model-service.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const port = Number(process.env.PORT ?? 5173);
// Model weights (<release>/models): downloaded and removed from the page.
const models = createModelService({ root: resolve(root, 'models') });
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
createServer((req, res) => {
  if (req.url?.split('?')[0] === '/api/parse-doc') return docMiddleware(req, res);
  if (req.url?.startsWith('/api/models')) return models(req, res, () => { res.writeHead(404); res.end(); });
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
  let name;
  try { name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); res.end(); return; }
  const file = resolve(root, '.' + (name === '/' ? '/index.html' : name));
  if (!file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
  let stat;
  try { stat = statSync(file); } catch { /* return a real 404, especially for model assets */ }
  if (!stat?.isFile()) { res.writeHead(404); res.end('Not found'); return; }
  // Revalidated each load, 304 while unchanged: the browser reuses its copy of the weights.
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }); res.end(); return; }
  res.writeHead(200, { ETag: etag, 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Length': stat.size, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' });
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(file, { highWaterMark: 4 * 1024 * 1024 }).on('error', () => res.destroy()).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`SeekNote: http://127.0.0.1:${port}/ (Ctrl+C to stop)`)).on('error', (error) => { console.error(error.message); process.exitCode = 1; });
