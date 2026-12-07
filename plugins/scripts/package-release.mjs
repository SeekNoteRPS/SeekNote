import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = process.env.npm_execpath;
if (!cli) throw new Error('Run with npm run release:build');

const temp = await realpath(tmpdir());
const scratch = await mkdtemp(join(temp, 'seeknote-release-'));
const source = join(scratch, 'plugin');
const artifacts = join(scratch, 'artifacts');
const cache = join(scratch, 'npm-cache');
const output = resolve(process.env.SEEKNOTE_RELEASE_DIR || join(root, 'release'));

function npm(args, cwd = root) {
  return execFileSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
}

function pack(cwd, options = []) {
  const [result] = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--cache', cache,
    '--pack-destination', artifacts, ...options], cwd));
  return result;
}

function assertListed(result, paths) {
  for (const path of paths) {
    if (!result.files.some((entry) => entry.path === path)) throw new Error('Missing release file: ' + path);
  }
}

async function inputLock() {
  try { return await readFile(join(root, 'package-lock.json')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return readFile(join(root, 'npm-shrinkwrap.json'));
  }
}

try {
  await mkdir(artifacts);
  const listing = pack(root, ['--dry-run']);
  for (const { path } of listing.files) {
    if (path.split('/').some((part) => !part || part === '..' || part === '.') || /[\\:]/.test(path)) {
      throw new Error('Invalid package path: ' + path);
    }
    if (/^(?:model|node_modules|release|\.seeknote-data)\//.test(path) ||
        /(?:^|\/)http-config\.local\.json$|\.sqlite(?:-wal|-shm)?$/.test(path)) {
      throw new Error('Unexpected live data in release: ' + path);
    }
    const destination = join(source, path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(root, path), destination);
  }
  const workspaceTests = join(root, '..', 'tests', 'plugin');
  const packagedTests = join(source, 'tests', 'plugin');
  if (!listing.files.some(({ path }) => path === 'tests/plugin/plugin-root.mjs')) {
    await mkdir(join(packagedTests, 'fixtures'), { recursive: true });
    for (const name of await readdir(workspaceTests)) {
      if (name.endsWith('.mjs')) await copyFile(join(workspaceTests, name), join(packagedTests, name));
    }
    for (const name of await readdir(join(workspaceTests, 'fixtures'))) {
      await copyFile(join(workspaceTests, 'fixtures', name), join(packagedTests, 'fixtures', name));
    }
  }
  const packagePath = join(source, 'package.json');
  const manifest = JSON.parse(await readFile(packagePath, 'utf8'));
  for (const name of ['test', 'test:model', 'test:mcp', 'test:http']) {
    manifest.scripts[name] = manifest.scripts[name].replace('../tests/plugin/', 'tests/plugin/');
  }
  await writeFile(packagePath, JSON.stringify(manifest, null, 2) + '\n');

  // npm pack excludes package-lock.json by design. Ship the same lock as npm-shrinkwrap.json.
  await writeFile(join(source, 'npm-shrinkwrap.json'), await inputLock());
  const connectorRoot = join(source, 'extensions', 'markdown');
  npm(['run', 'build'], connectorRoot);
  const connector = pack(join(connectorRoot, 'dist'));
  assertListed(connector, ['package.json', 'index.js', 'LICENSE']);

  const plugin = pack(source);
  assertListed(plugin, [
    'npm-shrinkwrap.json', 'index.js', 'server.mjs', 'http-server.mjs', 'scripts/admin.mjs',
    'MODEL-ASSETS.json', 'clients/vscode/seeknote-upload-0.1.0.vsix', 'clients/chatgpt/README.md',
    'tests/plugin/mcp-smoke.mjs', 'tests/plugin/plugin-root.mjs', 'tests/plugin/fixtures/two-pages.pdf',
  ]);
  await mkdir(output, { recursive: true });
  const lines = [];
  for (const { filename } of [plugin, connector]) {
    const bytes = await readFile(join(artifacts, filename));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(output, filename), bytes);
    lines.push(sha256 + '  ' + filename);
    console.log('Packed ' + filename);
  }
  await writeFile(join(output, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
  console.log('Release directory: ' + output);
} finally {
  if (dirname(await realpath(scratch)) !== temp) throw new Error('Unexpected release staging path');
  await rm(scratch, { recursive: true, force: true });
}
