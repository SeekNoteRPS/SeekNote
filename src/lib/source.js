export function sourceLabel(source, english = false) {
  if (!source) return '';
  if (source.kind === 'pdf') return english ? `Page ${source.page}` : `第 ${source.page} 页`;
  if (source.kind === 'pptx') return english ? `Slide ${source.slide}` : `第 ${source.slide} 张幻灯片`;
  if (source.kind === 'xlsx') return `${source.sheet} · ${source.range}`;
  if (source.table) return english ? `Table ${source.table}, row ${source.row}` : `表 ${source.table} · 第 ${source.row} 行`;
  if (source.paragraph) return english ? `Paragraph ${source.paragraph}` : `第 ${source.paragraph} 段`;
  return '';
}
