import { CODE_LANGUAGES } from '../config/formats.js';
import { extractDocx, extractPptx, extractXlsx } from './office.js';
import { KnowledgeError, decodeText } from './contracts.js';
import { extractPdfText } from './pdf-extraction.js';
import { parseDoc } from '../doc-parser.js';
const OFFICE_MAX = 20 * 1024 ** 2;

// Source code: blocks of up to 40 lines (cut at blank lines where possible), each an atomic unit
// that remembers its line range and language, so hits point at exact lines.
export { CODE_LANGUAGES };
const BLOCK_LINES = 40;
const BLOCK_CHARS = 1600;

export function extractCode(fileName, bytes) {
  const ext = Object.keys(CODE_LANGUAGES).find((e) => fileName.toLowerCase().endsWith(e));
  const text = decodeText(bytes);
  const lines = text.split(/\r?\n/);
  const sections = [];
  let start = 0;
  while (start < lines.length) {
    let end = start;
    let chars = 0;
    // Grow to the limit, then step back to the last blank line inside the block if there is one.
    while (end < lines.length && end - start < BLOCK_LINES && chars + lines[end].length <= BLOCK_CHARS) { chars += lines[end].length + 1; end += 1; }
    if (end === start) end = start + 1;
    if (end < lines.length) {
      const blank = lines.slice(start, end).map((line) => !line.trim()).lastIndexOf(true);
      if (blank > BLOCK_LINES / 3) end = start + blank + 1;
    }
    const body = lines.slice(start, end).join('\n');
    if (body.trim()) sections.push({ sectionPath: [], text: body, source: { kind: 'code', language: CODE_LANGUAGES[ext], line: start + 1, endLine: end } });
    start = end;
  }
  if (!sections.length) throw new KnowledgeError('empty_document', 'No code');
  return { sections };
}

export const documentConnectors = [
  { id: 'code', apiVersion: 1, extensions: Object.keys(CODE_LANGUAGES), maxBytes: 2 * 1024 ** 2, extract: ({ fileName, bytes }) => extractCode(fileName, bytes) },
  {
    id: 'pdf', apiVersion: 1, extensions: ['.pdf'], maxBytes: OFFICE_MAX,
    async extract({ bytes, onProgress }) {
      const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      return extractPdfText(bytes, { startDocument: getDocument, OPS, onProgress });
    },
  },
  { id: 'docx', apiVersion: 1, extensions: ['.docx'], maxBytes: OFFICE_MAX, extract: ({ bytes }) => extractDocx(bytes) },
  { id: 'pptx', apiVersion: 1, extensions: ['.pptx'], maxBytes: OFFICE_MAX, extract: ({ bytes }) => extractPptx(bytes) },
  { id: 'xlsx', apiVersion: 1, extensions: ['.xlsx'], maxBytes: OFFICE_MAX, extract: ({ bytes }) => extractXlsx(bytes) },
  { id: 'doc', apiVersion: 1, extensions: ['.doc'], maxBytes: OFFICE_MAX, extract: ({ bytes }) => parseDoc(Buffer.from(bytes)) },
];
