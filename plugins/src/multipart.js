import Busboy from 'busboy';
import { fileLimit, maxFiles, maxFileBytes, maxBatchBytes, readBytes, validateFileName } from './file-limits.js';
import { publicError, taskError } from './task-errors.js';

const bodyLimit = maxBatchBytes + 1024 ** 2;

export async function readUploadRequest(req, formats) {
  let parser;
  try {
    parser = Busboy({
      headers: req.headers, preservePath: true, defParamCharset: 'utf8',
      limits: { files: maxFiles + 1, fields: 0, parts: maxFiles + 1, fileSize: maxFileBytes + 1 },
    });
  } catch { throw taskError('invalid_request'); }

  if (Number(req.headers['content-length']) > bodyLimit) throw taskError('file_too_large');
  const body = await readBytes(req, bodyLimit);
  const files = [];
  let budget = maxBatchBytes;
  let invalid = false;
  await new Promise((resolve, reject) => {
    parser.on('error', () => reject(taskError('invalid_request')));
    for (const event of ['filesLimit', 'partsLimit', 'fieldsLimit']) parser.on(event, () => { invalid = true; });
    parser.on('file', (field, stream, { filename }) => {
      stream.on('error', () => reject(taskError('invalid_request')));
      const fileName = typeof filename === 'string' ? filename : '';
      if (field !== 'files' || files.length >= maxFiles) {
        invalid = true;
        stream.resume();
        return;
      }
      const item = { fileName };
      files.push(item);
      let limit;
      try { limit = Math.min(fileLimit(validateFileName(fileName), formats), budget); }
      catch (error) {
        item.error = publicError(error);
        stream.resume();
        return;
      }
      let size = 0;
      const chunks = [];
      stream.on('data', (chunk) => {
        size += chunk.length;
        if (size <= limit) chunks.push(chunk);
      });
      stream.on('end', () => {
        if (stream.truncated || size > limit || size > budget) {
          item.error = publicError(taskError('file_too_large'));
          return;
        }
        budget -= size;
        item.bytes = Buffer.concat(chunks, size);
      });
    });
    parser.once('close', resolve);
    parser.end(body);
  });
  if (invalid || !files.length) throw taskError('invalid_request');
  return files;
}
