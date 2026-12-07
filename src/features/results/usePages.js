import { useCallback, useEffect, useState } from 'react';
import { prefersReducedMotion } from '../../lib/format.js';

// Pages of the preview in view: every element marked [data-page] inside the visible pane
// (PDF pages, Word pages, slides). Tracks the page at the upper third of the scroller and
// scrolls to a page on request. Pages may appear later (async rendering); the list is re-read
// whenever the pane's content changes.
const pageNodes = (root) => [...(root?.querySelectorAll('.reader-pane:not([hidden]) [data-page]') ?? [])];
const offsetIn = (scroller, node) => scroller.scrollTop + node.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
const GAP = 16;

export function usePages(scrollRef, active) {
  const [state, setState] = useState({ page: 0, pages: 0 });
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !active) { setState({ page: 0, pages: 0 }); return undefined; }
    let frame = 0;
    const read = () => {
      frame = 0;
      const nodes = pageNodes(scroller);
      if (!nodes.length) { setState((old) => (old.pages ? { page: 0, pages: 0 } : old)); return; }
      const line = scroller.getBoundingClientRect().top + scroller.clientHeight / 3;
      // Last page whose top is above the reading line (binary search: pages are in order).
      let low = 0;
      let high = nodes.length - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (nodes[mid].getBoundingClientRect().top <= line) low = mid; else high = mid - 1;
      }
      const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const page = atEnd ? nodes.length : low + 1;
      setState((old) => (old.page === page && old.pages === nodes.length ? old : { page, pages: nodes.length }));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(read); };
    scroller.addEventListener('scroll', schedule, { passive: true });
    const mutations = new MutationObserver(schedule);
    mutations.observe(scroller, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-page'] });
    const resize = new ResizeObserver(schedule);
    resize.observe(scroller);
    schedule();
    return () => { cancelAnimationFrame(frame); scroller.removeEventListener('scroll', schedule); mutations.disconnect(); resize.disconnect(); };
  }, [scrollRef, active]);

  // Adjacent pages glide; far jumps are instant (a smooth scroll over 100 pages is just noise).
  const go = useCallback((number) => {
    const scroller = scrollRef.current;
    const nodes = pageNodes(scroller);
    const target = nodes[Math.max(1, Math.min(nodes.length, number)) - 1];
    if (!scroller || !target) return;
    const near = Math.abs(number - state.page) <= 1;
    scroller.scrollTo({ top: offsetIn(scroller, target) - GAP, behavior: near && !prefersReducedMotion() ? 'smooth' : 'auto' });
  }, [scrollRef, state.page]);

  return { ...state, go };
}

// Scrolls `scroller` so that `node` starts just below its top edge.
export function scrollToNode(scroller, node, gap = GAP) {
  if (scroller && node) scroller.scrollTop = offsetIn(scroller, node) - gap;
}
