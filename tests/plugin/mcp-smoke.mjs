import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { pluginFile, pluginRequire } from './plugin-root.mjs';

const { Client } = pluginRequire('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = pluginRequire('@modelcontextprotocol/sdk/client/stdio.js');

const entry = fileURLToPath(pluginFile('server.mjs'));
const fixture = (name) => new URL('./fixtures/' + name, import.meta.url);
const terminal = ['completed', 'partial', 'failed'];

async function connect(data, inbox, space = 'local-test') {
  const client = new Client({ name: 'seeknote-smoke', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [entry], stderr: 'pipe',
    env: Object.fromEntries(Object.entries({
      SEEKNOTE_DATA_DIR: data, SEEKNOTE_INBOX_DIR: inbox, SEEKNOTE_SPACE_ID: space,
      SEEKNOTE_MODEL_DIR: process.env.SEEKNOTE_MODEL_DIR,
    }).filter(([, value]) => value !== undefined)),
  });
  try { await client.connect(transport); }
  catch (error) { await client.close(); throw error; }
  return client;
}

async function call(client, name, args, metadata, options) {
  const result = await client.callTool({ name, arguments: args, _meta: metadata }, undefined, options);
  assert.equal(Boolean(result.isError), false, JSON.stringify(result));
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  return result.structuredContent;
}

test('stdio client discovers the three tools and imports, polls and retrieves through MCP', { timeout: 65000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'seeknote-mcp-client-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const inbox = join(root, 'inbox');
  const data = join(root, 'data');
  await mkdir(inbox);
  await copyFile(fixture('two-pages.pdf'), join(inbox, 'two-pages.pdf'));
  await writeFile(join(inbox, 'bad.pdf'), 'corrupt document');
  const client = await connect(data, inbox);
  let final;
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(({ name }) => name).sort(), ['get_import_status', 'import_documents', 'search_documents']);
    assert.ok(tools.every(({ inputSchema, outputSchema }) => inputSchema && outputSchema));
    assert.ok(tools.every(({ _meta }) => _meta['openai/toolInvocation/invoking']));
    const lockAttempt = await connect(data, inbox).then(async (other) => {
      await other.close();
      return true;
    }, () => false);
    assert.equal(lockAttempt, false);

    const args = { localFiles: ['two-pages.pdf', 'bad.pdf', 'old.xls', '../outside.txt'], idempotencyKey: 'test-batch' };
    const job = await call(client, 'import_documents', args);
    assert.equal(job.status, 'running');
    assert.equal(job.files[0].stage, 'queued');
    assert.equal((await call(client, 'import_documents', args)).jobId, job.jobId);
    const conflict = await client.callTool({ name: 'import_documents', arguments: { ...args, localFiles: ['bad.pdf'] } });
    assert.equal(conflict.isError, true);
    assert.equal(JSON.parse(conflict.content[0].text).error.code, 'idempotency_conflict');

    const until = Date.now() + 45000;
    do {
      final = await call(client, 'get_import_status', { jobId: job.jobId });
      if (terminal.includes(final.status)) break;
      await delay(40);
    } while (Date.now() < until);
    assert.equal(final.status, 'partial');
    const [ready, invalid, unsupported, outside] = final.files;
    assert.equal(ready.stage, 'ready');
    assert.equal(ready.progress.chunksDone, ready.chunks);
    assert.equal(invalid.error.code, 'invalid_document');
    assert.equal(unsupported.error.code, 'unsupported_format');
    assert.equal(outside.error.code, 'access_denied');
    assert.match(final.message, /1 indexed, 0 already indexed, 3 failed/);
    const translated = await call(client, 'get_import_status', { jobId: job.jobId }, { 'openai/locale': 'zh-Hans' });
    assert.equal(translated.status, final.status);
    assert.match(translated.message, /1 份新入库/);
    assert.equal(translated.files[1].error.code, invalid.error.code);
    assert.match(translated.files[1].message, /无法读取文档/);
    const override = await call(client, 'get_import_status', { jobId: job.jobId, locale: 'en' }, { 'openai/locale': 'zh-Hans' });
    assert.deepEqual(override, final);
    const duplicate = await call(client, 'import_documents', { localFiles: ['two-pages.pdf'] });
    const duplicateUntil = Date.now() + 4000;
    let duplicateStatus;
    do {
      duplicateStatus = await call(client, 'get_import_status', { jobId: duplicate.jobId });
      if (terminal.includes(duplicateStatus.status)) break;
      await delay(25);
    } while (Date.now() < duplicateUntil);
    assert.equal(duplicateStatus.files[0].duplicate, true);
    assert.match(duplicateStatus.message, /0 indexed, 1 already indexed/);

    const query = 'What is the lunar archive access code?';
    const progress = [];
    const { hits } = await call(client, 'search_documents', { query }, undefined, { onprogress: (event) => progress.push(event) });
    assert.deepEqual(progress.map((event) => event.progress), [1, 2]);
    assert.match(progress[1].message, /Loading the local reranking model/);
    assert.ok(hits.some((hit) => hit.documentId === ready.documentId && hit.source.page === 2 && hit.snippet.includes('ORBIT-729')));
    const denied = await client.callTool({ name: 'search_documents', arguments: { query, spaceId: 'another' } });
    assert.equal(JSON.parse(denied.content[0].text).error.code, 'access_denied');
  } finally { await client.close(); }

  const reopened = await connect(data, inbox);
  try {
    assert.deepEqual(await call(reopened, 'get_import_status', { jobId: final.jobId }), final);
  } finally { await reopened.close(); }
  const otherSpace = await connect(data, inbox, 'another');
  try {
    const denied = await otherSpace.callTool({ name: 'get_import_status', arguments: { jobId: final.jobId } });
    assert.equal(JSON.parse(denied.content[0].text).error.code, 'job_not_found');
    const empty = await call(otherSpace, 'search_documents', { query: 'ORBIT-729' });
    assert.deepEqual(empty.hits, []);
    assert.match(empty.message, /No matching passages/);
  } finally { await otherSpace.close(); }
});
