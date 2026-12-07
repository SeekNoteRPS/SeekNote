import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDocMiddleware } from './index.mjs';
const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const port = Number(process.env.PORT ?? 5180);
const parse = createDocMiddleware();
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.css': 'text/css', '.svg': 'image/svg+xml' };
createServer((req, res) => parse(req, res, () => {
  if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405);res.end();return; }
  let name;try { name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400);res.end();return; }
  const file = resolve(root, '.' + (name === '/' ? '/example.html' : name));
  if (!file.startsWith(root + sep)) { res.writeHead(403);res.end();return; }
  let stat;try { stat = statSync(file); } catch { /* real 404 */ }
  if (!stat?.isFile()) { res.writeHead(404);res.end('Not found');return; }
  res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Content-Length': stat.size, 'X-Content-Type-Options': 'nosniff' });
  if (req.method === 'HEAD') return res.end();createReadStream(file).on('error', () => res.destroy()).pipe(res);
})).listen(port, '127.0.0.1', () => console.log(`SeekNote plugin demo: http://127.0.0.1:${port}`));
