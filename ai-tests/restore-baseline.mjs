import { readFile, writeFile } from 'node:fs/promises';
for (const [src, dst] of [['src/core/knowledge.test.mjs', 'baseline-core.test.mjs'], ['src/lib/modelCache.test.mjs', 'baseline-cache.test.mjs']]) {
 let s = await readFile(`../../output/SeekNote_最终结果_20261126/project/${src}`, 'utf8');
 s = s.replaceAll('../../extensions/', '../extensions/').replaceAll("'./registry.js'", "'../src/core/registry.js'").replaceAll("'./chunking.js'", "'../src/core/chunking.js'").replaceAll("'./knowledge.js'", "'../src/core/knowledge.js'").replaceAll("'./modelCache.js'", "'../src/lib/modelCache.js'");
 await writeFile(`ai-tests/${dst}`, s);
}
