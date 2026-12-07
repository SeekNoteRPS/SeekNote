// Highlight ranges inside a parent paragraph:
//   'hit'   sentences of the matched child chunks (located sentence by sentence, because the
//           child text was re-joined during chunking)
//   'term'  query keywords (case-insensitive), for keyword-stage results
// Returns segments [{ text, kind: null | 'hit' | 'term' }] covering the whole text.
const SENTENCE = /(?<=[。！？!?；;])|(?<=[.](?=\s))|\n/u;

function rangesOf(text, needle, kind, insensitive = false) {
  const out = [];
  if (!needle) return out;
  const haystack = insensitive ? text.toLowerCase() : text;
  const target = insensitive ? needle.toLowerCase() : needle;
  let at = haystack.indexOf(target);
  while (at !== -1) {
    out.push([at, at + target.length, kind]);
    at = haystack.indexOf(target, at + target.length);
  }
  return out;
}

export function highlight(text, { hits = [], terms = [] } = {}) {
  const ranges = [];
  for (const hit of hits) {
    for (const sentence of hit.split(SENTENCE).map((s) => s.trim()).filter((s) => s.length >= 4)) ranges.push(...rangesOf(text, sentence, 'hit'));
  }
  for (const term of terms) if (term.length >= 2) ranges.push(...rangesOf(text, term, 'term', true));
  // Paint 'term' first so 'hit' wins where they overlap.
  const marks = new Array(text.length).fill(null);
  for (const [start, end, kind] of ranges.sort((a, b) => (a[2] === b[2] ? 0 : a[2] === 'term' ? -1 : 1))) {
    for (let i = start; i < end; i++) marks[i] = kind;
  }
  const segments = [];
  for (let i = 0; i < text.length; i++) {
    const last = segments.at(-1);
    if (last && last.kind === marks[i]) last.text += text[i];
    else segments.push({ text: text[i], kind: marks[i] });
  }
  return segments;
}

// Index of the first highlighted character (used to start a long excerpt near the match).
export const firstMark = (segments) => {
  let at = 0;
  for (const segment of segments) { if (segment.kind) return at; at += segment.text.length; }
  return -1;
};

// A passage whose first highlight sits deep inside starts at that highlight's sentence instead
// (after a leading "…"), so the match shows in a collapsed excerpt. The cut is made in the text,
// not by scrolling, so the excerpt is identical collapsed and expanded: only its height changes.
const BOUNDARY = /[。！？!?；;\n]|[.](?=\s)/gu;
export function trimLead(segments, { lead = 80, context = 40 } = {}) {
  const at = firstMark(segments);
  if (at <= lead) return segments;
  const text = segments.map((segment) => segment.text).join('');
  let start = 0;
  for (const match of text.slice(0, at).matchAll(BOUNDARY)) start = match.index + match[0].length;
  if (at - start > lead) {
    // One very long sentence: keep a few words before the match, cut at a space when there is one.
    start = at - context;
    const space = text.slice(start, at).search(/\s/);
    if (space >= 0 && space < context - 8) start += space + 1;
  }
  while (start < at && /\s/.test(text[start])) start += 1;
  if (start <= 0) return segments;
  const out = [{ text: '…', kind: null }];
  let offset = 0;
  for (const segment of segments) {
    const end = offset + segment.text.length;
    if (end > start) out.push(offset >= start ? segment : { ...segment, text: segment.text.slice(start - offset) });
    offset = end;
  }
  return out;
}
