import { useEffect, useRef, useState } from 'react';

const GAP = 4;

// Native popover="auto" (top layer: never clipped by scrolling lists or the drawer) placed
// against its trigger. Opens below, or above when there is no room; aligns to the trigger's
// right edge ('end') or matches its left edge and width ('stretch').
// While open: Escape closes it without reaching outer handlers (e.g. the drawer), and any
// outside scroll or resize closes it, because a fixed popover would drift from its anchor.
// `boxRef` (optional) is the element to align with horizontally, when that should be wider
// than the trigger itself (e.g. a selector inside a panel row).
export function useAnchoredPopover({ align = 'end', onOpen, boxRef } = {}) {
  const anchorRef = useRef(null);
  const popoverRef = useRef(null);
  const [open, setOpen] = useState(false);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  useEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return undefined;
    const place = (event) => {
      if (event.newState !== 'open' || !anchorRef.current) return;
      const anchor = anchorRef.current.getBoundingClientRect();
      const box = (boxRef?.current ?? anchorRef.current).getBoundingClientRect();
      const viewport = document.documentElement;
      const below = viewport.clientHeight - anchor.bottom > 160 || anchor.top < 160;
      if (align === 'stretch') {
        popover.style.left = `${box.left}px`;
        popover.style.right = 'auto';
        popover.style.width = `${box.width}px`;
      } else if (align === 'start') {
        // Left edges aligned, kept 8px inside the viewport.
        const width = parseFloat(getComputedStyle(popover).width) || 0;
        popover.style.left = `${Math.max(8, Math.min(anchor.left, viewport.clientWidth - width - 8))}px`;
        popover.style.right = 'auto';
      } else {
        // Keep an 8px margin on both sides; a declared CSS width is readable before opening.
        const width = parseFloat(getComputedStyle(popover).width) || 0;
        const right = Math.max(8, viewport.clientWidth - anchor.right);
        popover.style.left = 'auto';
        popover.style.right = `${Math.min(right, Math.max(8, viewport.clientWidth - width - 8))}px`;
      }
      popover.style.top = below ? `${anchor.bottom + GAP}px` : 'auto';
      popover.style.bottom = below ? 'auto' : `${viewport.clientHeight - anchor.top + GAP}px`;
      // Which corner it grows from (controls.css).
      popover.dataset.side = below ? 'below' : 'above';
      popover.dataset.align = align;
    };
    const toggled = (event) => {
      const isOpen = event.newState === 'open';
      setOpen(isOpen);
      if (isOpen) onOpenRef.current?.(popover);
    };
    popover.addEventListener('beforetoggle', place);
    popover.addEventListener('toggle', toggled);
    return () => {
      popover.removeEventListener('beforetoggle', place);
      popover.removeEventListener('toggle', toggled);
    };
  }, [align, boxRef]);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => popoverRef.current?.hidePopover();
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
      anchorRef.current?.focus();
    };
    const onScroll = (event) => { if (!popoverRef.current?.contains(event.target)) close(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const close = () => popoverRef.current?.hidePopover();
  return { anchorRef, popoverRef, open, close };
}

// Arrow / Home / End move focus between the enabled items of a menu or listbox.
export function moveFocus(event, selector) {
  const items = [...event.currentTarget.querySelectorAll(selector)];
  const index = items.indexOf(document.activeElement);
  const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];
  if (next === undefined || !items.length) return;
  event.preventDefault();
  items[(next + items.length) % items.length].focus();
}
