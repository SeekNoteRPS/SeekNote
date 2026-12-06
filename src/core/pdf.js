import { getDocument, GlobalWorkerOptions, OPS, PDFWorker } from 'pdfjs-dist';
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractPdfText } from './pdf-extraction.js';
export { stripRunningLines } from './pdf-extraction.js';
GlobalWorkerOptions.workerSrc = workerURL;
// Inside an engine worker pdf.js can't derive its worker URL (it reads window.location). Each
// document therefore gets its own pdf.js worker, closed with the document: a port shared by
// several documents is torn down when the first one finishes and the next one never answers.
const IN_WORKER = typeof window === 'undefined' && typeof Worker !== 'undefined';

export async function extractPdf(bytes, { onProgress } = {}) {
  let port;
  let worker;
  try {
    return await extractPdfText(bytes, {
      OPS, onProgress,
      startDocument(options) {
        if (IN_WORKER) {
          port = new Worker(workerURL, { type: 'module' });
          worker = new PDFWorker({ port });
        }
        return getDocument(worker ? { ...options, worker } : options);
      },
    });
  } finally {
    worker?.destroy();
    port?.terminate();
  }
}
