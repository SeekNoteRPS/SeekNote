import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const manifest = JSON.parse(await readFile(new URL('../MODEL-ASSETS.json', import.meta.url), 'utf8'));
const directory = process.env.SEEKNOTE_MODEL_DIR || fileURLToPath(new URL('../model/', import.meta.url));

for (const model of manifest.models) {
  for (const { path, bytes, sha256 } of model.files) {
    const file = join(directory, model.directory, path);
    if ((await stat(file)).size !== bytes) throw new Error('Model file size mismatch: ' + file);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest('hex') !== sha256) throw new Error('Model SHA-256 mismatch: ' + file);
  }
  console.log('Verified ' + model.directory + ' (' + model.role + ')');
}
