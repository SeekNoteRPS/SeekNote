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

// documents: [{ id, addedAt, candidates: string[] }]; history: string[] (most recent first)
export function pickSuggestions({ documents = [], history = [], limit = 3, historyLimit = 2 }) {
  const picked = [];
  const accept = (text, source) => {
    if (picked.length >= limit) return false;
    if (picked.some((item) => normalize(item.text) === normalize(text) || similarity(item.text, text) >= NEAR_DUPLICATE)) return false;
    picked.push({ text, source });
    return true;
  };

  let fromHistory = 0;
  for (const query of history) {
    if (fromHistory >= historyLimit) break;
    if (accept(query, 'history')) fromHistory += 1;
  }

  const queues = [...documents]
    .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0))
    .map((doc) => [...doc.candidates]);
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
