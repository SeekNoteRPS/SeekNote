import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
// Prints the paragraphs pdf.js extraction produces for one PDF (page, first characters), to
// check header / footer / page-number removal.   node ai-tests/pdf-sections.mjs file.pdf
const bytes = [...await readFile(process.argv[2])];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
const sections = await page.evaluate(async (bytes) => {
  const { extractPdf } = await import('/src/core/pdf.js');
  const { sections } = await extractPdf(new Uint8Array(bytes));
  return sections.map((s) => `p${s.source.page} [${s.sectionPath.join(' > ')}] ${s.text.slice(0, 60)}`);
}, bytes);
console.log(sections.join('\n'));
await browser.close();
