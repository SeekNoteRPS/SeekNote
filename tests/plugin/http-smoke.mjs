import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { loadPlugin, pluginRequire } from './plugin-root.mjs';

const { Client } = pluginRequire('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = pluginRequire('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { exportJWK, generateKeyPair, SignJWT } = pluginRequire('jose');
const { createAttachmentFetcher } = await loadPlugin('src/attachments.js');
const { configureHttp } = await loadPlugin('src/http-auth.js');
const { createHttpHandler } = await loadPlugin('src/http-service.js');
const { openRuntime } = await loadPlugin('src/runtime.js');
const { openUploadStore } = await loadPlugin('src/upload-store.js');
const { default: vscodeUploader } = await loadPlugin('clients/vscode/upload.cjs');

async function listen(server) {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}
const stop = (server) => new Promise((resolve) => server.close(resolve));

async function connect(url, token) {
  const client = new Client({ name: 'seeknote-http-smoke', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', url), {
    requestInit: { headers: { authorization: 'Bearer ' + token } },
  }));
  return client;
}

async function call(client, name, args, metadata, options) {
  const result = await client.callTool({ name, arguments: args, _meta: metadata }, undefined, options);
  assert.equal(Boolean(result.isError), false, JSON.stringify(result));
  assert.deepEqual(result.structuredContent, JSON.parse(result.content[0].text));
  return result.structuredContent;
}

async function awaitJob(client, jobId) {
  const until = Date.now() + 35000;
  do {
    const job = await call(client, 'get_import_status', { jobId });
    if (['completed', 'partial', 'failed'].includes(job.status)) return job;
    await delay(40);
  } while (Date.now() < until);
  assert.fail('Import did not reach a terminal stage');
}

test('Authenticated Streamable HTTP supports multipart uploads, file references and authorized retrieval', { timeout: 80000 }, async (t) => {
  const data = await mkdtemp(join(tmpdir(), 'seeknote-http-smoke-'));
  t.after(() => rm(data, { recursive: true, force: true }));
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = { ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const authorizationServer = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ keys: [key] }));
  });
  const issuer = await listen(authorizationServer);
  const resourceUrl = 'https://seeknote.example.com/mcp';
  const config = configureHttp({
    resourceUrl, issuer, jwksUrl: issuer + '/jwks', subjects: {
      alice: { spaceId: 'shared' }, bob: { spaceId: 'private', spaces: ['shared'] },
      charlie: { spaceId: 'isolated' },
    }, fileHosts: ['files.example.com'],
  });
  const token = (subject, audience = resourceUrl, scope = 'seeknote:use', expiry = '5m') =>
    new SignJWT({ scope }).setProtectedHeader({ alg: 'RS256', kid: key.kid })
      .setIssuer(issuer).setAudience(audience).setSubject(subject).setExpirationTime(expiry).sign(privateKey);
  const aliceToken = await token('alice');
  const bobToken = await token('bob');
  const charlieToken = await token('charlie');
  const pdf = await readFile(new URL('./fixtures/two-pages.pdf', import.meta.url));
  const docx = await readFile(new URL('./fixtures/budget.docx', import.meta.url));
  let now = Date.now();
  let fetched = 0;
  let network;
  let runtime;
  let uploads;
  const clients = [];
  try {
    runtime = await openRuntime(data);
    uploads = openUploadStore(join(data, 'uploads.sqlite'), { now: () => now });
    const fetchFile = createAttachmentFetcher(config.fileHosts, {
      resolveAddresses: async () => [{ address: '93.184.216.34', family: 4 }],
      get(url, options, onResponse) {
        const request = new EventEmitter();
        request.end = () => {
          options.lookup(url.hostname, { all: false }, (_error, address) => assert.equal(address, '93.184.216.34'));
          fetched++;
          const redirect = url.pathname === '/redirect';
          onResponse(Object.assign(Readable.from([pdf]), {
            statusCode: redirect ? 302 : 200, headers: redirect
              ? { location: 'https://files.example.com/file' }
              : { 'content-type': 'application/octet-stream' },
          }));
        };
        return request;
      },
    });
    network = createServer(createHttpHandler({ runtime, uploads, config, fetchFile }));
    const url = await listen(network);
    const noToken = await fetch(url + '/mcp');
    assert.equal(noToken.status, 401);
    assert.match(noToken.headers.get('www-authenticate'), /oauth-protected-resource\/mcp/);
    const metadata = await (await fetch(url + '/.well-known/oauth-protected-resource/mcp')).json();
    assert.equal(metadata.resource, resourceUrl);
    assert.deepEqual(metadata.authorization_servers, [issuer]);
    const invalidOrigin = await fetch(url + '/mcp', { headers: { origin: 'https://unrelated.example' } });
    assert.equal(invalidOrigin.status, 403);
    for (const invalid of [await token('alice', 'https://elsewhere.example/mcp'), await token('alice', resourceUrl, 'seeknote:use', '-1s')]) {
      assert.equal((await fetch(url + '/mcp', { headers: { authorization: 'Bearer ' + invalid } })).status, 401);
    }
    for (const denied of [await token('alice', resourceUrl, 'other:scope'), await token('unassigned')]) {
      assert.equal((await fetch(url + '/mcp', { headers: { authorization: 'Bearer ' + denied } })).status, 403);
    }

    const alice = await connect(url, aliceToken); clients.push(alice);
    const bob = await connect(url, bobToken); clients.push(bob);
    const charlie = await connect(url, charlieToken); clients.push(charlie);
    const { tools } = await alice.listTools();
    assert.equal(tools.length, 3);
    const importTool = tools.find(({ name }) => name === 'import_documents');
    assert.deepEqual(importTool._meta['openai/fileParams'], ['files']);
    assert.ok(importTool.inputSchema.properties.uploadIds);
    assert.ok(tools.every(({ _meta }) => _meta.securitySchemes[0].scopes.includes('seeknote:use')));
    assert.equal(importTool.inputSchema.properties.localFiles, undefined);

    // Alice follows the VS Code upload and Copilot import route.
    const staged = await vscodeUploader.uploadDocuments({
      mcpUrl: url + '/mcp', token: aliceToken, spaceId: 'shared',
      files: [
        { fileName: '预算.docx', bytes: docx },
        { fileName: 'unsupported.xls', bytes: new Uint8Array([0]) },
      ],
    });
    assert.equal(staged.files[0].fileName, '预算.docx');
    assert.equal(staged.files[1].error.code, 'unsupported_format');
    const uploadId = staged.files[0].uploadId;
    const submission = { ...staged.importArguments, idempotencyKey: 'same-key' };
    const imported = await call(alice, 'import_documents', submission);
    const aliceJob = await awaitJob(alice, imported.jobId);
    assert.equal(aliceJob.status, 'completed');
    assert.equal((await call(alice, 'import_documents', submission)).jobId, imported.jobId);

    const otherFile = await call(bob, 'import_documents', { ...submission, spaceId: 'shared' });
    assert.equal(otherFile.status, 'failed');
    assert.equal(otherFile.files[0].error.code, 'upload_expired');
    const hidden = await bob.callTool({ name: 'get_import_status', arguments: { jobId: imported.jobId } });
    assert.equal(JSON.parse(hidden.content[0].text).error.code, 'job_not_found');

    const query = 'Orion spectrometer 73921 credits';
    const progress = [];
    const { hits } = await call(bob, 'search_documents', { query, spaceId: 'shared' }, { 'openai/locale': 'zh-CN' }, {
      onprogress: (event) => progress.push(event),
    });
    assert.deepEqual(progress.map((event) => event.progress), [1, 2]);
    assert.match(progress[1].message, /正在加载本地重排模型/);
    assert.ok(hits.some((hit) => hit.documentId === aliceJob.files[0].documentId && hit.source.table === 1
      && hit.source.rows?.[0] <= 2 && hit.source.rows?.[1] >= 2 && hit.snippet.includes('73921')), JSON.stringify(hits));
    const empty = await call(charlie, 'search_documents', { query, locale: 'zh-CN' });
    assert.deepEqual(empty.hits, []);
    assert.match(empty.message, /未找到匹配片段/);
    const foreign = await charlie.callTool({ name: 'search_documents', arguments: { query, spaceId: 'shared' } });
    assert.equal(JSON.parse(foreign.content[0].text).error.code, 'access_denied');

    // Bob follows the ChatGPT file-reference route with a simulated download.
    const attached = await call(bob, 'import_documents', {
      spaceId: 'shared',
      files: [
        { file_id: '1', download_url: 'https://files.example.com/file' },
        { file_id: '2', download_url: 'https://files.example.com/redirect', file_name: 'redirect.pdf' },
        { file_id: '3', download_url: 'https://unrelated.example/file', file_name: 'unknown.pdf' },
      ],
    });
    const bobJob = await awaitJob(bob, attached.jobId);
    assert.equal(bobJob.status, 'partial');
    assert.equal(bobJob.files[0].fileName, 'attachment-1.pdf');
    assert.equal(bobJob.files[1].error.code, 'source_unavailable');
    assert.equal(bobJob.files[2].error.code, 'access_denied');
    assert.equal(fetched, 2);
    const reverse = await call(alice, 'search_documents', {
      query: 'lunar archive access code ORBIT-729', spaceId: 'shared',
    });
    assert.ok(reverse.hits.some((hit) => hit.documentId === bobJob.files[0].documentId
      && hit.source.page === 2 && hit.snippet.includes('ORBIT-729')));

    now += 16 * 60 * 1000;
    assert.equal((await call(alice, 'import_documents', submission)).jobId, imported.jobId);
    const expired = await call(alice, 'import_documents', { uploadIds: [uploadId] });
    assert.equal(expired.files[0].error.code, 'upload_expired');
  } finally {
    await Promise.allSettled(clients.map((client) => client.close()));
    if (network) await stop(network);
    uploads?.close();
    await runtime?.close();
    await stop(authorizationServer);
  }
});
