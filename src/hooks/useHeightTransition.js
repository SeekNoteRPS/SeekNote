import { useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from '../lib/format.js';

// Expand / collapse that eases instead of jumping: the element's height before a change is
// remembered (call `capture()` right before changing state), and after React commits the new
// content the height animates from the old value to the new one on a Bézier curve.
// The animation only touches `height` of one small element, with overflow hidden meanwhile.
export const EXPAND_EASE = 'cubic-bezier(.2, .8, .2, 1)';
export function useHeightTransition(ref, dependency, { duration = 280 } = {}) {
  const before = useRef(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const from = before.current;
    before.current = null;
    if (!element || from === null || prefersReducedMotion()) return undefined;
    const to = element.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) return undefined;
    const overflow = element.style.overflow;
    element.style.overflow = 'hidden';
    const animation = element.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration, easing: EXPAND_EASE });
    const done = () => { element.style.overflow = overflow; };
    animation.onfinish = done;
    animation.oncancel = done;
    return () => animation.cancel();
  }, [dependency]); // eslint-disable-line react-hooks/exhaustive-deps
  return () => { if (ref.current) before.current = ref.current.getBoundingClientRect().height; };
}
