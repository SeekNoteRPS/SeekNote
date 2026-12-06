import { readdir, readFile, mkdir, copyFile, writeFile } from 'node:fs/promises';
const entries = [];
async function collect(dir) {
 for (const entry of await readdir(dir, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
  const path = `${dir}/${entry.name}`;
  if (entry.name.startsWith('@')) { await collect(path);continue; }
  let pkg;try { pkg = JSON.parse(await readFile(path + '/package.json', 'utf8')); } catch { continue; }
  const target = 'THIRD_PARTY/' + pkg.name.replaceAll('/', '__');await mkdir(target, { recursive: true });
  for (const file of await readdir(path)) if (/^(LICENSE|LICENCE|NOTICE|COPYING)(\.|$)/i.test(file)) await copyFile(path + '/' + file, target + '/' + file).catch(() => {});
  entries.push({ name: pkg.name, version: pkg.version, license: pkg.license ?? 'See package notice', source: pkg.repository?.url ?? pkg.repository ?? pkg.homepage });
 }
}
await collect('node_modules');
await writeFile('THIRD_PARTY/dependencies.json', JSON.stringify(entries.sort((a,b) => a.name.localeCompare(b.name)), null, 2));
await writeFile('THIRD_PARTY_NOTICES.md', '# Third party notices\n\nModel notices are included with the GTE model files. In the source tree they are under model/, and in the standalone application they are under models/. Runtime and parser dependency license files are in THIRD_PARTY/<package>/.\n\n' + entries.map((x) => `- ${x.name} ${x.version}: ${x.license}`).join('\n') + '\n');
console.log('Collected notices for', entries.length, 'packages');
