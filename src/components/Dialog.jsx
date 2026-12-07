import { useEffect, useRef } from 'react';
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

// Native <dialog> (focus trap, Esc, top layer) driven by React state, with an exit animation.
export function Dialog({ open, onClose, onAfterClose, titleId, className, children }) {
  const ref = useRef(null);
  const afterClose = useRef(onAfterClose);
  const opener = useRef(null);
  afterClose.current = onAfterClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (open !== dialog.open || dialog.hasAttribute('data-closing')) markToggle();
    if (open) {
      dialog.removeAttribute('data-closing');
      if (!dialog.open) { opener.current = document.activeElement; dialog.showModal(); }
      document.documentElement.classList.add('has-modal');
      return undefined;
    }
    if (!dialog.open) return undefined;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      dialog.removeAttribute('data-closing');
      dialog.close();
      document.documentElement.classList.remove('has-modal');
      afterClose.current?.();
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
    if (prefersReducedMotion()) { finish(); return undefined; }
    dialog.setAttribute('data-closing', '');
    const onEnd = (event) => { if (event.target === dialog) finish(); };
    dialog.addEventListener('animationend', onEnd);
    const timer = setTimeout(finish, 420);
    return () => { dialog.removeEventListener('animationend', onEnd); clearTimeout(timer); };
  }, [open]);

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
      {children}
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
