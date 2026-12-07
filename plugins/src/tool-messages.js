import { localizeError } from './task-errors.js';

const messages = {
  en: {
    queued: 'Waiting to be processed.',
    parsing: 'Parsing document.',
    pages: (page, pages) => `Parsing page ${page} of ${pages}.`,
    loading: 'Loading the local embedding model. Processing will continue when it is ready.',
    embedding: 'Generating embeddings.',
    chunks: (done, total) => `Generated embeddings for ${done} of ${total} chunks.`,
    indexing: 'Writing the document to the knowledge base.',
    ready: 'Indexed and available for search.',
    duplicate: 'Already indexed and available for search.',
    submitted: 'Import queued. Use the task ID to check its progress.',
    running: 'Import is in progress. Use the task ID to check for updates.',
    completed: 'Import finished.',
    partial: 'Import finished with some failures. See the affected files for next steps.',
    failed: 'Import failed. See the affected files for next steps.',
    summary: (added, existing, failed, pending) => `${added} indexed, ${existing} already indexed, ${failed} failed, ${pending} pending.`,
    searching: 'Searching the knowledge base.',
    loading_reranker: 'Loading the local reranking model.',
    hits: 'Search completed. Use the returned excerpts and sources.',
    noHits: 'No matching passages were found in the indexed documents.',
  },
  zh: {
    queued: '等待处理。',
    parsing: '正在解析文档。',
    pages: (page, pages) => `正在解析第 ${page} 页，共 ${pages} 页。`,
    loading: '正在加载本地向量模型，就绪后会继续处理。',
    embedding: '正在生成向量。',
    chunks: (done, total) => `已为 ${done}/${total} 个片段生成向量。`,
    indexing: '正在将文档写入知识库。',
    ready: '已入库，可以检索。',
    duplicate: '文档已存在，可以检索。',
    submitted: '已提交导入任务，可用任务 ID 查询进度。',
    running: '正在导入，可用任务 ID 查看最新进度。',
    completed: '导入完成。',
    partial: '部分文件导入失败，请查看对应文件的提示。',
    failed: '导入失败，请查看对应文件的提示。',
    summary: (added, existing, failed, pending) => `${added} 份新入库，${existing} 份已存在，${failed} 份失败，${pending} 份待完成。`,
    searching: '正在检索知识库。',
    loading_reranker: '正在加载本地重排模型。',
    hits: '检索完成，可查看命中的片段及来源。',
    noHits: '已入库的文档中未找到匹配片段。',
  },
};

export function toolLanguage(locale, metadata) {
  const requested = locale ?? metadata?.['openai/locale'] ?? metadata?.['webplus/i18n'];
  return typeof requested === 'string' && /^zh(?:-|$)/i.test(requested) ? 'zh' : 'en';
}

function fileMessage(file, text) {
  const { stage, progress, duplicate, error } = file;
  if (stage === 'failed') return error?.message ?? text.failed;
  if (stage === 'ready') return duplicate ? text.duplicate : text.ready;
  if (stage === 'loading_model') return text.loading;
  if (stage === 'parsing' && progress?.page != null && progress?.pages != null) return text.pages(progress.page, progress.pages);
  if (stage === 'embedding' && progress?.chunksDone != null && progress?.chunksTotal != null) {
    return text.chunks(progress.chunksDone, progress.chunksTotal);
  }
  return text[stage];
}

export function describeImport(job, language) {
  const text = messages[language];
  const files = job.files.map((item) => {
    const file = item.error ? { ...item, error: localizeError(item.error, language) } : item;
    return { ...file, message: fileMessage(file, text) };
  });
  const ready = files.filter(({ stage }) => stage === 'ready');
  const existing = ready.filter(({ duplicate }) => duplicate).length;
  const failed = files.filter(({ stage }) => stage === 'failed').length;
  const summary = text.summary(ready.length - existing, existing, failed, files.length - ready.length - failed);
  const status = job.status === 'queued' ? text.submitted : text[job.status];
  return { ...job, files, message: `${status} ${summary}` };
}

export function describeSearch(event, language) {
  return messages[language][event === 'loading_embedding' ? 'loading' : event];
}
