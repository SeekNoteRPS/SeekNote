import { useEffect, useRef } from 'react';
import { cx } from '../lib/format.js';
import './scroll-area.css';

const INSET = 4; // px kept free at the top and bottom of the track

// Scrollable region with the native scrollbar hidden and a thin overlay thumb drawn on top.
// The thumb is absolutely positioned (in the container's padding, not the content box), so it
// never takes layout width: content isn't squeezed when overflow appears or disappears.
// Scrolling itself stays native (wheel, touch, keyboard); the thumb can also be dragged.
// `as` lets the viewport be any element, including <textarea> or <ul>.
export function ScrollArea({ as: Tag = 'div', className, viewportClassName, viewportRef, children, ...props }) {
  const wrapperRef = useRef(null);
  const innerRef = useRef(null);
  const thumbRef = useRef(null);
  const metrics = useRef({ track: 0, size: 0, range: 0 });

  const setViewport = (node) => {
    innerRef.current = node;
    if (typeof viewportRef === 'function') viewportRef(node);
    else if (viewportRef) viewportRef.current = node;
  };

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const viewport = innerRef.current;
    const thumb = thumbRef.current;
    if (!wrapper || !viewport || !thumb) return undefined;
    let frame = 0;
    let idle = 0;

    const update = () => {
      frame = 0;
      const { scrollHeight, clientHeight, scrollTop } = viewport;
      const range = scrollHeight - clientHeight;
      const overflow = range > 1;
      wrapper.dataset.overflow = String(overflow);
      wrapper.dataset.above = String(overflow && scrollTop > 1);
      wrapper.dataset.below = String(overflow && scrollTop < range - 1);
      // Nothing to scroll any more (content removed or shrunk): the thumb goes away entirely.
      if (!overflow) { thumb.style.height = '0px'; return; }
      const track = clientHeight - INSET * 2;
      const size = Math.max(28, (track * clientHeight) / scrollHeight);
      metrics.current = { track, size, range };
      thumb.style.height = `${size}px`;
      thumb.style.transform = `translate3d(0, ${INSET + ((track - size) * scrollTop) / range}px, 0)`;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const onScroll = () => {
      schedule();
      wrapper.classList.add('is-scrolling');
      clearTimeout(idle);
      idle = setTimeout(() => wrapper.classList.remove('is-scrolling'), 700);
    };

    viewport.addEventListener('scroll', onScroll, { passive: true });
    viewport.addEventListener('input', schedule);
    // The viewport's own size and its children's: content that grows or shrinks in place (an
    // excerpt opening, a warning list) changes the overflow without any node being added.
    const resize = new ResizeObserver(schedule);
    resize.observe(viewport);
    let watched = [];
    const watchChildren = () => {
      for (const child of watched) resize.unobserve(child);
      watched = [...viewport.children];
      for (const child of watched) resize.observe(child);
    };
    watchChildren();
    const mutations = new MutationObserver((records) => {
      if (records.some((record) => record.type === 'childList' && record.target === viewport)) watchChildren();
      schedule();
    });
    mutations.observe(viewport, { childList: true, subtree: true, characterData: true });
    update();
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(idle);
      viewport.removeEventListener('scroll', onScroll);
      viewport.removeEventListener('input', schedule);
      resize.disconnect();
      mutations.disconnect();
    };
  }, []);

  // Drag the thumb: map pointer movement to scrollTop.
  function onPointerDown(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    const viewport = innerRef.current;
    const thumb = event.currentTarget;
    const startY = event.clientY;
    const startTop = viewport.scrollTop;
    const { track, size, range } = metrics.current;
    const ratio = range / Math.max(1, track - size);
    thumb.setPointerCapture(event.pointerId);
    wrapperRef.current.classList.add('is-dragging');
    const move = (moveEvent) => { viewport.scrollTop = startTop + (moveEvent.clientY - startY) * ratio; };
    const end = () => {
      thumb.removeEventListener('pointermove', move);
      wrapperRef.current?.classList.remove('is-dragging');
    };
    thumb.addEventListener('pointermove', move);
    thumb.addEventListener('pointerup', end, { once: true });
    thumb.addEventListener('pointercancel', end, { once: true });
  }

  return (
    <div ref={wrapperRef} className={cx('scroll-area', className)} data-overflow="false">
      <Tag ref={setViewport} className={cx('scroll-viewport', viewportClassName)} {...props}>{children}</Tag>
      <span ref={thumbRef} className="scroll-thumb" aria-hidden="true" onPointerDown={onPointerDown} />
    </div>
  );
}
