import { useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery.js';
import { Sidebar } from './Sidebar.jsx';
import { Topbar } from './Topbar.jsx';
import './shell.css';

const DRAWER_QUERY = '(max-width: 959px)';

// Sidebar + floating top islands. Below 960px the sidebar becomes an off-canvas drawer.
export function AppShell({ children, spaces, activeSpace, onSelectSpace, onRenameSpace, onDeleteSpace, probe, model, onOpenDialog }) {
  const isDrawer = useMediaQuery(DRAWER_QUERY);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuRef = useRef(null);
  const closeRef = useRef(null);
  const open = isDrawer && drawerOpen;
  const space = spaces.find((item) => item.id === activeSpace) ?? spaces[0];

  useEffect(() => { if (!isDrawer) setDrawerOpen(false); }, [isDrawer]);
  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    document.documentElement.classList.add('has-drawer');
    // Escape inside a menu, inline rename or modal dialog belongs to that control, not the drawer.
    const onKey = (event) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) closeDrawer(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.documentElement.classList.remove('has-drawer');
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function closeDrawer() {
    setDrawerOpen(false);
    menuRef.current?.focus();
  }
  // Any action taken from the drawer closes it first.
  const fromDrawer = (action) => (...args) => { setDrawerOpen(false); action(...args); };

  return (
    <div className="app-shell">
      <Sidebar
        id="sidebar"
        isDrawer={isDrawer}
        isOpen={open}
        inert={isDrawer && !open}
        onClose={closeDrawer}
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
        <svg className="canvas-motif" viewBox="0 0 320 320" aria-hidden="true" focusable="false">
          <circle className="ring-1" cx="160" cy="160" r="70" />
          <circle className="ring-2" cx="160" cy="160" r="110" />
          <circle className="ring-3" cx="160" cy="160" r="150" />
          <circle className="dot" cx="111" cy="210" r="5" fillOpacity=".5" />
          <circle className="dot" cx="58" cy="218" r="3" fillOpacity=".28" />
        </svg>
        <Topbar isDrawer={isDrawer} drawerOpen={open} onOpenDrawer={() => setDrawerOpen(true)} menuRef={menuRef} sidebarId="sidebar" spaceName={space.name} documentCount={space.count} onOpenDialog={onOpenDialog} />
        {children}
      </div>
    </div>
  );
}
