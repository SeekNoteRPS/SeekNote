import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { prefersReducedMotion } from '../lib/format.js';
import { Icon } from './Icon.jsx';
import './toast.css';

const ToastContext = createContext(() => { });
const VISIBLE_MS = 3600;
const ENTER = [{ opacity: 0, transform: 'translate3d(0, 12px, 0)' }, { opacity: 1, transform: 'translate3d(0, 0, 0)' }];

// The toast lives in the top layer (popover="manual"), so it is never hidden behind an open
// dialog and never re-stacks with page animations. Motion uses the Web Animations API:
// a new message while visible only swaps the text (no remount, no flash), and a message
// arriving during the exit animation reverses it smoothly instead of restarting.
export function ToastProvider({ children }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  const animation = useRef(null);
  const timer = useRef();
  const leaving = useRef(false);

  const hide = useCallback(() => {
    const element = ref.current;
    if (!element?.matches(':popover-open')) return;
    leaving.current = true;
    animation.current = element.animate([...ENTER].reverse(), { duration: prefersReducedMotion() ? 0 : 180, easing: 'cubic-bezier(.3, 0, .8, .15)', fill: 'both' });
    animation.current.finished.then(() => {
      if (!leaving.current) return;
      leaving.current = false;
      element.hidePopover();
    }).catch(() => { });
  }, []);

  const notify = useCallback((message) => {
    const element = ref.current;
    if (!element) return;
    setText(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(hide, VISIBLE_MS);
    if (leaving.current) {
      leaving.current = false;
      animation.current?.reverse();
      return;
    }
    if (element.matches(':popover-open')) return;
    element.showPopover();
    animation.current = element.animate(ENTER, { duration: prefersReducedMotion() ? 0 : 280, easing: 'cubic-bezier(.05, .7, .1, 1)', fill: 'both' });
  }, [hide]);

  useEffect(() => () => { clearTimeout(timer.current); animation.current?.cancel(); }, []);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      {createPortal(
        <div ref={ref} className="toast" popover="manual" role="status" aria-live="polite">
          <Icon name="info" />
          <span>{text}</span>
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
