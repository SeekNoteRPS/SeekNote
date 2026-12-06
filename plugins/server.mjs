import { Console } from 'node:console';
import { mkdir, realpath } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './src/mcp-tools.js';
import { openRuntime } from './src/runtime.js';

globalThis.console = new Console({ stdout: process.stderr, stderr: process.stderr });

const dataDirectory = resolve(process.env.SEEKNOTE_DATA_DIR || '.seeknote-data');
const inbox = resolve(process.env.SEEKNOTE_INBOX_DIR || join(dataDirectory, 'inbox'));
const spaceId = process.env.SEEKNOTE_SPACE_ID || 'local';
let runtime;
let server;
let closing;

function shutdown() {
  closing ??= (async () => {
    try { await server?.close(); }
    finally { await runtime?.close(); }
  })().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

try {
  if (!spaceId.trim() || spaceId.length > 128 || /[\r\n\0]/u.test(spaceId)) {
    throw new Error('Invalid SEEKNOTE_SPACE_ID');
  }
  await mkdir(inbox, { recursive: true });
  runtime = await openRuntime(dataDirectory);
  server = createMcpServer({ ...runtime, inboxDirectory: await realpath(inbox), spaceId });
  process.stdin.once('end', shutdown);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  await server.connect(new StdioServerTransport());
} catch (error) {
  console.error(error);
  process.exitCode = 1;
  shutdown();
}
