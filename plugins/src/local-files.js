import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileLimit, maxBatchBytes, validateFileName } from './file-limits.js';
import { publicError, taskError } from './task-errors.js';

export async function loadLocalFiles(directory, fileNames, formats) {
  const root = await realpath(directory);
  let budget = maxBatchBytes;
  const items = [];
  for (const fileName of fileNames) {
    try {
      const limit = Math.min(budget, fileLimit(validateFileName(fileName), formats));
      const candidate = join(root, fileName);
      const metadata = await lstat(candidate).catch(() => { throw taskError('source_unavailable'); });
      if (!metadata.isFile() || metadata.isSymbolicLink() || dirname(await realpath(candidate)) !== root) {
        throw taskError('access_denied');
      }
      if (metadata.size > limit) throw taskError('file_too_large');
      const handle = await open(candidate, 'r');
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.dev !== metadata.dev || info.ino !== metadata.ino) throw taskError('access_denied');
        if (info.size > limit) throw taskError('file_too_large');
        const data = Buffer.allocUnsafe(info.size + 1);
        let offset = 0;
        for (;;) {
          const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
          if (!bytesRead) break;
          offset += bytesRead;
          if (offset === data.length) throw taskError('source_unavailable');
        }
        if (offset !== info.size) throw taskError('source_unavailable');
        const bytes = data.subarray(0, offset);
        budget -= bytes.length;
        items.push({ fileName, bytes });
      } finally { await handle.close(); }
    } catch (error) {
      items.push({ fileName, error: publicError(error?.code?.startsWith('E') ? taskError('source_unavailable') : error) });
    }
  }
  return items;
}
