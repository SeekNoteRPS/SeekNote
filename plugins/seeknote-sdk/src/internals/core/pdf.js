import { getDocument, GlobalWorkerOptions, OPS } from 'pdfjs-dist';
const workerName = '../pdf.worker.min.mjs';
const workerURL = new URL(workerName, import.meta.url).href;
import { KnowledgeError } from './contracts.js';
GlobalWorkerOptions.workerSrc = workerURL;
export async function extractPdf(bytes) {
  if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-')) throw new KnowledgeError('parse_failed', 'Invalid PDF header');
  let doc; let task;
  try {
    task = getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: true });
    doc = await task.promise;
    if (doc.numPages > 500) throw new KnowledgeError('file_too_large', 'PDF has more than 500 pages');
    const sections = []; const unread = [];
    for (let page = 1; page <= doc.numPages; page++) {
      const pdfPage = await doc.getPage(page);
      const content = await pdfPage.getTextContent();
      const value = content.items.map((item) => item.str + (item.hasEOL ? '\n' : ' ')).join('').trim();
      const operations = await pdfPage.getOperatorList();
      const raster = operations.fnArray.some((op) => [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].includes(op));
      if (!value) { if (raster) unread.push(page); continue; }
      sections.push({ sectionPath: [], text: value, source: { kind: 'pdf', page, ...(raster ? { warning: 'pdf_text_layer_only' } : {}) } });
    }
    if (unread.length) throw new KnowledgeError('ocr_required', `Unread image-only pages: ${unread.join(', ')}. OCR is not enabled; nothing indexed.`);
    return { sections };
  } catch (error) {
    if (error instanceof KnowledgeError) throw error;
    throw new KnowledgeError(error.name === 'PasswordException' ? 'encrypted_document' : 'parse_failed', error.message);
  } finally { await task?.destroy(); }
}
