import { extractDocx, extractPptx, extractXlsx } from './office.js';
import { KnowledgeError } from './contracts.js';
export const documentConnectors = [
  { id: 'pdf', apiVersion: 1, extensions: ['.pdf'], async extract({ bytes }) { return (await import('./pdf.js')).extractPdf(bytes); } },
  { id: 'docx', apiVersion: 1, extensions: ['.docx'], extract: ({ bytes }) => extractDocx(bytes) },
  { id: 'pptx', apiVersion: 1, extensions: ['.pptx'], extract: ({ bytes }) => extractPptx(bytes) },
  { id: 'xlsx', apiVersion: 1, extensions: ['.xlsx'], extract: ({ bytes }) => extractXlsx(bytes) },
  { id: 'doc', apiVersion: 1, extensions: ['.doc'], async extract({ bytes }) {
    let response;
    try { response = await fetch('/api/parse-doc', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes, signal: AbortSignal.timeout(30000) }); }
    catch { throw new KnowledgeError('doc_service_unavailable', 'Local DOC service unavailable'); }
    const result = await response.json();
    if (!response.ok) throw new KnowledgeError(result.code ?? 'parse_failed', result.message ?? 'DOC parsing failed');
    return result;
  } },
];
