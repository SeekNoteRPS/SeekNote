import { toUnits } from './structure.js';
import { buildHierarchy } from './hierarchy.js';

function documentMeta(fileName, sections, children) {
  const sources = sections.map((s) => s.source).filter(Boolean);
  const count = (kind, field) => new Set(sources.filter((s) => s.kind === kind).map((s) => s[field])).size;
  const format = (/\.([a-z0-9]+)$/i.exec(fileName)?.[1] ?? '').toLowerCase();
  return {
    format,
    pages: count('pdf', 'page') || undefined,
    slides: count('pptx', 'slide') || undefined,
    sheets: count('xlsx', 'sheet') || undefined,
    tables: new Set(sources.filter((s) => s.table && s.kind !== 'xlsx').map((s) => s.table)).size || undefined,
    // Notebooks: cells with indexed content (Markdown, code or printed output).
    cells: new Set(sources.filter((s) => s.cell).map((s) => s.cell)).size || undefined,
    pdfImagePages: [...new Set(sources.filter((s) => s.warning === 'pdf_text_layer_only').map((s) => s.page))],
    formulaCells: [...new Set(sources.filter((s) => s.warning?.startsWith('formula_missing:')).flatMap((s) => s.warning.slice(16).split(',').map((cell) => `${s.sheet}!${cell}`)))],
    atomic: children.filter((c) => c.atomic).length,
  };
}

export function splitDocument(fileName, sections, countTokens) {
  const { parents, children } = buildHierarchy({ fileName, units: toUnits(sections), countTokens });
  return { parents, children, meta: documentMeta(fileName, sections, children) };
}
