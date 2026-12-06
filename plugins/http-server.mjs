import { createServer } from 'node:http';
import { resolve, join } from 'node:path';
import { loadHttpConfig } from './src/http-auth.js';
import { createHttpHandler } from './src/http-service.js';
import { openRuntime } from './src/runtime.js';
import { openUploadStore } from './src/upload-store.js';

const directory = resolve(process.env.SEEKNOTE_DATA_DIR || '.seeknote-data');
const host = process.env.SEEKNOTE_HTTP_HOST || '127.0.0.1';
const port = Number(process.env.SEEKNOTE_HTTP_PORT || 3071);
let runtime;
let uploads;
let server;
let closing;

function close() {
  closing ??= (async () => {
    if (server?.listening) await new Promise((done) => server.close(done));
    try { uploads?.close(); } finally { await runtime?.close(); }
  })();
  return closing;
}

function shutdown() {
  close().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

try {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid HTTP port');
  const config = await loadHttpConfig(process.env.SEEKNOTE_HTTP_CONFIG);
  runtime = await openRuntime(directory);
  uploads = openUploadStore(join(directory, 'uploads.sqlite'));
  server = createServer({ requestTimeout: 30000, headersTimeout: 15000 }, createHttpHandler({ runtime, uploads, config }));
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      done();
    });
  });
  console.error('SeekNote MCP HTTP listening on ' + host + ':' + port);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
  shutdown();
}
