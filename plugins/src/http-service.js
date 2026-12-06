import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createAttachmentFetcher } from './attachments.js';
import { readBytes } from './file-limits.js';
import { createMcpServer } from './mcp-tools.js';
import { readUploadRequest } from './multipart.js';
import { publicError, taskError } from './task-errors.js';

export function selectSpace(principal, requested) {
  const spaceId = requested ?? principal.spaceId;
  if (!principal.allowedSpaces.has(spaceId)) throw taskError('access_denied');
  return spaceId;
}

function send(res, status, json, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(json));
}

function checkOrigin(req, resource) {
  const port = req.socket.localPort;
  const local = ['localhost', '127.0.0.1', '[::1]'];
  const host = (req.headers.host ?? '').toLowerCase();
  return (host === resource.host.toLowerCase() || local.some((name) => host === name + ':' + port)) &&
    (!req.headers.origin || req.headers.origin === resource.origin);
}

export function createHttpHandler({ runtime, uploads, config, fetchFile = createAttachmentFetcher(config.fileHosts) }) {
  return async (req, res) => {
    let mcp;
    try {
      if (!checkOrigin(req, config.resource)) return send(res, 403, { error: 'invalid_origin_or_host' });
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) return send(res, 400, { error: 'invalid_request' });
      const url = new URL(req.url, config.resource);
      if (req.method === 'GET' && ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource'].includes(url.pathname)) {
        return send(res, 200, config.resourceMetadata);
      }
      if (url.pathname !== '/mcp' && url.pathname !== '/uploads') return send(res, 404, { error: 'not_found' });
      const auth = await config.authorize(req.headers.authorization);
      if (!auth.principal) {
        const scope = ', scope="' + config.requiredScope + '"';
        return send(res, auth.status, { error: auth.error }, {
          'www-authenticate': 'Bearer resource_metadata="' + config.resourceMetadataUrl + '", error="' + auth.error + '"' + scope,
        });
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' }, { allow: 'POST' });
      const principal = auth.principal;
      if (url.pathname === '/uploads') {
        const spaceId = selectSpace(principal, url.searchParams.get('spaceId') ?? undefined);
        const files = await readUploadRequest(req, runtime.index.formats());
        return send(res, 200, { files: uploads.store({ ownerId: principal.ownerId, spaceId, files }) });
      }

      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
        return send(res, 415, { error: 'unsupported_media_type' });
      }
      let body;
      try { body = JSON.parse(await readBytes(req, 96 * 1024)); }
      catch (error) {
        if (error.code === 'file_too_large') throw error;
        return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      }
      mcp = createMcpServer({
        ...runtime, spaceId: principal.spaceId,
        remote: { principal, uploads, fetchFile, requiredScope: config.requiredScope, authorize: (requested) => selectSpace(principal, requested) },
      });
      const streamSearch = body?.method === 'tools/call' && body.params?.name === 'search_documents' &&
        body.params._meta?.progressToken != null;
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: !streamSearch });
      await mcp.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error) {
      if (res.headersSent) {
        if (!res.writableEnded) res.destroy();
        console.error(error);
        return;
      }
      const status = { access_denied: 403, invalid_request: 400, file_too_large: 413 }[error.code] ?? 500;
      req.resume();
      send(res, status, { error: publicError(error) }, status === 413 ? { connection: 'close' } : {});
    } finally { await mcp?.close().catch(console.error); }
  };
}
