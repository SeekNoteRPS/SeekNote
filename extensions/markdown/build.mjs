import { copyFile, mkdir } from 'node:fs/promises';
const output = new URL('../../public/extensions/markdown/', import.meta.url);
await mkdir(output, { recursive: true });
await copyFile(new URL('./index.js', import.meta.url), new URL('index.js', output));
console.log('Standalone Markdown Connector packaged');
