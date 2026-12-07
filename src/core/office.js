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

// ---------- Slide preview (reader only; not used for indexing) ----------
// Slide size, and per slide its text boxes and pictures with positions as fractions of the
// slide (placeholders without their own position take it from the slide layout), font sizes
// in points, and picture bytes with their MIME type. Pictures are capped in size and count.
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
const MAX_PICTURE_BYTES = 8 * 1024 ** 2;
const MAX_PICTURES = 400;
function previewArchive(bytes) {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new KnowledgeError('parse_failed', 'Not an Office ZIP document');
  let size = 0;
  return unzipSync(bytes, { filter: (entry) => {
    const media = /^ppt\/media\/[^/]+\.([a-z0-9]+)$/i.exec(entry.name);
    if (!/\.xml$|\.rels$/.test(entry.name) && !(media && IMAGE_TYPES[media[1].toLowerCase()] && entry.originalSize <= MAX_PICTURE_BYTES)) return false;
    size += entry.originalSize;
    if (size > 160 * 1024 ** 2) throw new KnowledgeError('file_too_large', 'Expanded presentation exceeds preview limit');
    return true;
  } });
}
const resolvePart = (base, target) => {
  if (!target || /^[a-z]+:/i.test(target)) return null;
  const parts = (target.startsWith('/') ? target.slice(1) : `${base.split('/').slice(0, -1).join('/')}/${target}`).split('/');
  const out = [];
  for (const part of parts) { if (part === '..') out.pop(); else if (part && part !== '.') out.push(part); }
  return out.join('/');
};
const relsOf = (zip, part) => {
  const path = `${part.split('/').slice(0, -1).join('/')}/_rels/${part.split('/').at(-1)}.rels`;
  return zip[path] ? new Map(find(xml(zip, path), 'Relationship').map((r) => [attrs(r)['@_Id'], { target: resolvePart(part, attrs(r)['@_Target']), type: attrs(r)['@_Type'] ?? '' }])) : new Map();
};
function boxOf(node) {
  const xfrm = find(children(node), 'xfrm')[0];
  if (!xfrm) return null;
  const off = attrs(find(children(xfrm), 'off')[0]);
  const ext = attrs(find(children(xfrm), 'ext')[0]);
  if (off['@_x'] === undefined || ext['@_cx'] === undefined) return null;
  return [Number(off['@_x']), Number(off['@_y']), Number(ext['@_cx']), Number(ext['@_cy'])];
}
const placeholderOf = (shape) => { const ph = find(children(shape), 'ph')[0]; return ph ? { type: attrs(ph)['@_type'] ?? 'body', idx: attrs(ph)['@_idx'] ?? null } : null; };
function layoutBoxes(zip, layoutPart) {
  const boxes = [];
  if (!layoutPart || !zip[layoutPart]) return boxes;
  for (const shape of find(xml(zip, layoutPart), 'sp')) {
    const ph = placeholderOf(shape);
    const box = boxOf(shape);
    if (ph && box) boxes.push({ ...ph, box });
  }
  return boxes;
}
function paragraphsOf(shape) {
  return find(children(shape), 'p').map((p) => {
    const size = find(children(p), 'rPr').map((r) => Number(attrs(r)['@_sz'])).find((v) => v > 0);
    const level = Number(attrs(find(children(p), 'pPr')[0])['@_lvl'] ?? 0);
    return { text: text(children(p)).trim(), size: size ? size / 100 : null, level };
  }).filter((p) => p.text);
}
export function extractPptxPreview(bytes) {
  const zip = previewArchive(bytes);
  const presentationPart = 'ppt/presentation.xml';
  const presentation = xml(zip, presentationPart);
  const sz = attrs(find(presentation, 'sldSz')[0]);
  const width = Number(sz['@_cx']) || 12192000;
  const height = Number(sz['@_cy']) || 6858000;
  const rels = relsOf(zip, presentationPart);
  const raw = strFromU8(zip[presentationPart]);
  const order = [...raw.matchAll(/<p:sldId\b[^>]*\br:id=["']([^"']+)["'][^>]*\/?\s*>/g)].map((m) => m[1]);
  const frac = ([x, y, w, h]) => [x / width, y / height, w / width, h / height].map((v) => Math.round(v * 10000) / 10000);
  let pictureCount = 0;
  const slides = order.map((rid, index) => {
    const part = rels.get(rid)?.target;
    if (!part || !zip[part]) return { number: index + 1, texts: [], pictures: [] };
    const nodes = xml(zip, part);
    const slideRels = relsOf(zip, part);
    const layout = [...slideRels.values()].find((r) => r.type.endsWith('/slideLayout'))?.target;
    const inherited = layoutBoxes(zip, layout);
    const texts = [];
    for (const shape of find(nodes, 'sp')) {
      const paragraphs = paragraphsOf(shape);
      if (!paragraphs.length) continue;
      const ph = placeholderOf(shape);
      const own = boxOf(shape);
      const from = !own && ph ? (inherited.find((b) => ph.idx !== null && b.idx === ph.idx) ?? inherited.find((b) => b.type === ph.type || (['title', 'ctrTitle'].includes(ph.type) && ['title', 'ctrTitle'].includes(b.type)))) : null;
      const box = own ?? from?.box ?? null;
      texts.push({ title: Boolean(ph && ['title', 'ctrTitle'].includes(ph.type)), box: box ? frac(box) : null, paragraphs });
    }
    const pictures = [];
    for (const pic of find(nodes, 'pic')) {
      if (pictureCount >= MAX_PICTURES) break;
      const embed = attrs(find(children(pic), 'blip')[0])['@_embed'];
      const target = slideRels.get(embed)?.target;
      const ext = /\.([a-z0-9]+)$/i.exec(target ?? '')?.[1]?.toLowerCase();
      if (!target || !zip[target] || !IMAGE_TYPES[ext]) continue;
      const box = boxOf(pic);
      pictures.push({ box: box ? frac(box) : [0.1, 0.25, 0.8, 0.65], mime: IMAGE_TYPES[ext], bytes: zip[target], alt: attrs(find(children(pic), 'cNvPr')[0])['@_descr'] ?? '' });
      pictureCount += 1;
    }
    return { number: index + 1, texts, pictures };
  });
  // Points per slide width, so the page can scale font sizes with the slide.
  return { width, height, widthPt: width / 12700, slides };
}
