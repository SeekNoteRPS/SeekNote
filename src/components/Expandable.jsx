import { useLayoutEffect, useRef, useState } from 'react';
import { cx, prefersReducedMotion } from '../lib/format.js';
import { EASE, expandDuration } from '../lib/motion.js';
import './expandable.css';

// A box that opens and closes by changing its height, with one behaviour everywhere (search
// result excerpts, notes in the library):
//   opening  the box keeps its place and grows downward; nothing scrolls
//   closing  its bottom edge, and the button under it, stays where it is: the list scrolls up
//            by exactly what the box loses, frame by frame, so the content above comes down
//            to meet it (when the list can't scroll up any further, the bottom moves instead)
// The content is laid out once and only revealed or clipped. `collapsed` is the closed height
// in px (0 = fully closed: the content is then hidden, also from focus and screen readers,
// once the box has closed). `onMeasure(full)` reports the content's full height. Pressed again
// half way, it turns around from the height it has reached. Wheel, touch or keys during a
// close stop the scrolling (the user takes over); the height still finishes.
const STOP_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'];

function animate(box, from, to, duration, onEnd) {
  const animation = box.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration, easing: EASE });
  const pane = to < from ? box.closest('.scroll-viewport') : null;
  let frame = 0;
  const stopFollowing = () => {
    cancelAnimationFrame(frame);
    for (const type of STOP_EVENTS) pane?.removeEventListener(type, stopFollowing);
  };
  if (pane) {
    // Read in the frame, then scroll in the same frame: the bottom never lags behind.
    const start = pane.scrollTop;
    const step = () => {
      pane.scrollTop = start - (from - box.getBoundingClientRect().height);
      frame = requestAnimationFrame(step);
    };
    for (const type of STOP_EVENTS) pane.addEventListener(type, stopFollowing, { passive: true });
    frame = requestAnimationFrame(step);
  }
  animation.finished.then(() => { stopFollowing(); onEnd(); }, () => { });
  return () => { stopFollowing(); animation.cancel(); };
}

export function Expandable({ open, collapsed = 0, className, style, onMeasure, children }) {
  const boxRef = useRef(null);
  const innerRef = useRef(null);
  const report = useRef(onMeasure);
  report.current = onMeasure;
  const [full, setFull] = useState(0);
  const [moving, setMoving] = useState(false);
  const stop = useRef(null);
  const target = open ? full : Math.min(collapsed, full);
  const last = useRef({ open, height: null });

  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner) return undefined;
    const measure = () => {
      const height = inner.offsetHeight;
      setFull((old) => (old === height ? old : height));
      report.current?.(height);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const previous = last.current;
    last.current = { open, height: full ? target : null };
    // Not yet measured before (the first frames of a new card): nothing to move from.
    if (!box || previous.open === open || previous.height === null || !full) return;
    // From where it is now: part way through the previous motion, or its old height.
    const from = stop.current ? box.getBoundingClientRect().height : previous.height;
    stop.current?.();
    stop.current = null;
    if (prefersReducedMotion() || Math.abs(target - from) < 1) { setMoving(false); return; }
    setMoving(true);
    stop.current = animate(box, from, target, expandDuration(Math.abs(full - Math.min(collapsed, full))), () => { stop.current = null; setMoving(false); });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Content that changes size while nothing moves (a language switch, a wider window).
  useLayoutEffect(() => { if (!stop.current) last.current = { open, height: full ? target : null }; });
  useLayoutEffect(() => () => stop.current?.(), []);

  const closed = !open && collapsed === 0 && !moving;
  return (
    <div ref={boxRef} className={cx('expandable', className)} style={{ ...style, height: full ? target : undefined }} data-closed={closed || undefined}>
      <div ref={innerRef} className="expandable-inner" inert={closed || undefined}>{children}</div>
    </div>
  );
}
