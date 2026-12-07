import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const output = new URL('./dist/', import.meta.url);
const { name, version, type, license } = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
await mkdir(output, { recursive: true });
await copyFile(new URL('./index.js', import.meta.url), new URL('index.js', output));
await copyFile(new URL('../../LICENSE', import.meta.url), new URL('LICENSE', output));
await writeFile(new URL('package.json', output), JSON.stringify({
  name, version, type, license, exports: './index.js', files: ['index.js'],
}, null, 2) + '\n');
console.log('Standalone Markdown Connector packaged');
