import { useCallback, useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../lib/format.js';

// Matches marked in the visible preview, in reading order, and a cursor over them: previous /
// next scroll the match into the middle of the window and mark it as current. Each format marks
// its matches with its own element (PDF boxes, Word paragraphs, sheet rows, slides, code lines,
// text passages); consecutive code lines form one match.
const SELECTORS = {
  pdf: '.reader-box',
  docx: '.docx-hit',
  sheet: 'tr.is-hit',
  slides: '.slide.is-hit',
  code: '.code-view li.is-hit',
  notebook: '.nb-cell.is-hit',
  text: '.text-passage.is-target',
};
// PDF boxes and Word blocks carry data-hit: the index of their passage in target.hits (the
// opened card's passages first, then this document's other results, in rank order). Those
// count once per passage (its first box or block) and in that order, so the match the reader
// opened at is "1 / n" and "next" follows the result list. Other formats count in reading order.
const ranked = (list) => list[0]?.dataset.hit !== undefined;
function collect(root, kind) {
  const selector = SELECTORS[kind];
  if (!root || !selector) return [];
  let nodes = [...root.querySelectorAll(selector)];
  if (kind === 'code') nodes = nodes.filter((node) => !node.previousElementSibling?.classList.contains('is-hit'));
  const top = (node) => node.getBoundingClientRect().top;
  nodes.sort((a, b) => top(a) - top(b));
  if (!ranked(nodes)) return nodes;
  const first = new Map();
  for (const node of nodes) if (!first.has(node.dataset.hit)) first.set(node.dataset.hit, node);
  return [...first.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([, node]) => node);
}

// The match the reader opened at is already the current one: once the document is shown
// (`revealed`) it is marked and counted ("1 / n"), without scrolling. Ranked matches: the
// first one. Reading order: the first match not above the top of the window (viewers open
// with the first match centred). Previous / next go on from there.
export function useHits(scrollRef, kind, active, revealed = true) {
  const [state, setState] = useState({ index: -1, count: 0 });
  const nodes = useRef([]);
  const shown = useRef(revealed);
  shown.current = revealed;
  const mark = (list, index) => {
    list.forEach((node) => node.classList.remove('is-current-hit'));
    list[index]?.classList.add('is-current-hit');
  };
  // Index of the opened match: the first ranked one, else the first that ends below the top
  // of the scroll area.
  const nearest = (root, list) => {
    if (ranked(list)) return 0;
    const top = root.getBoundingClientRect().top;
    const index = list.findIndex((node) => node.getBoundingClientRect().bottom > top + 1);
    return index < 0 ? list.length - 1 : index;
  };
  useEffect(() => {
    const root = scrollRef.current;
    nodes.current = [];
    setState({ index: -1, count: 0 });
    if (!root || !active) return undefined;
    let frame = 0;
    const read = () => {
      frame = 0;
      const list = collect(root, kind);
      const same = list.length === nodes.current.length && list.every((node, i) => node === nodes.current[i]);
      if (!same) nodes.current = list;
      setState((old) => {
        if (old.index < 0 && shown.current && list.length) {
          const index = nearest(root, list);
          mark(list, index);
          return { index, count: list.length };
        }
        if (same) return old;
        return { index: Math.min(old.index, list.length - 1), count: list.length };
      });
    };
    const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(read); });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    read();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [scrollRef, kind, active]); // eslint-disable-line react-hooks/exhaustive-deps
  // Shown now: select the match in view.
  useEffect(() => {
    const root = scrollRef.current;
    const list = nodes.current;
    if (!revealed || !root || !list.length) return;
    setState((old) => {
      if (old.index >= 0) return old;
      const index = nearest(root, list);
      mark(list, index);
      return { index, count: list.length };
    });
  }, [revealed, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback((step) => {
    const list = nodes.current;
    if (!list.length) return;
    setState((old) => {
      const index = old.index < 0 ? (step > 0 ? 0 : list.length - 1) : (old.index + step + list.length) % list.length;
      mark(list, index);
      list[index].scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      return { index, count: list.length };
    });
  }, []);
  return { ...state, next: () => go(1), previous: () => go(-1) };
}
