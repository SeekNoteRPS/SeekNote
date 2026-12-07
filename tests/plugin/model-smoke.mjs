import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadPlugin } from './plugin-root.mjs';

const { openDocumentIndex } = await loadPlugin('index.js');

const fixture = (name) => readFile(new URL('./fixtures/' + name, import.meta.url));

test('Standalone GTE imports seven formats and finds a PDF citation after reopening the index', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'seeknote-model-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const databasePath = join(directory, 'index.sqlite');
  const files = ['sample.txt', 'sample.md', 'two-pages.pdf', 'legacy.doc', 'budget.docx', 'slides.pptx', 'metrics.xlsx'];
  const spaceId = 'acceptance';
  const documents = new Map();
  const index = await openDocumentIndex({ databasePath });
  try {
    for (const fileName of files) {
      let lastBatch;
      const document = await index.importDocument({
        spaceId, fileName, bytes: await fixture(fileName),
        onProgress: (event) => { if (event.stage === 'embedding') lastBatch = event; },
      });
      assert.ok(document.chunks > 0, fileName);
      assert.equal(lastBatch.chunksDone, document.chunks);
      assert.equal(document.duplicate, false);
      documents.set(fileName, document.documentId);
    }
    const pdf = await fixture('two-pages.pdf');
    const duplicate = await index.importDocument({ spaceId, fileName: 'renamed.pdf', bytes: pdf });
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.documentId, documents.get('two-pages.pdf'));
    const other = await index.importDocument({ spaceId: 'different', fileName: 'two-pages.pdf', bytes: pdf });
    assert.notEqual(other.documentId, duplicate.documentId);
  } finally {
    await index.close();
  }

  const reopened = await openDocumentIndex({ databasePath });
  try {
    const query = 'lunar archive access code ORBIT-729';
    const hits = await reopened.searchDocuments({ spaceId, query });
    assert.ok(hits.some((hit) => hit.documentId === documents.get('two-pages.pdf')
      && hit.source.page === 2 && hit.snippet.includes('ORBIT-729')));
    assert.ok(hits.every((hit) => [...documents.values()].includes(hit.documentId)));
    assert.deepEqual(await reopened.searchDocuments({ spaceId: 'empty', query }), []);
    const pdfId = documents.get('two-pages.pdf');
    assert.equal((await reopened.removeDocument({ spaceId: 'different', documentId: pdfId })).deleted, false);
    assert.equal((await reopened.removeDocument({ spaceId, documentId: pdfId })).deleted, true);
    assert.ok((await reopened.searchDocuments({ spaceId, query })).every((hit) => hit.documentId !== pdfId));
    assert.ok((await reopened.searchDocuments({ spaceId: 'different', query })).some((hit) => hit.source.page === 2));

  } finally {
    await reopened.close();
  }
});
