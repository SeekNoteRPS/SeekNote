import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
const paths = [
 ['pdf', 'C:/Users/15021/Downloads/01_第9次课_Spring AOP.pdf'],
 ['docx', 'C:/Users/15021/Downloads/机器学习第三次作业_发布版.docx'],
 ['xlsx', 'C:/Users/15021/Downloads/Sprint1质量门禁完成报告_模板.xlsx'],
 ['pptx', 'C:/Users/15021/Downloads/第6章.pptx'],
];
const files = await Promise.all(paths.map(async ([kind,path]) => ({ kind, name: path.split('/').at(-1), bytes: [...await readFile(path)] })));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
 const page = await browser.newPage();await page.goto('http://127.0.0.1:5173');
 const results = await page.evaluate(async (files) => {
  const { ConnectorRegistry } = await import('/src/core/registry.js');const registry = new ConnectorRegistry();const results = [];
  const { KnowledgeStore, indexFile, queryKnowledge } = await import('/src/core/knowledge.js');
  const { withEmbedder } = await import('/src/core/embedding.js');
  for (const file of files) {
   try {
    const s = await registry.extract({ fileName: file.name, bytes: new Uint8Array(file.bytes) });
    const store = new KnowledgeStore();let chunks;let source;
    await withEmbedder('INT8', async (embedder) => {
      const doc = await indexFile({ file: new File([new Uint8Array(file.bytes)], file.name), spaceId: 'real', registry, store, embedder });chunks = doc.chunks.length;
      const hits = await queryKnowledge({ text: s[0].text.slice(0, 150), spaceId: 'real', store, embedder });source = hits[0]?.source;
      if (!hits.some((h) => h.fileName === file.name)) throw new Error('Real document retrieval failed');
    });
    results.push({ kind: file.kind, name: file.name, bytes: file.bytes.length, sections: s.length, firstSource: s[0].source, characters: s.reduce((n,s) => n+s.text.length,0), chunks, retrievedSource: source, result: 'parsed-indexed-searched-real-E5' });
   }
   catch(e) { results.push({ kind: file.kind, name: file.name, bytes: file.bytes.length, code: e.code, message: e.message, result: 'explicit failure' }); }
  }return results;
 }, files);
 await writeFile('ai-tests/results/real-documents.json', JSON.stringify(results, null, 2));console.log(JSON.stringify(results, null, 2));
} finally { await browser.close(); }
