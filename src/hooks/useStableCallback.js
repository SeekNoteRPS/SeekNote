import { useLayoutEffect, useRef, useState } from 'react';

// A function whose identity never changes but which always runs the latest `fn` (the one from
// the last render). Lets memoized children receive event handlers without re-rendering each
// time the parent does. Only for handlers called from events and effects, not during render.
export function useStableCallback(fn) {
  const latest = useRef(fn);
  useLayoutEffect(() => { latest.current = fn; });
  const [stable] = useState(() => (...args) => latest.current?.(...args));
  return stable;
}
