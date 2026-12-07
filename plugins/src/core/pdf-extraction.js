import { KnowledgeError } from './contracts.js';

// Text items → lines → paragraphs, per physical page. Each paragraph keeps its page number and
// a normalized bounding box [x1, y1, x2, y2] (0–1, origin top-left), so a reader can draw the
// highlight on the rendered page. Lines set clearly larger than the body text become headings
// (level 1 or 2), which feed the section path of the paragraphs that follow.
function linesOf(items, viewport) {
  const lines = [];
  let line = null;
  for (const item of items) {
    if (!item.str && !item.hasEOL) continue;
    const [, , , d, x, y] = item.transform;
    const size = Math.abs(d) || item.height || 0;
    const top = viewport.height - y - size;
    const box = [x, top, x + (item.width || 0), viewport.height - y];
    if (!line || Math.abs(top - line.box[1]) > size * 0.6) {
      if (line) lines.push(line);
      line = { text: '', size: 0, box: [...box] };
    }
    line.text += item.str;
    line.size = Math.max(line.size, size);
    line.box = [Math.min(line.box[0], box[0]), Math.min(line.box[1], box[1]), Math.max(line.box[2], box[2]), Math.max(line.box[3], box[3])];
    if (item.hasEOL) { lines.push(line); line = null; }
  }
  if (line) lines.push(line);
  return lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() })).filter((l) => l.text);
}

const median = (values) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] ?? 0; };
const normalize = (box, viewport) => box.map((value, i) => Math.max(0, Math.min(1, value / (i % 2 ? viewport.height : viewport.width)))).map((v) => Math.round(v * 10000) / 10000);

// Running headers / footers and page numbers are page furniture, not content: indexed, they
// become chunks like "Report title 2026-11-28 3" that match many queries, and a page number
// glued to the next paragraph pollutes its text. Removed are lines in the top or bottom band
// of a page that are only a page number, or whose text (digits ignored) repeats on at least
// half of the pages (two pages minimum).
const EDGE = 0.08;
const PAGE_NUMBER = /^[\s\-–—|·.]*(page\s*)?(第\s*)?[0-9ivxlc]+(\s*页)?(\s*(\/|of|共)\s*[0-9]+\s*页?)?[\s\-–—|·.]*$/i;
export function stripRunningLines(pages) {
  const atEdge = (line, viewport) => line.box[1] / viewport.height < EDGE || line.box[3] / viewport.height > 1 - EDGE;
  const key = (text) => text.replace(/\d+/g, '#').replace(/\s+/g, '');
  const seen = new Map();
  for (const { lines, viewport } of pages) {
    for (const text of new Set(lines.filter((line) => atEdge(line, viewport)).map((line) => key(line.text)))) seen.set(text, (seen.get(text) ?? 0) + 1);
  }
  const repeats = Math.max(2, Math.ceil(pages.length / 2));
  for (const page of pages) {
    page.lines = page.lines.filter((line) => !atEdge(line, page.viewport) || !(PAGE_NUMBER.test(line.text) || (pages.length >= 2 && (seen.get(key(line.text)) ?? 0) >= repeats)));
  }
  return pages;
}

// onProgress({ page, pages }) after each page, so long files show where parsing is.
export async function extractPdfText(bytes, { startDocument, OPS, onProgress }) {
  if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-')) throw new KnowledgeError('parse_failed', 'Invalid PDF header');
  let task;
  try {
    task = startDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: true });
    const doc = await task.promise;
    if (doc.numPages > 500) throw new KnowledgeError('file_too_large', 'PDF has more than 500 pages');
    const pages = [];
    const unread = [];
    for (let page = 1; page <= doc.numPages; page++) {
      const pdfPage = await doc.getPage(page);
      const viewport = pdfPage.getViewport({ scale: 1 });
      const content = await pdfPage.getTextContent();
      const operations = await pdfPage.getOperatorList();
      const raster = operations.fnArray.some((op) => [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].includes(op));
      const lines = linesOf(content.items, viewport);
      if (!lines.length) { if (raster) unread.push(page); continue; }
      pages.push({ page, viewport, lines, raster });
      pdfPage.cleanup();
      onProgress?.({ page, pages: doc.numPages });
    }
    if (unread.length) throw new KnowledgeError('ocr_required', `Unread image-only pages: ${unread.join(', ')}. OCR is not enabled; nothing indexed.`);
    stripRunningLines(pages);
    if (!pages.some((p) => p.lines.length)) throw new KnowledgeError('empty_document', 'No body text');
    const body = median(pages.flatMap((p) => p.lines.map((l) => l.size)));
    const sections = [];
    let path = [];
    for (const { page, viewport, lines, raster } of pages) {
      let paragraph = null;
      // Paragraph breaks relative to this page's own line spacing (documents set 1.0–2.0 line
      // spacing), plus a short line that ends a sentence before the right edge of the column.
      const gaps = lines.slice(1).map((line, i) => line.box[1] - lines[i].box[3]).filter((gap) => gap >= 0);
      const pitch = median(gaps);
      const right = median(lines.map((line) => line.box[2]));
      const left = median(lines.map((line) => line.box[0]));
      const breaksBefore = (line, previous) => {
        const gap = line.box[1] - previous.box[3];
        if (gap < 0 || gap > Math.max(pitch * 1.5 + 1, line.size * 0.4)) return gap >= 0 || line.box[1] < previous.box[1];
        // First-line indent (common in Chinese documents) after a line at the left margin.
        if (line.box[0] > left + line.size * 1.5 && previous.box[0] <= left + line.size * 0.5) return true;
        return /[。！？!?:：.]$/.test(previous.text) && previous.box[2] < right - line.size * 2;
      };
      let previous = null;
      const flush = () => {
        if (!paragraph) return;
        sections.push({ sectionPath: [...path], text: paragraph.text, source: { kind: 'pdf', page, bbox: normalize(paragraph.box, viewport), ...(raster ? { warning: 'pdf_text_layer_only' } : {}) } });
        paragraph = null;
      };
      for (const line of lines) {
        const ratio = body ? line.size / body : 1;
        if (ratio >= 1.25 && line.text.length <= 80) {
          flush();
          path = ratio >= 1.6 || !path.length ? [line.text] : [path[0], line.text];
          continue;
        }
        if (paragraph && previous && breaksBefore(line, previous)) flush();
        previous = line;
        if (!paragraph) paragraph = { text: line.text, box: [...line.box] };
        else {
          paragraph.text += (/[\u3000-\u9fff]$/.test(paragraph.text) ? '' : ' ') + line.text;
          paragraph.box = [Math.min(paragraph.box[0], line.box[0]), Math.min(paragraph.box[1], line.box[1]), Math.max(paragraph.box[2], line.box[2]), Math.max(paragraph.box[3], line.box[3])];
        }
      }
      flush();
    }
    if (!sections.length) throw new KnowledgeError('empty_document', 'No body text');
    return { sections };
  } catch (error) {
    if (error instanceof KnowledgeError) throw error;
    throw new KnowledgeError(error.name === 'PasswordException' ? 'encrypted_document' : 'parse_failed', error.message);
  } finally {
    await task?.destroy().catch(() => { });
  }
}
