import { useEffect, useRef, useState } from 'react';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { useMediaQuery } from '../../hooks/useMediaQuery.js';
import { cx } from '../../lib/format.js';
import { Sidebar } from './Sidebar.jsx';
import { Topbar } from './Topbar.jsx';
import './shell.css';

// Two layouts, chosen by width:
//   desktop (≥ 960px)  sidebar beside the content; it can be collapsed (remembered)
//   phone / tablet     sidebar as an off-canvas drawer opened from the top bar
// The page itself never scrolls: the sidebar and the content column are separate scroll
// regions, so a wheel or swipe over one never moves the other.
const DRAWER_QUERY = '(max-width: 959px)';
const COLLAPSED_KEY = 'seeknote:sidebar-collapsed';
const readCollapsed = () => { try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; } };

export function AppShell({ children, spaces, activeSpace, onSelectSpace, onRenameSpace, onDeleteSpace, probe, model, onOpenDialog, contentRef }) {
  const isDrawer = useMediaQuery(DRAWER_QUERY);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const menuRef = useRef(null);
  const closeRef = useRef(null);
  const open = isDrawer && drawerOpen;
  const docked = !isDrawer && !collapsed;
  const space = spaces.find((item) => item.id === activeSpace) ?? spaces[0];

  useEffect(() => { if (!isDrawer) setDrawerOpen(false); }, [isDrawer]);
  // Page-level notices (toasts) centre over the content column, not the whole window.
  useEffect(() => { document.documentElement.style.setProperty('--content-left', docked ? 'var(--sidebar-width)' : '0px'); }, [docked]);
  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    // Escape inside a menu, inline rename or modal dialog belongs to that control, not the drawer.
    const onKey = (event) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) closeDrawer(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function closeDrawer() {
    setDrawerOpen(false);
    menuRef.current?.focus();
  }
  function toggleSidebar() {
    if (isDrawer) { setDrawerOpen(true); return; }
    setCollapsed((value) => {
      try { localStorage.setItem(COLLAPSED_KEY, value ? '0' : '1'); } catch { /* keep in memory */ }
      return !value;
    });
  }
  // Any action taken from the drawer closes it first.
  const fromDrawer = (action) => (...args) => { setDrawerOpen(false); action(...args); };
  const sidebarShown = isDrawer ? open : !collapsed;

  return (
    <div className={cx('app-shell', !isDrawer && collapsed && 'is-collapsed')}>
      <Sidebar
        id="sidebar"
        isDrawer={isDrawer}
        isOpen={open}
        inert={!sidebarShown}
        onClose={isDrawer ? closeDrawer : toggleSidebar}
        closeRef={closeRef}
        spaces={spaces}
        activeSpace={activeSpace}
        onSelectSpace={fromDrawer(onSelectSpace)}
        onRenameSpace={onRenameSpace}
        onDeleteSpace={onDeleteSpace}
        probe={probe}
        model={model}
        onOpenDialog={fromDrawer(onOpenDialog)}
      />
      {open && <div className="sidebar-scrim" onClick={closeDrawer} aria-hidden="true" />}
      <div className="main">
        <Topbar
          isDrawer={isDrawer}
          sidebarShown={sidebarShown}
          onToggleSidebar={toggleSidebar}
          menuRef={menuRef}
          sidebarId="sidebar"
          spaceName={space.name}
          documentCount={space.count}
          onOpenDialog={onOpenDialog}
          scrollRef={contentRef}
        />
        <ScrollArea className="content-scroll" viewportClassName="content-viewport" viewportRef={contentRef}>
          {/* Decoration in its own clipping box: it may bleed off the corner, never widen the page. */}
          <div className="canvas-motif-clip" aria-hidden="true">
          <svg className="canvas-motif" viewBox="0 0 320 320" aria-hidden="true" focusable="false">
            <circle className="ring-1" cx="160" cy="160" r="70" />
            <circle className="ring-2" cx="160" cy="160" r="110" />
            <circle className="ring-3" cx="160" cy="160" r="150" />
            <circle className="dot" cx="111" cy="210" r="5" fillOpacity=".5" />
            <circle className="dot" cx="58" cy="218" r="3" fillOpacity=".28" />
          </svg>
          </div>
          {children}
        </ScrollArea>
      </div>
    </div>
  );
}
