import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { openDocumentIndex } from '../index.js';
import { modelConfig } from '../src/config/model.js';

const index = await openDocumentIndex({ databasePath: ':memory:' });
try {
  assert.deepEqual(index.extensionFailures, []);
  assert.ok(index.formats().some(({ id }) => id === 'markdown'));
  if (process.env.SEEKNOTE_MODEL_DIR) {
    const directory = resolve(process.env.SEEKNOTE_MODEL_DIR);
    const models = [modelConfig.embedding, modelConfig.reranker];
    for (const { id } of models) {
      for (const file of ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_int8.onnx']) {
        await access(join(directory, id, file));
      }
    }
    console.log('Local GTE model files found');
  }
  console.log('SeekNote plugin core, SQLite FTS5 and Connector manifest available');
} finally {
  await index.close();
}
