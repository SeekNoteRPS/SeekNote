// Search suggestions built only from the user's own material:
//   1. recent searches (most recent first)
//   2. headings / titles of indexed documents
// Selection rules: dedupe, skip near-duplicates (character-bigram Jaccard ≥ 0.55),
// round-robin across documents (newest first) so no single file dominates, cap at `limit`.

const MIN_LENGTH = 2;
const MAX_LENGTH = 28;
const NEAR_DUPLICATE = 0.55;

const normalize = (text) => text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');

function bigrams(text) {
  const value = normalize(text);
  if (value.length < 2) return new Set([value]);
  const set = new Set();
  for (let index = 0; index < value.length - 1; index += 1) set.add(value.slice(index, index + 2));
  return set;
}

export function similarity(a, b) {
  const left = bigrams(a);
  const right = bigrams(b);
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return shared / (left.size + right.size - shared || 1);
}

const cleanInline = (text) => text
  .replace(/`([^`]*)`/g, '$1')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[*_~]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const usable = (text) => text.length >= MIN_LENGTH && text.length <= MAX_LENGTH && /[\p{L}\p{N}]/u.test(text);

// Candidate phrases from one document: Markdown headings (levels 1–3), else a short
// first line, else a title derived from the file name.
export function extractCandidates(text, fileName = '') {
  const candidates = [];
  for (const line of text.split(/\r?\n/)) {
    const heading = /^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const value = cleanInline(heading[1]);
      if (usable(value)) candidates.push(value);
    }
  }
  if (!candidates.length) {
    const first = text.split(/\r?\n/).map(cleanInline).find(Boolean);
    if (first && usable(first)) candidates.push(first);
  }
  if (!candidates.length && fileName) {
    const title = fileName.replace(/\.[^.]+$/, '').replace(/^\d+[-_ ]+/, '').replace(/[-_]+/g, ' ').trim();
    if (usable(title)) candidates.push(title);
  }
  return candidates;
}

// Headings that say nothing about the content.
const GENERIC = /^(目录|目 录|摘要|引言|前言|概述|总结|小结|结论|附录|参考文献|致谢|contents?|table of contents|abstract|introduction|summary|conclusions?|references|appendix|acknowledg(e)?ments)$/i;
// "1.2.", "3.1.1", "一、", "第三章", "Chapter 2:" → removed from the front of a heading.
const NUMBERING = /^\s*((第[一二三四五六七八九十百\d]+[章节部分篇]|chapter\s+\d+|part\s+\d+)[\s:：.、-]*|[\d一二三四五六七八九十]+([.．、)）]|\s)(\d+[.．]?)*\s*)/i;

// Candidate phrases from a parsed document: its real headings (section paths from PDF font
// sizes, Word heading styles, Markdown #, slide titles, sheet names), most specific level
// first, without numbering and generic titles; else a title from the file name.
export function headingCandidates(sections, fileName = '') {
  const seen = new Set();
  const byLevel = [[], []];
  for (const section of sections) {
    (section.sectionPath ?? []).slice(0, 2).forEach((raw, level) => {
      const value = cleanInline(String(raw).replace(NUMBERING, '')).replace(/[：:。.]+$/, '');
      const key = normalize(value);
      if (!usable(value) || value.length < 3 || GENERIC.test(value) || /^[\d\s.,-]+$/.test(value) || seen.has(key)) return;
      if (fileName && normalize(fileName.replace(/\.[^.]+$/, '')) === key) return;
      seen.add(key);
      byLevel[level].push(value);
    });
  }
  // Second-level headings name concrete topics; first-level ones fill in.
  const picked = [...byLevel[1], ...byLevel[0]].slice(0, 12);
  if (picked.length) return picked;
  const title = fileName.replace(/\.[^.]+$/, '').replace(/^\d+[-_ ]+/, '').replace(/[-_]+/g, ' ').trim();
  return usable(title) ? [title] : [];
}

// Distinct heading candidates over all documents (for "is there anything else to show?").
export function candidateCount(documents = []) {
  return new Set(documents.flatMap((doc) => doc.candidates ?? doc.meta?.candidates ?? []).map(normalize)).size;
}

// documents: [{ id, addedAt, candidates: string[] }]; history: string[] (most recent first)
// round: 0 shows recent searches first; each refresh (round 1, 2, …) shows the next headings,
// starting each document's list further along and the document order one step later.
export function pickSuggestions({ documents = [], history = [], limit = 3, historyLimit = 2, round = 0 }) {
  const picked = [];
  const accept = (text, source) => {
    if (picked.length >= limit) return false;
    if (picked.some((item) => normalize(item.text) === normalize(text) || similarity(item.text, text) >= NEAR_DUPLICATE)) return false;
    picked.push({ text, source });
    return true;
  };

  let fromHistory = 0;
  for (const query of round ? [] : history) {
    if (fromHistory >= historyLimit) break;
    if (accept(query, 'history')) fromHistory += 1;
  }

  const sorted = [...documents].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
  const shift = (list, by) => (list.length ? [...list.slice(by % list.length), ...list.slice(0, by % list.length)] : list);
  const queues = shift(sorted, round).map((doc) => {
    const list = [...(doc.candidates ?? doc.meta?.candidates ?? [])];
    return shift(list, round * Math.max(1, Math.ceil(limit / Math.max(1, sorted.length))));
  });
  while (picked.length < limit && queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      while (queue.length) {
        if (accept(queue.shift(), 'document')) break;
      }
      if (picked.length >= limit) break;
    }
  }
  return picked;
}
