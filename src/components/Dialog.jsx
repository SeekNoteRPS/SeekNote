import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cx, prefersReducedMotion } from '../lib/format.js';
import { BASE, EASE, KEYFRAMES } from '../lib/motion.js';
import './dialog.css';
import { Icon } from './Icon.jsx';
import { Phrases } from './Phrases.jsx';

// A fast double click that opens or closes a dialog lands its second press on whatever just
// appeared (the dialog title) or reappeared (page text), and the browser turns that press into
// a word selection. For a short moment after any dialog opens or closes, multi-click presses
// don't start a selection. Text fields are exempt so double-click editing still works.
const SETTLE_MS = 500;
let lastToggle = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('mousedown', (event) => {
    if (event.detail < 2 || performance.now() - lastToggle > SETTLE_MS) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
  }, true);
}
const markToggle = () => { lastToggle = performance.now(); };

// Motion by kind (lib/motion.js): centred dialogs pop (grow out on open, shrink back in on
// close), phone sheets rise from the bottom edge, the full-screen reader fades (a page-sized
// scale reads as a jolt; its document fades in separately once rendered). The backdrop fades.
// Closing plays the same motion backwards from wherever it is.
// The first frame (1% opacity) is held while the dialog is laid out and painted once, so a
// slow first paint can't make the motion jump (the stutter / jump on first open).
const SHEET = '(max-width: 560px)';
const kindOf = (dialog) => (dialog.classList.contains('dialog--reader') ? 'fade' : matchMedia(SHEET).matches ? 'sheet' : 'pop');
const OPEN_MS = BASE;
const CLOSE_MS = BASE;

// Native <dialog> (focus trap, Esc, top layer) driven by React state.
// lazy: content is rendered only while open (and during the exit animation), so a closed
// dialog with live content (the timing log) costs nothing on every page update.
export function Dialog({ open, onClose, onAfterClose, titleId, className, lazy = false, children }) {
  const ref = useRef(null);
  const afterClose = useRef(onAfterClose);
  const opener = useRef(null);
  const motion = useRef(null);
  const [mounted, setMounted] = useState(open);
  afterClose.current = onAfterClose;
  if (open && !mounted) setMounted(true);
  // While it closes, a dialog keeps showing exactly what it showed when it was last open.
  // Whatever its owner changes once `open` turns false (a hit counter or a page navigator
  // that goes away, a cleared selection) would otherwise reflow the content while it shrinks
  // or fades out. The same elements are kept, so nothing inside re-renders from new props.
  // Once it has closed (the <dialog> itself is no longer open), the live children return, so
  // a closed reader doesn't hold on to its document.
  const shown = useRef(children);
  const [, settled] = useState(0);
  if (open) shown.current = children;
  const content = open || !ref.current?.open ? children : shown.current;

  // Layout effect: showModal() runs before paint, in the same frame the content was committed.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    const reduce = prefersReducedMotion();
    if (open) {
      if (!dialog.open) {
        markToggle();
        opener.current = document.activeElement;
        dialog.showModal();
        document.documentElement.classList.add('has-modal');
        if (reduce) return undefined;
        const timing = { duration: OPEN_MS, easing: EASE, fill: 'both' };
        // The full-screen reader covers the window: no backdrop (it would show through as a
        // grey layer while the reader fades), the page crossfades straight into the reader.
        const kind = kindOf(dialog);
        const box = dialog.animate(KEYFRAMES[kind], timing);
        const backdrop = kind === 'fade' ? null : dialog.animate(KEYFRAMES.fade, { ...timing, pseudoElement: '::backdrop' });
        // Held at its first frame (1%) for two frames, while the dialog is laid out and painted
        // once; the fade starts after that.
        const parts = [box, backdrop].filter(Boolean);
        parts.forEach((animation) => animation.pause());
        motion.current = { box, backdrop, preroll: 0 };
        const state = motion.current;
        state.preroll = requestAnimationFrame(() => {
          state.preroll = requestAnimationFrame(() => {
            state.preroll = 0;
            if (motion.current === state && !state.closing) parts.forEach((animation) => animation.play());
          });
        });
        return undefined;
      }
      // Reopened while closing: play the closing animation forwards again.
      if (motion.current?.closing) {
        motion.current.closing = false;
        motion.current.box.updatePlaybackRate(1);
        motion.current.backdrop?.updatePlaybackRate(1);
        motion.current.box.play();
        motion.current.backdrop?.play();
      }
      return undefined;
    }
    if (!dialog.open) return undefined;
    markToggle();
    const finish = () => {
      motion.current?.box.cancel();
      motion.current?.backdrop?.cancel();
      motion.current = null;
      dialog.close();
      document.documentElement.classList.remove('has-modal');
      settled((n) => n + 1);
      if (lazy) setMounted(false);
      afterClose.current?.();
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
    if (reduce || !motion.current) { finish(); return undefined; }
    // Closed before the opening fade began: nothing was seen yet, close at once.
    if (motion.current.preroll) { cancelAnimationFrame(motion.current.preroll); finish(); return undefined; }
    // Same curve backwards, a little faster than the opening.
    const { box, backdrop } = motion.current;
    motion.current.closing = true;
    const rate = -(OPEN_MS / CLOSE_MS);
    const parts = [box, backdrop].filter(Boolean);
    parts.forEach((animation) => { animation.updatePlaybackRate(rate); animation.play(); });
    // Close only when every part has faded out; closing earlier drops a half-faded layer in
    // one frame (the flash).
    let done = false;
    Promise.all(parts.map((animation) => animation.finished)).then(() => { if (!done && motion.current?.closing) { done = true; finish(); } }).catch(() => { });
    return undefined;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => document.documentElement.classList.remove('has-modal'), []);

  return (
    <dialog
      ref={ref}
      className={cx('dialog', className)}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        // Click on the backdrop (outside the dialog box) closes it.
        if (event.target !== ref.current) return;
        const box = ref.current.getBoundingClientRect();
        const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
        if (outside) onClose();
      }}
    >
      {(!lazy || mounted || open) && content}
    </dialog>
  );
}

export function DialogHeader({ id, icon, title, description, closeLabel, onClose }) {
  return (
    <div className="dialog-header">
      <div className="dialog-title-row">
        {icon && <span className="tile-icon dialog-icon"><Icon name={icon} /></span>}
        <div><h2 id={id}>{title}</h2>{description && <p><Phrases text={description} /></p>}</div>
      </div>
      <button className="icon-button" type="button" onClick={onClose} aria-label={closeLabel}><Icon name="x" /></button>
    </div>
  );
}
