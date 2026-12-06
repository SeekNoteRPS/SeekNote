import { CODE_LANGUAGES } from '../config/formats.js';
import { extractDocx, extractPptx, extractXlsx } from './office.js';
import { KnowledgeError, decodeText } from './contracts.js';
import { codeBlocks } from './codeBlocks.js';
import { extractNotebook } from './notebook.js';
const OFFICE_MAX = 20 * 1024 ** 2;

// Source code: blocks of up to 40 lines (cut at blank lines where possible), each an atomic unit
// that remembers its line range and language, so hits point at exact lines.
export { CODE_LANGUAGES };

export function extractCode(fileName, bytes) {
  const ext = Object.keys(CODE_LANGUAGES).find((e) => fileName.toLowerCase().endsWith(e));
  const text = decodeText(bytes);
  const lines = text.split(/\r?\n/);
  const sections = [];
  for (const { start, end } of codeBlocks(lines)) {
    const body = lines.slice(start, end).join('\n');
    if (body.trim()) sections.push({ sectionPath: [], text: body, source: { kind: 'code', language: CODE_LANGUAGES[ext], line: start + 1, endLine: end } });
  }
  if (!sections.length) throw new KnowledgeError('empty_document', 'No code');
  return { sections };
}

export const documentConnectors = [
  { id: 'code', apiVersion: 1, extensions: Object.keys(CODE_LANGUAGES), maxBytes: 2 * 1024 ** 2, extract: ({ fileName, bytes }) => extractCode(fileName, bytes) },
  // Jupyter notebooks: Markdown cells (headings → breadcrumbs), code cells, text outputs.
  { id: 'ipynb', apiVersion: 1, extensions: ['.ipynb'], maxBytes: OFFICE_MAX, extract: ({ bytes }) => extractNotebook(bytes) },
  { id: 'pdf', apiVersion: 1, extensions: ['.pdf'], maxBytes: OFFICE_MAX, async extract({ bytes, onProgress }) { return (await import('./pdf.js')).extractPdf(bytes, { onProgress }); } },
  { id: 'docx', apiVersion: 1, extensions: ['.docx'], maxBytes: OFFICE_MAX, extract: ({ bytes }) => extractDocx(bytes) },
  { id: 'pptx', apiVersion: 1, extensions: ['.pptx'], maxBytes: OFFICE_MAX, extract: ({ bytes }) => extractPptx(bytes) },
  { id: 'xlsx', apiVersion: 1, extensions: ['.xlsx'], maxBytes: OFFICE_MAX, extract: ({ bytes }) => extractXlsx(bytes) },
  {
    id: 'doc', apiVersion: 1, extensions: ['.doc'], maxBytes: OFFICE_MAX, service: '/api/parse-doc', async extract({ bytes }) {
      let response;
      try { response = await fetch('/api/parse-doc', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes, signal: AbortSignal.timeout(30000) }); }
      catch { throw new KnowledgeError('doc_service_unavailable', 'Local DOC service unavailable'); }
      const result = await response.json();
      if (!response.ok) throw new KnowledgeError(result.code ?? 'parse_failed', result.message ?? 'DOC parsing failed');
      return result;
    },
  },
];
