import { KnowledgeError } from './contracts.js';

// Small-to-Big chunking.
//   parent  800–1024 tokens, cut only at first/second-level heading boundaries; the unit that
//           is shown to the reader.
//   child   200–256 tokens inside one parent, cut at paragraph and sentence boundaries, 30
//           tokens of overlap with the previous child; the unit that is embedded and matched.
// Atomic units (tables, code, formulas) are never split: an atomic unit is one child, and one
// larger than a parent becomes its own parent.
// Each child carries clean_content (display) and indexed_text: the breadcrumb
// "[file → heading 1 → heading 2] " + content, so pronouns keep their subject when embedded.
export const LIMITS = { parentMax: 1024, parentMin: 800, childMax: 256, childMin: 200, overlap: 30 };

const SENTENCE = /(?<=[。！？!?；;])|(?<=[.](?=\s))|\n/u;

function sentences(text) {
  return text.split(SENTENCE).map((part) => part.trim()).filter(Boolean);
}

// Hard split for a single sentence longer than the child limit (rare: tables of words, URLs).
function splitLong(text, tokens, max) {
  const pieces = Math.ceil(tokens / max);
  const size = Math.ceil([...text].length / pieces);
  const chars = [...text];
  const out = [];
  for (let at = 0; at < chars.length; at += size) out.push(chars.slice(at, at + size).join(''));
  return out;
}

// Units → sentence pieces with token counts, keeping source per piece.
function pieces(unit, count, max) {
  if (unit.atomic) return [{ text: unit.text, tokens: count(unit.text), atomic: true, source: unit.source }];
  const out = [];
  for (const sentence of sentences(unit.text)) {
    const tokens = count(sentence);
    if (tokens <= max) out.push({ text: sentence, tokens, source: unit.source, paragraphStart: out.length === 0 });
    else for (const part of splitLong(sentence, tokens, max)) out.push({ text: part, tokens: count(part), source: unit.source });
  }
  if (out[0]) out[0].paragraphStart = true;
  return out;
}

const groupKey = (path) => JSON.stringify(path.slice(0, 2));

// Sentences back into text: no space between CJK sentences, one space otherwise.
const CJK_END = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]$/u;
const CJK_START = /^[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/u;
function joinText(parts) {
  return parts.reduce((text, part) => (!text ? part : text + (CJK_END.test(text) || CJK_START.test(part) ? '' : ' ') + part), '');
}

function mergeSource(list) {
  const sources = list.map((piece) => piece.source).filter(Boolean);
  if (!sources.length) return undefined;
  const first = sources[0];
  const pages = [...new Set(sources.map((s) => s.page).filter((p) => p !== undefined))];
  const boxes = sources.filter((s) => s.page === first.page && s.bbox).map((s) => s.bbox);
  const bbox = boxes.length ? [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))] : undefined;
  const merged = { ...first };
  if (pages.length > 1) merged.pages = pages;
  if (bbox) merged.bbox = bbox;
  // All page-level boxes of the child (for multi-box highlights on the first page).
  if (boxes.length > 1) merged.boxes = boxes;
  const warnings = [...new Set(sources.map((s) => s.warning).filter(Boolean))];
  if (warnings.length) merged.warning = warnings.join(';');
  return merged;
}

export function breadcrumb(fileName, sectionPath) {
  return [fileName, ...sectionPath.slice(0, 2)].join(' → ');
}

export function buildHierarchy({ fileName, units, countTokens, limits = LIMITS }) {
  const { parentMax, childMax, childMin, overlap } = limits;
  if (!units.length) throw new KnowledgeError('empty_document', fileName);
  // 0. A non-atomic paragraph longer than a parent is split at sentence boundaries first.
  const fitted = units.flatMap((unit) => {
    if (unit.atomic || countTokens(unit.text) <= parentMax) return [unit];
    const out = [];
    let part = [];
    let size = 0;
    for (const sentence of sentences(unit.text)) {
      const tokens = countTokens(sentence);
      if (part.length && size + tokens > parentMax) { out.push({ ...unit, text: joinText(part) }); part = []; size = 0; }
      part.push(sentence);
      size += tokens;
    }
    if (part.length) out.push({ ...unit, text: joinText(part) });
    return out;
  });
  // 1. Parents: consecutive units of one heading group, up to parentMax tokens.
  const parents = [];
  let current = null;
  const close = () => { if (current?.units.length) parents.push(current); current = null; };
  for (const unit of fitted) {
    const tokens = countTokens(unit.text);
    const key = groupKey(unit.sectionPath);
    if (current && (current.key !== key || current.tokens + tokens > parentMax)) close();
    current ??= { key, sectionPath: unit.sectionPath.slice(0, 2), units: [], tokens: 0 };
    current.units.push(unit);
    current.tokens += tokens;
    if (unit.atomic && tokens > parentMax) close();
  }
  close();

  // 2. Children: sentence pieces packed to childMin–childMax, with ~overlap tokens carried over.
  const result = { parents: [], children: [] };
  parents.forEach((parent, parentIndex) => {
    const all = parent.units.flatMap((unit) => pieces(unit, countTokens, childMax).map((piece) => ({ ...piece, sectionPath: unit.sectionPath })));
    const children = [];
    let buffer = [];
    let size = 0;
    const emit = () => {
      if (!buffer.length) return;
      children.push(buffer);
      // Overlap: trailing non-atomic sentences of this child that fit in `overlap` tokens.
      const carry = [];
      let carried = 0;
      for (let i = buffer.length - 1; i >= 0 && !buffer[i].atomic; i--) {
        if (carried + buffer[i].tokens > overlap) break;
        carry.unshift({ ...buffer[i], overlap: true });
        carried += buffer[i].tokens;
      }
      buffer = carry;
      size = carried;
    };
    for (const piece of all) {
      if (piece.atomic) {
        if (buffer.some((p) => !p.overlap)) emit();
        buffer = [piece];
        size = piece.tokens;
        emit();
        buffer = [];
        size = 0;
        continue;
      }
      // Close at a paragraph boundary once the minimum is reached, before exceeding the max, and
      // always at a physical page break, so a child's page number (and box) is exact.
      const fresh = buffer.some((p) => !p.overlap);
      const lastPage = buffer.filter((p) => !p.overlap).at(-1)?.source?.page;
      const pageBreak = fresh && lastPage !== undefined && piece.source?.page !== undefined && piece.source.page !== lastPage;
      if (pageBreak) { emit(); buffer = []; size = 0; }
      if (fresh && !pageBreak && (size + piece.tokens > childMax || (piece.paragraphStart && size >= childMin))) emit();
      buffer.push(piece);
      size += piece.tokens;
    }
    if (buffer.some((p) => !p.overlap)) emit();

    const parentId = `p${parentIndex}`;
    const text = parent.units.map((unit) => unit.text).join('\n\n');
    result.parents.push({ id: parentId, ord: parentIndex, sectionPath: parent.sectionPath, content: text, tokens: parent.tokens, source: mergeSource(parent.units) });
    children.forEach((list, childIndex) => {
      const clean = list.some((p) => p.atomic) ? list.map((piece) => piece.text).join('\n') : joinText(list.map((piece) => piece.text));
      const sectionPath = list.find((p) => !p.overlap)?.sectionPath ?? parent.sectionPath;
      result.children.push({
        id: `${parentId}c${childIndex}`,
        parentId,
        ord: result.children.length,
        sectionPath,
        clean,
        indexed: `[${breadcrumb(fileName, sectionPath)}] ${clean}`,
        tokens: list.reduce((sum, piece) => sum + piece.tokens, 0),
        atomic: list.some((p) => p.atomic),
        source: mergeSource(list.filter((p) => !p.overlap).length ? list.filter((p) => !p.overlap) : list),
      });
    });
  });
  if (!result.children.length) throw new KnowledgeError('empty_document', fileName);
  return result;
}
