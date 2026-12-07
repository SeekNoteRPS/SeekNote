import { build as viteBuild } from 'vite';
import { build as nodeBuild } from 'rolldown';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('.', import.meta.url));
await viteBuild({ configFile: false, root, base: './', publicDir: false, build: {
  outDir: 'dist', emptyOutDir: true, target: 'es2022',
  rollupOptions: { input: resolve(root, 'src/index.js'), preserveEntrySignatures: 'strict',
    output: { entryFileNames: 'seeknote.js', chunkFileNames: 'chunks/[name]-[hash].js', assetFileNames: 'assets/[name]-[hash][extname]' } },
} });
await nodeBuild({ input: resolve(root, 'server/doc-source.mjs'), platform: 'node', output: { file: resolve(root, 'dist/server/doc-parser.cjs'), format: 'cjs' } });
