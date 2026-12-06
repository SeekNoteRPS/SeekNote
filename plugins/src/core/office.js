import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { KnowledgeError } from './contracts.js';

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, removeNSPrefix: true, trimValues: false, parseTagValue: false, processEntities: true });
const keyOf = (node) => Object.keys(node).find((key) => key !== ':@');
const children = (node) => node[keyOf(node)] ?? [];
function find(nodes, key) { return nodes.flatMap((node) => keyOf(node) === key ? [node] : Array.isArray(children(node)) ? find(children(node), key) : []); }
function text(nodes) { return nodes.map((node) => keyOf(node) === '#text' ? String(node['#text']) : ['br', 'tab'].includes(keyOf(node)) ? ' ' : Array.isArray(children(node)) ? text(children(node)) : '').join(''); }
const attrs = (node) => node?.[':@'] ?? {};
function archive(bytes) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new KnowledgeError('encrypted_document', 'Office encryption container or legacy format; decrypt or use the original extension');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new KnowledgeError('parse_failed', 'Not an Office ZIP document');
  let size = 0;
  return unzipSync(bytes, { filter: (entry) => {
    size += entry.originalSize;
    if (size > 64 * 1024 ** 2 || entry.originalSize > 16 * 1024 ** 2) throw new KnowledgeError('file_too_large', 'Expanded Office document exceeds safety limit');
    return /\.xml$|\.rels$/.test(entry.name);
  } });
}
function xml(zip, path) {
  if (!zip[path]) throw new KnowledgeError('parse_failed', `Missing ${path}`);
  const value = strFromU8(zip[path]);
  if (/<!DOCTYPE|<!ENTITY/i.test(value) || XMLValidator.validate(value) !== true) throw new KnowledgeError('parse_failed', `Invalid XML: ${path}`);
  return parser.parse(value);
}
function section(sectionPath, content, source) { return { sectionPath, text: content.trim(), source }; }
function tableRows(node) { return find(children(node), 'tr').map((row) => children(row).filter((cell) => keyOf(cell) === 'tc').map((cell) => find(children(cell), 'p').map((p) => text(children(p))).join(' ').trim())); }

export function extractDocx(bytes) {
  const zip = archive(bytes);
  const body = find(xml(zip, 'word/document.xml'), 'body')[0];
  if (!body) throw new KnowledgeError('parse_failed', 'Word body missing');
  const sections = []; const headings = []; let paragraph = 0; let table = 0;
  for (const block of children(body)) {
    if (keyOf(block) === 'p') {
      paragraph++;
      const value = text(children(block)).trim();
      const style = attrs(find(children(block), 'pStyle')[0])['@_val'] ?? '';
      const outline = attrs(find(children(block), 'outlineLvl')[0])['@_val'];
      const level = Number(style.match(/(?:heading|标题)\s*([1-9])/i)?.[1] ?? (outline !== undefined ? Number(outline) + 1 : 0));
      if (level) { headings.length = level - 1; headings[level - 1] = value; }
      if (value) sections.push(section(headings.filter(Boolean), value, { kind: 'docx', paragraph }));
    } else if (keyOf(block) === 'tbl') {
      table++;
      const rows = tableRows(block); const header = rows[0] ?? [];
      rows.forEach((row, index) => sections.push(section(headings.filter(Boolean), `${headings.filter(Boolean).join(' > ')}\n${row.map((v, c) => `${header[c] || `Column ${c + 1}`}: ${v}`).join(' | ')}`, { kind: 'docx', table, row: index + 1 })));
    }
  }
  return { sections };
}

export function extractPptx(bytes) {
  const zip = archive(bytes);
  const presentation = xml(zip, 'ppt/presentation.xml');
  const rels = find(xml(zip, 'ppt/_rels/presentation.xml.rels'), 'Relationship');
  const relationships = new Map(rels.map((r) => [attrs(r)['@_Id'], attrs(r)['@_Target']]));
  const sections = [];
  find(presentation, 'sldId').forEach((slide, index) => {
    const target = relationships.get(attrs(slide)['@_id']);
    // With namespace removal both numeric id and r:id can collide. Resolve using preserved relation attributes below.
    const raw = strFromU8(zip['ppt/presentation.xml']);
    const relation = [...raw.matchAll(/<p:sldId\b[^>]*\br:id=["']([^"']+)["'][^>]*\/?\s*>/g)][index]?.[1];
    const path = relationships.get(relation) ?? target;
    if (!path || path.includes('..') || /^https?:/i.test(path)) throw new KnowledgeError('parse_failed', 'Invalid slide relationship');
    const nodes = xml(zip, path.startsWith('/') ? path.slice(1) : `ppt/${path}`);
    const shapes = find(nodes, 'sp');
    const titleShape = shapes.find((s) => find(children(s), 'ph').some((p) => ['title', 'ctrTitle'].includes(attrs(p)['@_type'])));
    const title = titleShape ? find(children(titleShape), 'p').map((p) => text(children(p))).join(' ').trim() : '';
    const lines = find(nodes, 'p').map((p) => text(children(p)).trim()).filter(Boolean);
    if (lines.length) sections.push(section(title ? [title] : [], lines.join('\n'), { kind: 'pptx', slide: index + 1 }));
  });
  return { sections };
}

export function extractXlsx(bytes) {
  const zip = archive(bytes);
  const rels = new Map(find(xml(zip, 'xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [attrs(r)['@_Id'], attrs(r)['@_Target']]));
  const strings = zip['xl/sharedStrings.xml'] ? find(xml(zip, 'xl/sharedStrings.xml'), 'si').map((s) => text(children(s))) : [];
  const workbook = strFromU8(zip['xl/workbook.xml'] ?? new Uint8Array());
  const ordered = [...workbook.matchAll(/<(?:\w+:)?sheet\b([^>]+)\/?\s*>/g)];
  const sheets = find(xml(zip, 'xl/workbook.xml'), 'sheet');
  const sections = [];
  sheets.forEach((sheet, index) => {
    const name = attrs(sheet)['@_name'];
    const rid = ordered[index]?.[1].match(/\br:id=["']([^"']+)["']/)?.[1];
    const path = rels.get(rid);
    if (!path || path.includes('..') || /^https?:/i.test(path)) throw new KnowledgeError('parse_failed', 'Invalid sheet relationship');
    const rows = find(xml(zip, path.startsWith('/') ? path.slice(1) : `xl/${path}`), 'row');
    let headers = new Map();
    rows.forEach((row) => {
      const cells = children(row).filter((c) => keyOf(c) === 'c');
      if (!cells.length) return;
      const warnings = [];
      const values = cells.map((cell) => {
        const a = attrs(cell); const address = a['@_r'];
        const formula = find(children(cell), 'f');
        const v = find(children(cell), 'v');
        let value = a['@_t'] === 'inlineStr' ? text(find(children(cell), 'is')) : text(v);
        if (a['@_t'] === 's') value = strings[Number(value)] ?? '';
        if (a['@_t'] === 'b') value = value === '1' ? 'TRUE' : 'FALSE';
        if (formula.length && (!v.length || !value)) { value = '[formula cached value unavailable]'; warnings.push(address); }
        return { address, column: address?.replace(/\d+$/, ''), value };
      });
      if (!values.some((c) => c.value.trim())) return;
      if (!headers.size && values.filter((c) => c.value.trim()).length >= 2) headers = new Map(values.filter((c) => c.value.trim()).map((c) => [c.column, c.value]));
      const range = `${values[0].address}:${values.at(-1).address}`;
      sections.push(section([name], values.map((c) => `${headers.get(c.column) || c.column} (${c.address}): ${c.value}`).join(' | '), { kind: 'xlsx', sheet: name, range, row: Number(attrs(row)['@_r']), ...(warnings.length ? { warning: `formula_missing:${warnings.join(',')}` } : {}) }));
    });
  });
  return { sections };
}

