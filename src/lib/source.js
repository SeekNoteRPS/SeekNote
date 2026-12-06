import { t } from '../i18n/index.js';
import { formatList } from './format.js';

// Where a chunk came from, in words ("第 2 页", "Slide 3", "Sheet1 · A2:B2", ...).
export function sourceLabel(source, english = false) {
  if (!source) return '';
  if (source.kind === 'pdf') return english ? `Page ${source.page}` : `第 ${source.page} 页`;
  if (source.kind === 'pptx') return english ? `Slide ${source.slide}` : `第 ${source.slide} 张幻灯片`;
  if (source.kind === 'xlsx') return `${source.sheet} · ${source.range}`;
  if (source.cell) return english ? `Cell ${source.cell}` : `第 ${source.cell} 个单元格`;
  if (source.kind === 'code') return english ? `Lines ${source.line}–${source.endLine}` : `第 ${source.line}–${source.endLine} 行`;
  if (source.table) return english ? `Table ${source.table}, row ${source.row}` : `表 ${source.table} · 第 ${source.row} 行`;
  if (source.paragraph) return english ? `Paragraph ${source.paragraph}` : `第 ${source.paragraph} 段`;
  return '';
}

// Size of a document in its own units, from the metadata stored with it.
export function documentCoverage({ meta = {} }) {
  if (meta.pages) return t('library.coverage.pages', { count: meta.pages });
  if (meta.slides) return t('library.coverage.slides', { count: meta.slides });
  if (meta.sheets) return t('library.coverage.sheets', { count: meta.sheets });
  if (meta.tables) return t('library.coverage.tables', { count: meta.tables });
  if (meta.cells) return t('library.coverage.cells', { count: meta.cells });
  return null;
}

// Concrete limitation notes: PDF pages whose images weren't read, formula cells without a result.
export function documentWarnings({ meta = {} }) {
  const notes = [];
  const pages = [...(meta.pdfImagePages ?? [])].sort((a, b) => a - b);
  if (pages.length) notes.push(t('library.warnings.pdfImages', { pages: formatList(pages) }));
  const cells = meta.formulaCells ?? [];
  if (cells.length) notes.push(t('library.warnings.formulas', { cells: formatList(cells.slice(0, 6)) + (cells.length > 6 ? t('library.warnings.more', { count: cells.length - 6 }) : '') }));
  return notes;
}
// Hit-level warning (search result card).
export function chunkWarning(source) {
  if (!source?.warning) return null;
  return t(source.warning.startsWith('formula_missing') ? 'kb.formulaWarning' : 'kb.pdfWarning');
}
