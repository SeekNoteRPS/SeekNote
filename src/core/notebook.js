import { KnowledgeError, decodeText } from './contracts.js';
import { codeBlocks } from './codeBlocks.js';

// Jupyter notebooks (.ipynb, nbformat 4, and 3 read the same way).
//   readNotebook(bytes)    → { language, cells: [{ index, type, source, count, outputs, attachments }] }
//                            plain data for the reader (sent from the engine worker)
//   extractNotebook(bytes) → connector sections:
//     Markdown cells   text under the headings seen so far (# … → breadcrumb), source { kind: 'ipynb', cell }
//     code cells       atomic code blocks, source { kind: 'code', language, cell, line, endLine }
//                      (line numbers inside the cell)
//     text outputs     printed / returned text of a cell, shortened, source { kind: 'ipynb', cell, output: true }
// Outputs (normalised):
//   { kind: 'stream', name: 'stdout' | 'stderr', text }   { kind: 'text', text }
//   { kind: 'image', mime, data }   data = base64, or SVG markup for image/svg+xml
//   { kind: 'error', text }
// Rich HTML outputs (pandas tables …) are kept as their plain-text form: the reader never
// injects notebook HTML into the page.
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml'];
const OUTPUT_INDEX_CHARS = 1500;
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

const joined = (value) => (Array.isArray(value) ? value.join('') : typeof value === 'string' ? value : '');
const stripHtml = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// A display bundle → outputs: the image if there is one (as Jupyter shows), else its text.
function bundle(data = {}) {
  const image = IMAGE_TYPES.find((type) => data[type]);
  if (image) return [{ kind: 'image', mime: image, data: joined(data[image]).replace(/\s+/g, image === 'image/svg+xml' ? ' ' : '') }];
  const text = joined(data['text/plain']) || joined(data['text/markdown']) || (data['text/html'] ? stripHtml(joined(data['text/html'])).trim() : '');
  return text ? [{ kind: 'text', text }] : [];
}

function outputsOf(raw = []) {
  const outputs = [];
  for (const output of raw) {
    const type = output.output_type;
    if (type === 'stream') {
      const text = joined(output.text).replace(ANSI, '');
      // Consecutive writes to one stream read as one block.
      const last = outputs.at(-1);
      if (last?.kind === 'stream' && last.name === (output.name ?? output.stream)) last.text += text;
      else outputs.push({ kind: 'stream', name: output.name ?? output.stream ?? 'stdout', text });
    } else if (type === 'execute_result' || type === 'display_data' || type === 'pyout') {
      // nbformat 3 keeps the mime bundle on the output itself, with short keys.
      const data = output.data ?? { 'text/plain': output.text, 'image/png': output.png, 'image/jpeg': output.jpeg, 'image/svg+xml': output.svg, 'text/html': output.html };
      outputs.push(...bundle(data));
    } else if (type === 'error' || type === 'pyerr') {
      const trace = (output.traceback ?? []).map((line) => joined(line).replace(ANSI, '')).join('\n');
      outputs.push({ kind: 'error', text: trace || `${output.ename}: ${output.evalue}` });
    }
  }
  return outputs.filter((output) => output.kind === 'image' || output.text.trim());
}

export function readNotebook(bytes) {
  let notebook;
  try { notebook = JSON.parse(decodeText(bytes)); }
  catch (error) { if (error instanceof KnowledgeError) throw error; throw new KnowledgeError('parse_failed', 'Not a notebook (JSON expected)'); }
  const rawCells = Array.isArray(notebook?.cells) ? notebook.cells : notebook?.worksheets?.flatMap((sheet) => sheet.cells ?? []);
  if (!Array.isArray(rawCells)) throw new KnowledgeError('parse_failed', 'Notebook has no cells');
  const meta = notebook.metadata ?? {};
  const language = String(meta.kernelspec?.language ?? meta.language_info?.name ?? meta.language ?? 'python').toLowerCase();
  const cells = rawCells.map((cell, position) => {
    // nbformat 3: code in `input`, headings as their own cell type with a level.
    let type = cell.cell_type === 'heading' ? 'markdown' : cell.cell_type;
    let source = joined(cell.source ?? cell.input);
    if (cell.cell_type === 'heading') source = `${'#'.repeat(Math.min(6, Math.max(1, cell.level ?? 1)))} ${source}`;
    if (!['markdown', 'code', 'raw'].includes(type)) type = 'raw';
    const attachments = {};
    for (const [name, data] of Object.entries(cell.attachments ?? {})) {
      const image = IMAGE_TYPES.find((mime) => data?.[mime]);
      if (image) attachments[name] = { mime: image, data: joined(data[image]).replace(/\s+/g, image === 'image/svg+xml' ? ' ' : '') };
    }
    return {
      index: position + 1,
      type,
      source: source.replace(/\r\n/g, '\n'),
      count: type === 'code' ? (cell.execution_count ?? cell.prompt_number ?? null) : null,
      outputs: type === 'code' ? outputsOf(cell.outputs) : [],
      attachments,
    };
  });
  return { language, cells };
}

// Markdown source → plain text for the index: images keep their alt text, links their text,
// HTML tags go.
const plainMarkdown = (text) => text
  .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, '');

// The printed and returned text of a cell, for search (images are not read).
export function outputText(outputs, limit = OUTPUT_INDEX_CHARS) {
  const text = outputs.filter((output) => output.kind !== 'image').map((output) => output.text.trim()).filter(Boolean).join('\n');
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

export function extractNotebook(bytes) {
  const { language, cells } = readNotebook(bytes);
  const sections = [];
  const headings = [];
  const path = () => headings.filter(Boolean);
  for (const cell of cells) {
    if (cell.type === 'code') {
      const lines = cell.source.split('\n');
      for (const { start, end } of codeBlocks(lines)) {
        const body = lines.slice(start, end).join('\n');
        if (body.trim()) sections.push({ sectionPath: path(), text: body, source: { kind: 'code', language, cell: cell.index, line: start + 1, endLine: end } });
      }
      const printed = outputText(cell.outputs);
      if (printed) sections.push({ sectionPath: path(), text: printed, source: { kind: 'ipynb', cell: cell.index, output: true } });
      continue;
    }
    // Markdown and raw cells: split at headings (outside fenced code), like a Markdown file.
    let lines = [];
    let fence = null;
    const flush = () => {
      const body = plainMarkdown(lines.join('\n')).trim();
      if (body) sections.push({ sectionPath: path(), text: body, source: { kind: 'ipynb', cell: cell.index } });
      lines = [];
    };
    for (const line of cell.source.split('\n')) {
      const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (marker) fence = fence ? null : marker[1][0];
      const heading = !fence && cell.type === 'markdown' && /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (heading) {
        flush();
        const level = heading[1].length;
        headings.length = level;
        headings[level - 1] = plainMarkdown(heading[2]).replace(/[`*_]/g, '').trim();
      } else lines.push(line);
    }
    flush();
  }
  if (!sections.length) throw new KnowledgeError('empty_document', 'Notebook has no text');
  return { sections };
}
