import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import ipaddr from 'ipaddr.js';
import { strFromU8, unzipSync } from 'fflate';
import { fileLimit, maxBatchBytes, maxFileBytes, readBytes, validateFileName } from './file-limits.js';
import { publicError, taskError } from './task-errors.js';

const extensionForMime = {
  'text/plain': '.txt',
  'text/markdown': '.md',
  'application/pdf': '.pdf',
  'application/x-ipynb+json': '.ipynb',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

export function createAttachmentFetcher(hosts, { resolveAddresses = lookup, get = request } = {}) {
  const allowed = new Set(hosts);
  return async (rawUrl) => {
    let url;
    try { url = new URL(rawUrl); } catch { throw taskError('access_denied'); }
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || !allowed.has(url.hostname)) {
      throw taskError('access_denied');
    }
    try {
      const signal = AbortSignal.timeout(15000);
      const lookupPromise = resolveAddresses(url.hostname, { all: true, order: 'verbatim' });
      const addresses = await Promise.race([
        lookupPromise,
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
      ]);
      if (!addresses.length || addresses.some(({ address }) => ipaddr.process(address).range() !== 'unicast')) {
        throw taskError('access_denied');
      }
      const pinned = addresses[0];
      return await new Promise((resolve, reject) => {
        const req = get(url, {
          agent: false, family: pinned.family, signal,
          headers: { 'accept-encoding': 'identity' },
          lookup: (_hostname, options, callback) => options.all
            ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family),
        }, resolve);
        req.once('error', reject);
        req.end();
      });
    } catch (error) {
      if (error.code === 'access_denied') throw error;
      throw taskError('source_unavailable');
    }
  };
}

const mediaType = (value = '') => String(value).split(';', 1)[0].trim().toLowerCase();

function sourceName(headers) {
  const disposition = headers['content-disposition'] ?? '';
  const encoded = /(?:^|;)\s*filename\*=UTF-8'[^']*'([^;]+)/i.exec(disposition);
  if (encoded) {
    try { return decodeURIComponent(encoded[1].trim()); } catch { /* try the legacy field */ }
  }
  const match = /(?:^|;)\s*filename=(?:"([^"]*)"|([^;]+))/i.exec(disposition);
  return match?.[1] ?? match?.[2]?.trim();
}

function detectExtension(bytes) {
  if (bytes.subarray(0, 1024).includes('%PDF-')) return '.pdf';
  if (bytes.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1') return '.doc';
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return undefined;
  try {
    const archive = unzipSync(bytes, { filter: (entry) => entry.name === '[Content_Types].xml' && entry.originalSize <= 256 * 1024 });
    const manifest = archive['[Content_Types].xml'];
    if (!manifest) return undefined;
    const text = strFromU8(manifest);
    if (text.includes('/word/document.xml')) return '.docx';
    if (text.includes('/ppt/presentation.xml')) return '.pptx';
    if (text.includes('/xl/workbook.xml')) return '.xlsx';
  } catch { /* Corrupt ZIPs are rejected when no filename or MIME is available. */ }
}

export async function loadAttachments(files, formats, fetchFile) {
  let budget = maxBatchBytes;
  const result = [];
  for (const file of files) {
    let fileName = file.file_name ?? 'Attachment ' + (result.length + 1);
    let response;
    try {
      if (file.file_name) fileLimit(validateFileName(fileName), formats);
      response = await fetchFile(file.download_url);
      if (response.statusCode === 401 || response.statusCode === 403 || response.statusCode === 404) {
        throw taskError('upload_expired');
      }
      if (response.statusCode !== 200) throw taskError('source_unavailable');

      const mimeHint = extensionForMime[mediaType(file.mime_type)] ?? extensionForMime[mediaType(response.headers['content-type'])];
      const supplied = file.file_name || sourceName(response.headers);
      if (supplied) fileName = validateFileName(supplied);
      else if (mimeHint) fileName = 'attachment-' + (result.length + 1) + mimeHint;
      if (!supplied && !mimeHint) {
        if (budget <= 0) throw taskError('file_too_large');
        const bytes = await readBytes(response, Math.min(budget, maxFileBytes));
        const extension = detectExtension(bytes);
        if (!extension) throw taskError('unsupported_type');
        fileName = 'attachment-' + (result.length + 1) + extension;
        if (bytes.length > fileLimit(fileName, formats)) throw taskError('file_too_large');
        budget -= bytes.length;
        result.push({ fileName, bytes });
        continue;
      }
      const limit = Math.min(budget, fileLimit(fileName, formats));
      if (Number(response.headers['content-length']) > limit) throw taskError('file_too_large');
      const bytes = await readBytes(response, limit);
      budget -= bytes.length;
      result.push({ fileName, bytes });
    } catch (error) {
      const known = ['access_denied', 'source_unavailable', 'upload_expired', 'unsupported_type', 'file_too_large'];
      result.push({ fileName, error: publicError(known.includes(error.code) ? error : taskError('source_unavailable')) });
    } finally { response?.destroy(); }
  }
  return result;
}
