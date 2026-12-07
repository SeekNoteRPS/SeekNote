import { mkdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDocumentIndex } from '../index.js';
import { openImportTasks } from './import-tasks.js';

export async function openRuntime(dataDirectory, { startTasks = true } = {}) {
  const databasePath = join(dataDirectory, 'index.sqlite');
  if (startTasks) await mkdir(dataDirectory, { recursive: true });
  else {
    const info = await stat(databasePath).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      throw new Error('找不到索引数据库，请指定 MCP 服务使用的数据目录：' + dataDirectory);
    });
    if (!info.isFile()) throw new Error('索引数据库路径不是文件：' + databasePath);
  }
  const lock = new DatabaseSync(join(dataDirectory, 'process-lock.sqlite'), { timeout: 0 });
  let index;
  let tasks;
  let closing;
  const close = () => {
    closing ??= (async () => {
      try { await tasks?.close(); }
      finally {
        try { await index?.close(); }
        finally { lock.close(); }
      }
    })();
    return closing;
  };
  try {
    try { lock.exec('BEGIN EXCLUSIVE'); }
    catch (error) { throw new Error('Cannot acquire exclusive SeekNote data directory lock', { cause: error }); }
    index = await openDocumentIndex({ databasePath });
    if (startTasks) tasks = openImportTasks(join(dataDirectory, 'tasks.sqlite'), index);
    const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    return { index, tasks, version, close };
  } catch (error) {
    await close();
    throw error;
  }
}
