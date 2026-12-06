import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { subscribeLocale, t } from '../i18n/index.js';
import { prefersReducedMotion } from '../lib/format.js';
import { Icon } from './Icon.jsx';
import './toast.css';

// The single place for every notice of the page: top centre of the content area (right of
// the sidebar), in the top layer (popover="manual"), so it is never hidden behind a dialog
// and never moves page content.
//   notify(text)                               short info, hides after a few seconds
//   notify(text, { tone, key, sticky })        tone: info | success | warning | error;
//                                              key: one toast per key (updated in place);
//                                              sticky: stays until dismissed or replaced
//   notify.dismiss(key)
// The same text twice only restarts its timer. At most three are shown, newest on top.
const ToastContext = createContext(Object.assign(() => { }, { dismiss: () => { } }));
const VISIBLE_MS = { info: 3200, success: 3200, warning: 5200, error: 6400 };
const MAX = 3;
const ICONS = { info: 'info', success: 'check', warning: 'alert', error: 'alert' };
let sequence = 0;

function ToastItem({ toast, onDone, onDismiss }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (prefersReducedMotion()) return;
    ref.current?.animate([{ opacity: 0, transform: 'translate3d(0, -8px, 0)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }, []);
  useEffect(() => {
    if (!toast.leaving) return undefined;
    const element = ref.current;
    if (!element || prefersReducedMotion()) { onDone(toast.id); return undefined; }
    const animation = element.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0, -6px, 0)' }], { duration: 140, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' });
    animation.finished.then(() => onDone(toast.id)).catch(() => { });
    return () => animation.cancel();
  }, [toast.leaving]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <li ref={ref} className={`toast is-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
      <span className="toast-icon" aria-hidden="true"><Icon name={ICONS[toast.tone] ?? 'info'} /></span>
      <span className="toast-text">{toast.text}</span>
      {toast.sticky && <button className="toast-close" type="button" onClick={() => onDismiss(toast.id)} aria-label={t('common.close')}><Icon name="x" /></button>}
    </li>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const regionRef = useRef(null);
  const timers = useRef(new Map());

  const leave = useCallback((id) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)));
  }, []);
  const remove = useCallback((id) => setToasts((list) => list.filter((toast) => toast.id !== id)), []);

  const [notify] = useState(() => {
    const fn = (text, { tone = 'info', key = null, sticky = false } = {}) => {
      if (!text) return;
      setToasts((list) => {
        const same = list.find((toast) => !toast.leaving && ((key && toast.key === key) || (!key && !toast.key && toast.text === text)));
        const id = same?.id ?? ++sequence;
        clearTimeout(timers.current.get(id));
        if (!sticky) timers.current.set(id, setTimeout(() => leave(id), VISIBLE_MS[tone] ?? VISIBLE_MS.info));
        const next = { id, key, text, tone, sticky, leaving: false };
        if (same) return list.map((toast) => (toast.id === id ? next : toast));
        const live = [next, ...list];
        // Oldest visible ones beyond the limit leave.
        live.filter((toast) => !toast.leaving).slice(MAX).forEach((toast) => queueMicrotask(() => leave(toast.id)));
        return live;
      });
    };
    fn.dismiss = (key) => setToasts((list) => {
      list.filter((toast) => toast.key === key && !toast.leaving).forEach((toast) => queueMicrotask(() => leave(toast.id)));
      return list;
    });
    return fn;
  });

  // The region is in the top layer only while something is shown.
  useLayoutEffect(() => {
    const region = regionRef.current;
    if (!region?.showPopover) return;
    const shown = region.matches(':popover-open');
    if (toasts.length && !shown) region.showPopover();
    else if (!toasts.length && shown) region.hidePopover();
  }, [toasts.length]);
  // Notices belong to the content column and never move. Opening a dialog takes the user
  // somewhere else: what was showing is withdrawn. Notices raised while a dialog is open stay
  // in the same place, re-shown above the dialog (the dialog joined the top layer later).
  const modal = useRef(false);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const open = document.documentElement.classList.contains('has-modal');
      if (open && !modal.current) setToasts((list) => { list.filter((toast) => !toast.leaving).forEach((toast) => queueMicrotask(() => leave(toast.id))); return list; });
      modal.current = open;
      const region = regionRef.current;
      if (region?.matches(':popover-open')) { region.hidePopover(); region.showPopover(); }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [leave]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // A language switch: what is showing was written in the other language, so it leaves. Marked
  // leaving at once (not in a microtask), so standing notices that their owners raise again in
  // the new language (same key) come in as new toasts instead of updating a leaving one.
  useEffect(() => subscribeLocale(() => {
    timers.current.forEach(clearTimeout);
    timers.current.clear();
    setToasts((list) => list.map((toast) => (toast.leaving ? toast : { ...toast, leaving: true })));
  }), []);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      {createPortal(
        <ol ref={regionRef} className="toast-region" popover="manual" aria-live="polite">
          {toasts.map((toast) => <ToastItem key={toast.id} toast={toast} onDone={remove} onDismiss={leave} />)}
        </ol>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);
