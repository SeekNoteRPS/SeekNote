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
function collect(root, kind) {
  const selector = SELECTORS[kind];
  if (!root || !selector) return [];
  let nodes = [...root.querySelectorAll(selector)];
  if (kind === 'code') nodes = nodes.filter((node) => !node.previousElementSibling?.classList.contains('is-hit'));
  // PDF: a passage is drawn as several line boxes; its first box stands for it.
  if (kind === 'pdf') { const seen = new Set(); nodes = nodes.filter((node) => { const key = `${node.closest('[data-page]')?.dataset.page}:${node.dataset.hit}`; if (seen.has(key)) return false; seen.add(key); return true; }); }
  const top = (node) => node.getBoundingClientRect().top;
  return nodes.sort((a, b) => top(a) - top(b));
}

export function useHits(scrollRef, kind, active) {
  const [state, setState] = useState({ index: -1, count: 0 });
  const nodes = useRef([]);
  useEffect(() => {
    const root = scrollRef.current;
    nodes.current = [];
    setState({ index: -1, count: 0 });
    if (!root || !active) return undefined;
    let frame = 0;
    const read = () => {
      frame = 0;
      const list = collect(root, kind);
      if (list.length === nodes.current.length && list.every((node, i) => node === nodes.current[i])) return;
      nodes.current = list;
      setState((old) => ({ index: Math.min(old.index, list.length - 1), count: list.length }));
    };
    const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(read); });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    read();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [scrollRef, kind, active]);

  const go = useCallback((step) => {
    const list = nodes.current;
    if (!list.length) return;
    setState((old) => {
      const index = old.index < 0 ? (step > 0 ? 0 : list.length - 1) : (old.index + step + list.length) % list.length;
      list.forEach((node) => node.classList.remove('is-current-hit'));
      const node = list[index];
      node.classList.add('is-current-hit');
      node.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      return { index, count: list.length };
    });
  }, []);
  return { ...state, next: () => go(1), previous: () => go(-1) };
}
