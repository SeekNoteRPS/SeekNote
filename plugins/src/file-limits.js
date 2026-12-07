import { taskError } from './task-errors.js';

export const maxFiles = 8;
export const maxBatchBytes = 40 * 1024 ** 2;
export const maxFileBytes = 20 * 1024 ** 2;

const unusableName = /[\\/:*?"<>|\x00-\x1f]|^[.]+$|[. ]$/u;
const deviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function validateFileName(name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 255 ||
      unusableName.test(name) || deviceName.test(name)) throw taskError('access_denied');
  return name;
}

export function fileLimit(name, formats) {
  const format = formats.find(({ extensions }) => extensions.some((ext) => name.toLowerCase().endsWith(ext)));
  if (!format) throw taskError('unsupported_type');
  return format.maxBytes;
}

export async function readBytes(stream, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw taskError('file_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}
