// Hybrid retrieval funnel (pure parts; the store and the models are injected by the engine).
//   1. query vector (768, normalized)
//   2. vector Top-20  +  BM25 Top-20
//   3. Reciprocal Rank Fusion: score(d) = Σ 1 / (k + rank), k = 60; a list that misses d adds 0
//   4. cross-encoder over the fused Top-10, sigmoid scores, drop < 0.35, keep Top-5
// Hits that share a parent paragraph become one card with several highlighted sentences.
// rerank / rerankTokens: the cross-encoder scores the fused Top-10 with pairs capped at 320
// tokens (a child is ≤ 256 + breadcrumb): ~150 ms on a GPU instead of ~300 ms for 15 × 1024.
export const FUNNEL = { vector: 20, lexical: 20, fused: 15, rerank: 10, rerankTokens: 320, final: 5, rrfK: 60, threshold: 0.35, spread: 0.25, fallback: 3, floor: 0.1 };

// Questions that look like code (identifiers, calls, operators, keywords) may be answered by
// source files; for everything else documents come first: code passages are full of English
// identifiers and otherwise win keyword and vector matches against prose.
const CODE_QUERY = /[A-Za-z_]\w*\(|[{}[\];=<>]|=>|::|\b(def|class|function|import|return|const|let|var|async|await|public|static|void|struct|fn)\b|\b[a-z]+[A-Z]\w*\b|\b\w+_\w+\b|\.(js|ts|py|java|cpp|go|rs)\b/;
export const isCodeQuery = (text) => CODE_QUERY.test(text);
export const CODE_WEIGHT = 0.55;
const isCode = (row) => row.source?.kind === 'code';
// Fused candidates → balanced candidates: code down-weighted for prose questions, and at most
// `perDocument` passages from one document, so a single long file can't fill the list.
export function balance(rows, query, { perDocument = 4, limit = FUNNEL.fused } = {}) {
  const prose = !isCodeQuery(query);
  const weighted = rows.map((row) => ({ ...row, score: prose && isCode(row) ? row.score * CODE_WEIGHT : row.score }));
  weighted.sort((a, b) => b.score - a.score);
  const perDoc = new Map();
  const out = [];
  for (const row of weighted) {
    const count = perDoc.get(row.docId) ?? 0;
    if (count >= perDocument) continue;
    perDoc.set(row.docId, count + 1);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}
export function fuseCandidates(store, query, vectorHits, lexicalHits) {
  const fused = rrf([vectorHits.map((hit) => hit.rowid), lexicalHits.map((hit) => hit.rowid)]).slice(0, FUNNEL.fused * 3);
  const byId = new Map(fused.map((entry) => [entry.id, entry]));
  const rows = store.children([...byId.keys()]).map((row) => {
    const entry = byId.get(row.rowid);
    return { ...row, score: entry.score, ranks: entry.ranks };
  });
  return balance(rows, query);
}

// Cross-encoder scores for prose questions: code passages count less there too.
export const weighScores = (rows, scores, query) => (isCodeQuery(query) ? scores : scores.map((score, index) => (isCode(rows[index]) ? score * 0.8 : score)));

export function rrf(lists, k = FUNNEL.rrfK) {
  const scores = new Map();
  lists.forEach((list, listIndex) => {
    list.forEach((id, index) => {
      const entry = scores.get(id) ?? { id, score: 0, ranks: Array(lists.length).fill(null) };
      entry.score += 1 / (k + index + 1);
      entry.ranks[listIndex] = index + 1;
      scores.set(id, entry);
    });
  });
  return [...scores.values()].sort((a, b) => b.score - a.score || a.id - b.id);
}

// Cross-encoder scores → kept hits, best first. When nothing clears the threshold, the closest
// `fallback` hits above `floor` are kept anyway (labelled low), so a vague query still shows
// where to look instead of an empty list; `weak` marks that case.
export function applyRerank(candidates, scores, { threshold = FUNNEL.threshold, limit = FUNNEL.final, spread = FUNNEL.spread, fallback = FUNNEL.fallback, floor = FUNNEL.floor } = {}) {
  const ranked = candidates
    .map((candidate, index) => ({ ...candidate, relevance: scores[index] }))
    .sort((a, b) => b.relevance - a.relevance);
  // Above the threshold, and not far below the best one: a clear answer isn't padded with
  // loosely related passages.
  const best = ranked[0]?.relevance ?? 0;
  const strong = ranked.filter((candidate) => candidate.relevance >= threshold && candidate.relevance >= best - spread).slice(0, limit);
  if (strong.length) return strong;
  const weak = ranked.filter((candidate) => candidate.relevance >= floor).slice(0, fallback);
  weak.weak = weak.length > 0;
  return weak;
}

export function relevanceLabel(hit) {
  if (hit.relevance === undefined) return hit.lexical ? 'keyword' : 'related';
  if (hit.relevance >= 0.8) return 'high';
  if (hit.relevance >= 0.55) return 'medium';
  return 'low';
}

// Ranked child hits → cards, one per parent paragraph, in the order of each card's best hit.
export function toCards(hits) {
  const cards = new Map();
  for (const hit of hits) {
    const card = cards.get(hit.parentId);
    const entry = { rowid: hit.rowid, clean: hit.clean, source: hit.source, relevance: hit.relevance, score: hit.score };
    if (card) { card.hits.push(entry); continue; }
    cards.set(hit.parentId, {
      parentId: hit.parentId, docId: hit.docId, fileName: hit.fileName, format: hit.format,
      sectionPath: hit.parentPath ?? hit.sectionPath ?? [], content: hit.parentContent,
      page: hit.source?.page, source: hit.source, label: relevanceLabel(hit), relevance: hit.relevance, score: hit.score,
      lexical: Boolean(hit.lexical), hits: [entry],
    });
  }
  return [...cards.values()];
}
