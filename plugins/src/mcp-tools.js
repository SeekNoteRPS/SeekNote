import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { loadLocalFiles } from './local-files.js';
import { maxFiles } from './file-limits.js';
import { loadAttachments } from './attachments.js';
import { publicError, taskError } from './task-errors.js';
import { describeImport, describeSearch, toolLanguage } from './tool-messages.js';

const errorSchema = z.object({ code: z.string(), message: z.string(), retryable: z.boolean() });
const space = z.string().min(1).max(128).optional();
const locale = z.enum(['en', 'zh-CN']).optional().describe('Response language. Defaults to the client preference, then English.');
const statusSchema = z.object({
  jobId: z.string(),
  spaceId: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'partial', 'failed']),
  message: z.string(),
  files: z.array(z.object({
    itemId: z.string(), fileName: z.string(),
    stage: z.enum(['queued', 'parsing', 'loading_model', 'embedding', 'indexing', 'ready', 'failed']),
    message: z.string(),
    progress: z.object({
      page: z.number().int().optional(), pages: z.number().int().optional(),
      chunksDone: z.number().int().optional(), chunksTotal: z.number().int().optional(),
    }).optional(),
    documentId: z.string().optional(),
    chunks: z.number().int().optional(),
    duplicate: z.boolean().optional(),
    error: errorSchema.optional(),
  })),
});
const hitsSchema = z.object({ message: z.string(), hits: z.array(z.object({
  documentId: z.string(), fileName: z.string(), snippet: z.string(),
  sectionPath: z.array(z.string()), source: z.record(z.string(), z.unknown()), relevance: z.number(),
})) });

function asToolResponse(run, describe = (value) => value) {
  return async (args, context) => {
    const language = toolLanguage(args.locale, context._meta);
    try {
      const structuredContent = describe(await run(args, context, language), language);
      return { structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }] };
    } catch (error) {
      const details = publicError(error, language);
      return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: details }) }] };
    }
  };
}

const idempotencyKey = z.string().min(1).max(128).optional();
const attachment = z.object({
  file_id: z.string().min(1).max(255), download_url: z.string().min(1).max(8192),
  file_name: z.string().max(255).optional(), mime_type: z.string().max(255).optional(),
}).strict();

function invocationMeta(remote, invoking, invoked) {
  return {
    ...(remote && { securitySchemes: [{ type: 'oauth2', scopes: [remote.requiredScope] }] }),
    'openai/toolInvocation/invoking': invoking,
    'openai/toolInvocation/invoked': invoked,
  };
}

function registerImport(server, { index, tasks, inboxDirectory, authorize, remote }) {
  const annotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: Boolean(remote) };
  const meta = invocationMeta(remote, 'Preparing documents for import…', 'Import request processed');
  if (!remote) {
    server.registerTool('import_documents', {
      title: 'Import documents',
      description: 'Queue files from the local import inbox. Show the task message and keep the jobId for progress checks. A queued job is still pending.',
      inputSchema: z.object({
        localFiles: z.array(z.string().min(1).max(255)).min(1).max(maxFiles),
        spaceId: space, idempotencyKey, locale,
      }).strict(),
      outputSchema: statusSchema, annotations,
      _meta: meta,
    }, asToolResponse(async ({ localFiles, spaceId: requestedSpace, idempotencyKey: key }) => {
      const spaceId = authorize(requestedSpace);
      const files = await loadLocalFiles(inboxDirectory, localFiles, index.formats());
      return tasks.submit({ spaceId, files, idempotencyKey: key });
    }, describeImport));
    return;
  }

  const { principal, uploads, fetchFile } = remote;
  server.registerTool('import_documents', {
    title: 'Import documents',
    description: 'Queue user attachments or staged uploads. Choose one input. Show the task message and keep the jobId for progress checks. A queued job is still pending.',
    inputSchema: z.object({
      uploadIds: z.array(z.uuid()).min(1).max(maxFiles).optional(),
      files: z.array(attachment).min(1).max(maxFiles).optional(),
      spaceId: space, idempotencyKey, locale,
    }).strict().refine(({ files, uploadIds }) => Boolean(files) !== Boolean(uploadIds), {
      message: 'Provide either files or uploadIds',
    }),
    outputSchema: statusSchema, annotations,
    _meta: { ...meta, 'openai/fileParams': ['files'] },
  }, asToolResponse(async ({ uploadIds, files, spaceId: requestedSpace, idempotencyKey: key }) => {
    if (Boolean(files) === Boolean(uploadIds)) throw taskError('invalid_request');
    const spaceId = authorize(requestedSpace);
    const requestIdentity = uploadIds ? ['uploads', uploadIds] : ['attachments', files.map(({ file_id }) => file_id)];
    const job = { spaceId, ownerId: principal.ownerId, idempotencyKey: key, requestIdentity };
    if (key) {
      const previous = tasks.replay(job);
      if (previous) return previous;
    }
    const inputs = uploadIds ? uploads.load({ ...job, uploadIds }) : await loadAttachments(files, index.formats(), fetchFile);
    return tasks.submit({ ...job, files: inputs });
  }, describeImport));
}

export function createMcpServer({ index, tasks, inboxDirectory, spaceId, version, remote }) {
  const server = new McpServer({ name: 'seeknote', version });
  const authorize = remote?.authorize ?? ((requested) => {
    if (requested !== undefined && requested !== spaceId) throw taskError('access_denied');
    return spaceId;
  });
  registerImport(server, { index, tasks, inboxDirectory, authorize, remote });

  server.registerTool('get_import_status', {
    title: 'Check import status',
    description: 'Check an import using its jobId. Report the task and per-file messages, including progress, duplicate files, and failures. Only files marked ready are available for search.',
    inputSchema: z.object({ jobId: z.uuid(), locale }).strict(),
    outputSchema: statusSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: invocationMeta(remote, 'Checking import progress…', 'Import status checked'),
  }, asToolResponse(({ jobId }) => remote
    ? tasks.getOwned(jobId, remote.principal.ownerId, remote.principal.allowedSpaces)
    : tasks.get(jobId, spaceId), describeImport));

  server.registerTool('search_documents', {
    title: 'Search documents',
    description: 'Search indexed documents and cite the returned excerpts and sources. If a known import is pending, use its jobId to check progress before searching it again.',
    inputSchema: z.object({
      query: z.string().min(1).max(1000).refine((value) => value.trim().length > 0),
      topK: z.number().int().min(1).max(5).optional(),
      spaceId: space, locale,
    }).strict(),
    outputSchema: hitsSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: invocationMeta(remote, 'Searching indexed documents…', 'Search request processed'),
  }, asToolResponse(async ({ query, topK, spaceId: requestedSpace }, context, language) => {
    const progressToken = context._meta?.progressToken;
    let progress = 0;
    const onProgress = progressToken == null ? undefined : (event) => context.sendNotification({
      method: 'notifications/progress',
      params: { progressToken, progress: ++progress, message: describeSearch(event, language) },
    }).catch(() => { /* Progress is optional; the search result is still returned. */ });
    const hits = await index.searchDocuments({ spaceId: authorize(requestedSpace), query, topK, onProgress });
    return {
      message: describeSearch(hits.length ? 'hits' : 'noHits', language),
      hits: hits.map((hit) => ({ ...hit, sectionPath: hit.sectionPath ?? [] })),
    };
  }));
  return server;
}
