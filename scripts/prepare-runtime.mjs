import { mkdir, readdir, copyFile, unlink } from 'node:fs/promises';
const source = new URL('../node_modules/onnxruntime-web/dist/', import.meta.url);
const target = new URL('../public/runtime/', import.meta.url);
await mkdir(target, { recursive: true });
for (const file of await readdir(target)) {
  if (file.startsWith('ort-wasm-simd-threaded') && /\.(wasm|mjs)$/.test(file) && !file.includes('.asyncify.')) await unlink(new URL(file, target));
}
for (const file of await readdir(source)) {
  if (/^ort-wasm-simd-threaded\.asyncify\.(wasm|mjs)$/.test(file)) await copyFile(new URL(file, source), new URL(file, target));
}
console.log('Local ONNX WASM runtime prepared');
