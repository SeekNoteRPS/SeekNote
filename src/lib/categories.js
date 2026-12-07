import { CODE_LANGUAGES } from '../config/formats.js';

// Five kinds of material, the same in the library filter and the search results:
//   document  PDF, Word        sheet  Excel       slides  PowerPoint
//   text      Markdown, TXT    code   source code and other text formats
export const CATEGORIES = ['document', 'sheet', 'slides', 'text', 'code'];
const BY_EXTENSION = {
  pdf: 'document', docx: 'document', doc: 'document',
  xlsx: 'sheet', pptx: 'slides',
  md: 'text', markdown: 'text', txt: 'text',
  ipynb: 'code', // Jupyter notebooks sit with the code
};
export function categoryOf(fileName = '') {
  const ext = (/\.([a-z0-9]+)$/i.exec(fileName)?.[1] ?? '').toLowerCase();
  if (BY_EXTENSION[ext]) return BY_EXTENSION[ext];
  return CODE_LANGUAGES[`.${ext}`] ? 'code' : 'text';
}
// [[category, count], …] in the fixed order, only categories that occur.
export function categoryCounts(items, nameOf) {
  const counts = new Map();
  for (const item of items) { const key = categoryOf(nameOf(item)); counts.set(key, (counts.get(key) ?? 0) + 1); }
  return CATEGORIES.filter((key) => counts.has(key)).map((key) => [key, counts.get(key)]);
}
