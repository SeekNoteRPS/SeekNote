import { readdir, readFile, mkdir, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
const records = [];
async function collect(folder) {
  let pkg;
  try { pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8')); } catch { return; }
  const names = await readdir(folder);
  const files = names.filter((name) => /^(LICENSE|LICENCE|COPYING|NOTICE)(\.|$|-)/i.test(name));
  const target = join('THIRD_PARTY', pkg.name.replaceAll('/', '__'));
  await mkdir(target, { recursive: true });
  for (const file of files) {
    try { await copyFile(join(folder, file), join(target, file)); } catch { /* directories aren't license text */ }
  }
  records.push({ name: pkg.name, version: pkg.version, license: pkg.license ?? 'See upstream', files });
}
await mkdir('THIRD_PARTY', { recursive: true });
for (const entry of await readdir('node_modules', { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
  const folder = join('node_modules', entry.name);
  if (entry.name.startsWith('@')) {
    for (const scoped of await readdir(folder)) await collect(join(folder, scoped));
  } else await collect(folder);
}
const { writeFile } = await import('node:fs/promises');
await writeFile('THIRD_PARTY/dependencies.json', JSON.stringify(records.sort((a,b) => a.name.localeCompare(b.name)), null, 2));
for (const file of ['LICENSE-VUE.txt','LICENSE-MIRACL.txt']) await copyFile('data/' + file, 'THIRD_PARTY/' + file);
console.log(`Retained license metadata for ${records.length} installed packages`);
