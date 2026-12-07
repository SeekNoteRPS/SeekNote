import { useLayoutEffect, useRef, useState } from 'react';
import { cx, prefersReducedMotion } from '../lib/format.js';
import { EASE, slideDuration, slideFrames } from '../lib/motion.js';
import './swap.css';

// Views that take turns in one place (dialog tabs, add files ↔ paste text, the details of a
// model) slide: the "slide" kind of lib/motion.js. The old view moves out to one side while
// the new one comes in from the other, side by side in a clipped box, so their text never
// overlaps. `index` (the view's place in its list) sets the direction: a later view comes in
// from the right (axis "x") or from below (axis "y"). Both are held at their first frame
// while the new view is painted once, so a slow first paint can't make the slide jump.
// Reduced motion: the views swap at once. Other props (id, role, aria-*) go to the
// container, so they exist once during a slide.
//   <Swap className="intake-swap" current={mode} index={mode === 'file' ? 0 : 1}>…</Swap>
export function Swap({ current, index = 0, axis = 'x', className, children, ...rest }) {
  const [shown, setShown] = useState({ key: current, index });
  const [leaving, setLeaving] = useState(null); // { key, node }
  const [move, setMove] = useState(null); // { key, dir }: the switch being played
  const last = useRef(children);
  const boxRef = useRef(null);
  if (shown.key !== current) {
    const dir = index >= shown.index ? 1 : -1;
    const motion = !prefersReducedMotion();
    setShown({ key: current, index });
    setLeaving(motion ? { key: shown.key, node: last.current } : null);
    setMove(motion ? { key: current, dir } : null);
  }
  // The latest view of the key on screen, kept for when it has to leave.
  useLayoutEffect(() => { last.current = children; });
  // One effect moves both views, so they start in the same frame and stay side by side.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!move || !box) return undefined;
    const views = [...box.children];
    const incoming = views.at(-1);
    const outgoing = views.length > 1 ? views[0] : null;
    const timing = { duration: slideDuration(axis === 'y' ? box.clientHeight : box.clientWidth), easing: EASE, fill: 'both' };
    const parts = [incoming.animate(slideFrames(axis, move.dir, 0), timing)];
    if (outgoing) parts.push(outgoing.animate(slideFrames(axis, 0, -move.dir), timing));
    box.classList.add('is-sliding');
    parts.forEach((animation) => animation.pause());
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => parts.forEach((animation) => animation.play())); });
    let done = false;
    // A newer switch cancels these (cleanup below), so finishing means this switch is the last.
    Promise.all(parts.map((animation) => animation.finished)).then(() => {
      done = true;
      box.classList.remove('is-sliding');
      setLeaving(null);
      setMove(null);
    }, () => { });
    return () => {
      cancelAnimationFrame(frame);
      if (!done) { parts.forEach((animation) => animation.cancel()); box.classList.remove('is-sliding'); }
    };
  }, [move]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={boxRef} {...rest} className={cx('swap', className)}>
      {leaving && leaving.key !== current && <div key={leaving.key} className="swap-view" inert aria-hidden="true">{leaving.node}</div>}
      <div key={current} className="swap-view">{children}</div>
    </div>
  );
}
