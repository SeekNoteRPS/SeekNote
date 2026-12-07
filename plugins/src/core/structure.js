// Connector sections → ordered structural units.
//   { kind: 'text' | 'table' | 'code' | 'formula', text, sectionPath, source, atomic }
// Atomic units (tables, fenced code, $$ formula blocks, spreadsheet rows) are never cut by the
// chunker. Consecutive DOCX table rows of one table merge into a single Markdown table (the
// connector emits one section per row, each prefixed with the heading).

const FENCE = /^(```|~~~)/;
const TABLE_LINE = /^\s*\|.*\|\s*$/;
const FORMULA = /^\s*\$\$/;

// "Instrument: Orion spectrometer | Budget: 73921 credits" → [['Instrument', 'Orion…'], …]
function rowCells(text, heading) {
  const lines = text.split('\n');
  const body = lines[0] === heading && lines.length > 1 ? lines.slice(1).join(' ') : text;
  const cells = body.split(' | ').map((cell) => {
    const at = cell.indexOf(': ');
    return at > 0 ? [cell.slice(0, at), cell.slice(at + 2)] : [null, cell];
  });
  return cells;
}

const escape = (value) => String(value).replace(/\|/g, '\\|').replace(/\n/g, ' ');

function markdownTable(rows, heading) {
  const parsed = rows.map((row) => rowCells(row.text, heading));
  const headers = parsed[0].map(([key], index) => key ?? `列${index + 1}`);
  const lines = [`| ${headers.map(escape).join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`];
  for (const cells of parsed) lines.push(`| ${cells.map(([, value]) => escape(value)).join(' | ')} |`);
  return lines.join('\n');
}

// Paragraphs and atomic blocks inside a free-text section (Markdown, TXT, DOC, PDF paragraph).
function splitText(text) {
  const blocks = [];
  const lines = text.split('\n');
  let paragraph = [];
  const flush = () => {
    const value = paragraph.join('\n').trim();
    if (value) blocks.push({ kind: 'text', text: value, atomic: false });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line.trim())) {
      flush();
      const fence = line.trim().slice(0, 3);
      const block = [line];
      while (++i < lines.length) { block.push(lines[i]); if (lines[i].trim().startsWith(fence)) break; }
      blocks.push({ kind: 'code', text: block.join('\n'), atomic: true });
    } else if (FORMULA.test(line)) {
      flush();
      const block = [line];
      if (!(line.trim().length > 2 && line.trim().endsWith('$$') && line.trim() !== '$$')) {
        while (++i < lines.length) { block.push(lines[i]); if (lines[i].trim().endsWith('$$')) break; }
      }
      blocks.push({ kind: 'formula', text: block.join('\n'), atomic: true });
    } else if (TABLE_LINE.test(line)) {
      flush();
      const block = [line];
      while (i + 1 < lines.length && TABLE_LINE.test(lines[i + 1])) block.push(lines[++i]);
      blocks.push({ kind: 'table', text: block.join('\n'), atomic: true });
    } else if (!line.trim()) {
      flush();
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

export function toUnits(sections) {
  const units = [];
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    const source = section.source;
    if (source?.table && source.kind !== 'xlsx') {
      // Gather every row of this table, then emit it as one atomic Markdown table.
      const rows = [section];
      while (i + 1 < sections.length && sections[i + 1].source?.table === source.table && sections[i + 1].source?.kind === source.kind) rows.push(sections[++i]);
      const heading = section.sectionPath.at(-1);
      units.push({
        kind: 'table', atomic: true, sectionPath: section.sectionPath, text: markdownTable(rows, heading),
        source: { ...source, row: undefined, rows: [rows[0].source.row, rows.at(-1).source.row] },
      });
      continue;
    }
    if (source?.kind === 'code') {
      units.push({ kind: 'code', atomic: true, sectionPath: section.sectionPath, text: section.text, source });
      continue;
    }
    if (source?.kind === 'xlsx') {
      units.push({ kind: 'table', atomic: true, sectionPath: section.sectionPath, text: section.text, source });
      continue;
    }
    for (const block of splitText(section.text)) units.push({ ...block, sectionPath: section.sectionPath, source });
  }
  return units;
}
