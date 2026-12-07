import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { loadPlugin } from './plugin-root.mjs';

const { createAttachmentFetcher, loadAttachments } = await loadPlugin('src/attachments.js');

test('Attachment fetcher rejects unconfigured hosts and non-public DNS addresses', async () => {
  const fetch = createAttachmentFetcher(['files.example.com'], {
    resolveAddresses: async () => [{ address: '192.168.1.10', family: 4 }],
    get: () => assert.fail('Network request must not run'),
  });
  await assert.rejects(fetch('https://files.example.com/example'), { code: 'access_denied' });
  await assert.rejects(fetch('https://unconfigured.example/example'), { code: 'access_denied' });
  await assert.rejects(fetch('http://files.example.com/example'), { code: 'access_denied' });
});

test('Attachments without names or MIME hints can be dispatched by PDF and Office content', async () => {
  const names = ['two-pages.pdf', 'legacy.doc', 'budget.docx', 'slides.pptx', 'metrics.xlsx'];
  const bytes = await Promise.all(names.map((name) => readFile(new URL('./fixtures/' + name, import.meta.url))));
  const formats = names.map((name) => ({ extensions: [name.slice(name.lastIndexOf('.'))], maxBytes: 20 * 1024 ** 2 }));
  const files = names.map((_, index) => ({ file_id: String(index), download_url: String(index) }));
  const result = await loadAttachments(files, formats, async (id) => Object.assign(Readable.from([bytes[Number(id)]]), {
    statusCode: 200, headers: { 'content-type': 'application/octet-stream' },
  }));
  assert.deepEqual(result.map(({ fileName }) => fileName), [
    'attachment-1.pdf', 'attachment-2.doc', 'attachment-3.docx', 'attachment-4.pptx', 'attachment-5.xlsx',
  ]);
  assert.ok(result.every(({ bytes, error }) => bytes && !error));
});

test('Attachments without filenames recognize the Notebook MIME type', async () => {
  const bytes = Buffer.from('{"nbformat":4,"cells":[]}');
  const [file] = await loadAttachments(
    [{ file_id: 'notebook', download_url: 'notebook', mime_type: 'application/x-ipynb+json' }],
    [{ extensions: ['.ipynb'], maxBytes: 20 * 1024 ** 2 }],
    async () => Object.assign(Readable.from([bytes]), {
      statusCode: 200, headers: { 'content-type': 'application/octet-stream' },
    }),
  );
  assert.deepEqual(file, { fileName: 'attachment-1.ipynb', bytes });
});
