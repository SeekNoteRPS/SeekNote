import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { openDocumentIndex } from './index.js';

const [databasePath, filePath, query] = process.argv.slice(2);
if (!databasePath || !filePath || !query) {
  console.error('Usage: node example.mjs <sqlite-path> <file> <query>');
  process.exitCode = 1;
} else {
  const index = await openDocumentIndex({ databasePath });
  try {
    const spaceId = 'local-demo';
    const document = await index.importDocument({
      spaceId, fileName: basename(filePath), bytes: await readFile(filePath),
      onProgress: (event) => console.error(event),
    });
    const hits = await index.searchDocuments({ spaceId, query });
    console.log(JSON.stringify({ document, hits }, null, 2));
  } finally {
    await index.close();
  }
}
