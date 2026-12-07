import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openRuntime } from '../src/runtime.js';

const usage = `SeekNote 本地文档管理
  npm run admin -- list --space <空间> [--data-dir <数据目录>]
  npm run admin -- delete --space <空间> --id <文档 ID> [--data-dir <数据目录>]

使用与 MCP 服务相同的数据目录。先停止该目录的服务进程。`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { space: { type: 'string' }, id: { type: 'string' }, 'data-dir': { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help || !process.argv.slice(2).length) {
    console.log(usage);
    return;
  }
  const [command] = positionals;
  const deleting = command === 'delete';
  if (positionals.length !== 1 || (command !== 'list' && !deleting) ||
      !values.space?.trim() || (deleting ? !values.id?.trim() : values.id !== undefined) ||
      (values['data-dir'] !== undefined && !values['data-dir'].trim())) {
    throw new Error(usage);
  }

  const spaceId = values.space;
  const directory = resolve(values['data-dir'] ?? process.env.SEEKNOTE_DATA_DIR ?? '.seeknote-data');
  const runtime = await openRuntime(directory, { startTasks: false });
  try {
    const result = deleting
      ? await runtime.index.removeDocument({ spaceId, documentId: values.id })
      : { spaceId, documents: await runtime.index.listDocuments({ spaceId }) };
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await runtime.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
