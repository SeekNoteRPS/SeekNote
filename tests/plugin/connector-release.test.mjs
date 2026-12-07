import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { loadPlugin, pluginFile } from './plugin-root.mjs';

const { loadNodeRegistry } = await loadPlugin('src/registry.js');

const exec = promisify(execFile);

test('Independently built Markdown Connector enables a format and isolates disable and failure cases', async (t) => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'seeknote-connector-build-'));
  t.after(async () => {
    assert.equal(dirname(await realpath(root)), temp);
    await rm(root, { recursive: true, force: true });
  });
  const connector = join(root, 'extensions', 'markdown');
  await mkdir(connector, { recursive: true });
  await copyFile(pluginFile('LICENSE'), join(root, 'LICENSE'));
  for (const name of ['build.mjs', 'index.js', 'package.json']) {
    await copyFile(pluginFile('extensions/markdown/' + name), join(connector, name));
  }
  await exec(process.execPath, [join(connector, 'build.mjs')]);
  const output = join(connector, 'dist');
  const metadata = JSON.parse(await readFile(join(output, 'package.json'), 'utf8'));
  assert.equal(metadata.exports, './index.js');
  assert.equal(metadata.type, 'module');
  const markdown = await readFile(new URL('./fixtures/sample.md', import.meta.url));
  const plain = await readFile(new URL('./fixtures/sample.txt', import.meta.url));
  const manifest = join(output, 'extensions.json');
  const entry = { id: 'markdown', apiVersion: 1, enabled: true, entry: './index.js' };

  async function activate(item) {
    await writeFile(manifest, JSON.stringify([item]));
    return loadNodeRegistry(manifest);
  }
  const enabled = await activate(entry);
  assert.deepEqual(enabled.failures, []);
  const sections = await enabled.registry.extract({ fileName: 'sample.md', bytes: markdown });
  assert.ok(sections.some(({ sectionPath }) => sectionPath.length > 0));
  await assert.rejects(enabled.registry.extract({ fileName: 'bad.md', bytes: Uint8Array.of(0xff) }), { code: 'parse_failed' });
  assert.ok((await enabled.registry.extract({ fileName: 'sample.txt', bytes: plain })).length);

  const disabled = await activate({ ...entry, enabled: false });
  await assert.rejects(disabled.registry.extract({ fileName: 'sample.md', bytes: markdown }), { code: 'unsupported_type' });
  const broken = await activate({ ...entry, apiVersion: 2 });
  assert.equal(broken.failures[0]?.id, 'markdown');
  assert.ok((await broken.registry.extract({ fileName: 'sample.txt', bytes: plain })).length);
});
