import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPlugin } from './plugin-root.mjs';

const { default: uploader } = await loadPlugin('clients/vscode/upload.cjs');

test('VS Code uploader limits saved tokens to HTTPS MCP or loopback', () => {
  assert.equal(uploader.parseEndpoint('https://example.test/mcp').href, 'https://example.test/mcp');
  assert.equal(uploader.parseEndpoint('http://127.0.0.1:3071/mcp').pathname, '/mcp');
  assert.throws(() => uploader.parseEndpoint('http://example.test/mcp'));
  assert.throws(() => uploader.parseEndpoint('https://user:secret@example.test/mcp'));
  assert.throws(() => uploader.parseEndpoint('https://example.test/redirect?to=local'));
  assert.equal(uploader.normalizeToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.throws(() => uploader.normalizeToken('abc.def.ghi\nAuthorization: injected'));
});

test('VS Code selection rejects oversized files before reading and retains valid peers', async () => {
  const read = [];
  const result = await uploader.collectFiles(['good.pdf', 'large.docx'], {
    nameOf: (name) => name,
    stat: async (name) => name === 'good.pdf' ? 4 : 25 * 1024 ** 2,
    read: async (name) => { read.push(name); return new Uint8Array(4); },
  });
  assert.deepEqual(read, ['good.pdf']);
  assert.equal(result.files[0].fileName, 'good.pdf');
  assert.equal(result.rejected[0].fileName, 'large.docx');
});
