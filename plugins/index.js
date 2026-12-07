import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KnowledgeError } from './src/core/contracts.js';
import { splitDocument } from './src/core/document-pipeline.js';
import { FUNNEL, applyRerank, fuseCandidates, weighScores } from './src/core/retrieval.js';
import { modelConfig } from './src/config/model.js';
import { createStore } from './src/services/store.js';
import { createCpuModels } from './src/models.js';
import { loadNodeRegistry } from './src/registry.js';
import { openSqlite } from './src/sqlite.js';

const modelName = modelConfig.embedding.id;
const defaultModels = fileURLToPath(new URL('./model/', import.meta.url));
const defaultManifest = fileURLToPath(new URL('./extensions/extensions.json', import.meta.url));
const { batch, precision } = modelConfig.weights.find((weight) => weight.baseline);

function requireSpace(spaceId) {
  if (typeof spaceId !== 'string' || !spaceId.trim() || /[\r\n\0]/u.test(spaceId)) {
    throw new KnowledgeError('invalid_space', 'A valid knowledge space is required');
  }
}

function validFileName(fileName) {
  return typeof fileName === 'string' && fileName.trim() && !/[\\/\r\n\0]/u.test(fileName);
}

// The caller authenticates the user and supplies the authorized space ID.
export async function openDocumentIndex({
  databasePath, modelDirectory = process.env.SEEKNOTE_MODEL_DIR || defaultModels, manifestPath = defaultManifest,
} = {}) {
  if (!databasePath) throw new TypeError('A databasePath is required');
  if (databasePath !== ':memory:') await mkdir(dirname(resolve(databasePath)), { recursive: true });
  const { registry, failures } = await loadNodeRegistry(manifestPath);
  const db = openSqlite(databasePath);
  let store;
  try {
    store = createStore(db, { model: modelName });
  } catch (error) {
    db.close();
    throw error;
  }
  // stderr: stdout carries MCP messages when this runs inside the stdio server.
  if (store.cleared) console.error(`SeekNote: the index at ${databasePath} used another vector size and was cleared; import the documents again.`);
  const models = createCpuModels(modelDirectory);
  let queue = Promise.resolve();
  let closing;
  const schedule = (work) => {
    if (closing) throw new KnowledgeError('index_closed', 'Document index has been closed');
    const next = queue.then(work);
    queue = next.catch(() => { });
    return next;
  };

  return {
    formats: () => registry.list().map(({ id, extensions, maxBytes }) => ({
      id, extensions: [...extensions], maxBytes: maxBytes ?? registry.limitFor(extensions[0]),
    })),
    extensionFailures: failures,
    // True when an index written with another vector size was dropped on open.
    indexCleared: store.cleared,
    async importDocument({ spaceId, fileName, bytes, onProgress = () => { } }) {
      requireSpace(spaceId);
      if (!validFileName(fileName) || !(bytes instanceof Uint8Array)) {
        throw new KnowledgeError('invalid_file', 'A file name and document bytes are required');
      }
      if (!registry.supports(fileName)) throw new KnowledgeError('unsupported_type', fileName);
      if (bytes.byteLength > registry.limitFor(fileName)) throw new KnowledgeError('file_too_large', fileName);
      const input = new Uint8Array(bytes);
      return schedule(async () => {
        const hash = createHash('sha256').update(input).digest('hex');
        // The underlying SQLite schema uses globally unique document IDs.
        const id = createHash('sha256').update(JSON.stringify([spaceId, hash])).digest('hex');
        const duplicate = store.findDuplicate(spaceId, { id, hash });
        if (duplicate) return { duplicate: true, documentId: duplicate.id, chunks: duplicate.chunks };

        onProgress({ stage: 'parsing' });
        const sections = await registry.extract({
          fileName, bytes: input,
          onProgress: ({ page, pages }) => onProgress({ stage: 'parsing', page, pages }),
        });
        const embedder = await models.getEmbedder(() => onProgress({ stage: 'loading_model' }));
        const { parents, children, meta } = splitDocument(fileName, sections, embedder.countTokens);
        const indexed = [];
        onProgress({ stage: 'embedding', chunksDone: 0, chunksTotal: children.length });
        for (let start = 0; start < children.length; start += batch) {
          const part = children.slice(start, start + batch);
          const vectors = await embedder.encode(part.map((child) => child.indexed));
          indexed.push(...part.map((child, index) => ({ ...child, embedding: vectors[index] })));
          onProgress({ stage: 'embedding', chunksDone: indexed.length, chunksTotal: children.length });
        }
        onProgress({ stage: 'indexing' });
        const { chunks } = store.commitDocument({
          spaceId, precision, parents, children: indexed,
          document: { id, hash, fileName, size: input.byteLength, format: meta.format, meta, addedAt: Date.now() },
        });
        return { duplicate: false, documentId: id, chunks };
      });
    },
    async listDocuments({ spaceId }) {
      requireSpace(spaceId);
      return schedule(() => store.documents(spaceId).map(({ id, fileName, size, format, chunks, addedAt }) => ({
        documentId: id, fileName, size, format, chunks, addedAt,
      })));
    },
    async removeDocument({ spaceId, documentId }) {
      requireSpace(spaceId);
      if (typeof documentId !== 'string' || !documentId.trim()) {
        throw new KnowledgeError('invalid_document', 'A document ID is required');
      }
      return schedule(() => ({ spaceId, documentId, deleted: store.removeDocument(documentId, spaceId) }));
    },
    async searchDocuments({ spaceId, query, topK = FUNNEL.final, onProgress }) {
      requireSpace(spaceId);
      if (typeof query !== 'string' || !query.trim() || query.length > 1000) {
        throw new KnowledgeError('invalid_query', 'Query must have between 1 and 1000 characters');
      }
      if (!Number.isInteger(topK) || topK < 1 || topK > FUNNEL.final) {
        throw new KnowledgeError('invalid_query', 'Invalid result limit');
      }
      return schedule(async () => {
        if (!store.hasDocuments(spaceId)) return [];
        const text = query.replace(/\s+/g, ' ').trim();
        const embedder = await models.getEmbedder(() => onProgress?.('loading_embedding'));
        await onProgress?.('searching');
        const [vector] = await embedder.encode([text]);
        const lexical = store.lexicalSearch(spaceId, text, FUNNEL.lexical);
        const vectors = store.vectorSearch(spaceId, vector, FUNNEL.vector, precision);
        const candidates = fuseCandidates(store, text, vectors, lexical.hits).slice(0, FUNNEL.rerank);
        if (!candidates.length) return [];
        const scores = await models.score(text, candidates.map((candidate) => candidate.indexed),
          () => onProgress?.('loading_reranker'));
        const hits = applyRerank(candidates, weighScores(candidates, scores, text), { limit: topK });
        return hits.slice(0, topK).map((hit) => ({
          documentId: hit.docId, fileName: hit.fileName, snippet: hit.clean,
          sectionPath: hit.sectionPath, source: hit.source ?? { kind: hit.format },
          relevance: hit.relevance,
        }));
      });
    },
    close() {
      closing ??= queue.then(async () => {
        try { await models.close(); } finally { db.close(); }
      });
      return closing;
    },
  };
}
