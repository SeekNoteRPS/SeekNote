const maxFiles = 8;
const maxFileBytes = 20 * 1024 ** 2;
const maxBatchBytes = 40 * 1024 ** 2;
const loopback = new Set(['127.0.0.1', '[::1]', 'localhost']);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function parseEndpoint(value) {
  try {
    const url = new URL(value);
    if (url.pathname === '/mcp' && !url.username && !url.password && !url.search && !url.hash &&
        (url.protocol === 'https:' || (url.protocol === 'http:' && loopback.has(url.hostname)))) return url;
  } catch { /* An invalid setting will be reported below. */ }
  throw new Error('请输入完整的 HTTPS /mcp 地址。本机联调可使用回环 HTTP 地址。');
}

function normalizeToken(value) {
  const token = value.trim().replace(/^Bearer\s+/i, '');
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(token)) {
    throw new Error('请输入身份服务签发的 JWT 访问令牌。');
  }
  return token;
}

async function collectFiles(uris, { nameOf, stat, read }) {
  if (uris.length > maxFiles) throw new Error('每批最多选择 8 个文件。');
  let budget = maxBatchBytes;
  const files = [];
  const rejected = [];
  for (const uri of uris) {
    const fileName = nameOf(uri);
    try {
      if (await stat(uri) > Math.min(maxFileBytes, budget)) {
        rejected.push({ fileName, message: '超过单文件或批次大小上限。' });
        continue;
      }
      const bytes = await read(uri);
      if (bytes.length > Math.min(maxFileBytes, budget)) {
        rejected.push({ fileName, message: '超过单文件或批次大小上限。' });
        continue;
      }
      files.push({ fileName, bytes });
      budget -= bytes.length;
    } catch { rejected.push({ fileName, message: '无法读取文件。' }); }
  }
  return { files, rejected };
}

async function uploadDocuments({ mcpUrl, token, spaceId, files, signal }) {
  if (!files.length || files.length > maxFiles) throw new Error('请选择 1 到 8 个文件。');
  const endpoint = parseEndpoint(mcpUrl);
  const uploadUrl = new URL('/uploads', endpoint);
  if (spaceId) uploadUrl.searchParams.set('spaceId', spaceId);
  const form = new FormData();
  for (const { fileName, bytes } of files) form.append('files', new Blob([bytes]), fileName);

  let response;
  try {
    response = await fetch(uploadUrl, {
      method: 'POST', headers: { authorization: 'Bearer ' + normalizeToken(token) },
      body: form, redirect: 'error', signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('无法连接 SeekNote 上传服务，请检查地址和网络。', { cause: error });
  }

  if (!response.ok) {
    const messages = {
      401: '上传令牌无效或已过期。请重新设置。',
      403: '当前账号没有权限使用这个知识空间。',
      413: '所选文件超过服务端上传上限。',
    };
    throw Object.assign(new Error(messages[response.status] ?? 'SeekNote 上传失败，请稍后重试。'), {
      status: response.status,
    });
  }
  const payload = await response.json();
  if (!Array.isArray(payload?.files) || payload.files.length !== files.length ||
      !payload.files.every((entry) => typeof entry?.fileName === 'string' &&
        ((typeof entry.uploadId === 'string' && uuid.test(entry.uploadId)) || typeof entry.error?.message === 'string'))) {
    throw new Error('SeekNote 返回了无法识别的上传结果。');
  }

  const uploadIds = payload.files.filter(({ uploadId }) => uploadId).map(({ uploadId }) => uploadId);
  return {
    files: payload.files,
    importArguments: { uploadIds, ...(spaceId && { spaceId }) },
  };
}

module.exports = { parseEndpoint, normalizeToken, collectFiles, uploadDocuments };
