import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cx, prefersReducedMotion } from '../lib/format.js';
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

// One motion for every dialog and the full-screen reader: a fade of the box and its backdrop
// (opacity only — no transform, so nothing is re-rasterized and the first open is as smooth
// as the next). It starts in the same frame as showModal(), so the dialog never shows a
// frame at full opacity first. Closing plays the same fade backwards from wherever it is.
const FADE = [{ opacity: 0 }, { opacity: 1 }];
// Small centred dialogs grow from 96% and shrink back on close. The full-screen reader only
// fades (a page-sized scale reads as a jolt); its document fades in separately once rendered.
const POP = [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }];
const OPEN_MS = 180;
const CLOSE_MS = 140;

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
        const timing = { duration: OPEN_MS, easing: 'cubic-bezier(.2, 0, 0, 1)', fill: 'both' };
        // The full-screen reader covers the window: no backdrop (it would show through as a
        // grey layer while the reader fades), the page crossfades straight into the reader.
        const page = dialog.classList.contains('dialog--reader');
        const box = dialog.animate(page ? FADE : POP, page ? timing : { ...timing, easing: 'cubic-bezier(.2, .9, .3, 1.05)' });
        const backdrop = page ? null : dialog.animate(FADE, { ...timing, pseudoElement: '::backdrop' });
        // Held at its first frame until the dialog has been laid out and painted once. The first
        // paint of a dialog can take 100 ms or more (its text drawn for the first time); with the
        // clock already running the fade was over before anything showed, and the dialog popped
        // in. Starting after that frame, every frame of the fade is seen.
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
      {(!lazy || mounted || open) && children}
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
