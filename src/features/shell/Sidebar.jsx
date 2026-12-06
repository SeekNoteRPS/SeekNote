import { useRef } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { modelConfig } from '../../config/model.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/format.js';
import { backendDotClass } from '../engine/BackendStatus.jsx';
import { ModelProgress } from '../engine/ModelProgress.jsx';
import { ModelSelect } from '../engine/ModelSelect.jsx';
import { SpaceItem } from './SpaceItem.jsx';

// Sidebar = what the canvas doesn't show:
//   1. knowledge spaces — select here, rename / delete via the row menu (dialogs, so rows keep
//      their shape), create at the end of the list. The list scrolls on its own.
//   2. runtime — engine state, where it runs, vector size and index; at the bottom the weights
//      to run (selectable) with their download / cache line directly underneath.
export function Sidebar({ id, inert, isOpen, isDrawer, onClose, closeRef, spaces, activeSpace, onSelectSpace, onRenameSpace, onDeleteSpace, probe, model, onOpenDialog }) {
  const modelBoxRef = useRef(null);
  return (
    <aside id={id} className={cx('sidebar', isOpen && 'is-open')} aria-label={t('workspace.navigation')} inert={inert}>
      <div className="sidebar-top reveal" style={{ '--i': 0 }}>
        <a className="brand" href="/" aria-label={t('app.home')}>
          <span className="brand-mark" aria-hidden="true">S</span>
          <span className="brand-copy"><strong>{t('app.brand')}</strong><span>{t('app.tagline')}</span></span>
        </a>
        {isDrawer && <button ref={closeRef} className="icon-button sidebar-toggle" type="button" onClick={onClose} aria-label={t('workspace.closeMenu')} title={t('workspace.closeMenu')}><Icon name="x" /></button>}
      </div>

      <section className="side-spaces reveal" style={{ '--i': 1 }} aria-labelledby="spaces-title">
        <div className="side-label">
          <h2 id="spaces-title">{t('workspace.spaces')}</h2>
          <span className="side-label-count">{spaces.length}</span>
          <button className="icon-button icon-button--sm side-label-add" type="button" onClick={() => onOpenDialog('space')} aria-label={t('workspace.create')} title={t('workspace.create')}><Icon name="plus" /></button>
        </div>
        <ScrollArea as="ul" className="space-scroll" viewportClassName="space-list">
          {spaces.map((space) => (
            <SpaceItem
              key={space.id}
              space={space}
              active={space.id === activeSpace}
              canDelete={spaces.length > 1}
              onSelect={() => onSelectSpace(space.id)}
              onRename={() => onRenameSpace(space)}
              onDelete={() => onDeleteSpace(space)}
            />
          ))}
          <li className="space-create-row">
            <button className="space-create" type="button" onClick={() => onOpenDialog('space')}><Icon name="plus" /><span>{t('workspace.create')}</span></button>
          </li>
        </ScrollArea>
      </section>

      <section className="runtime reveal" style={{ '--i': 2 }} aria-labelledby="runtime-title">
        <button className="runtime-head" type="button" onClick={() => onOpenDialog('engine')} aria-label={t('engine.open')}>
          <span id="runtime-title">{t('runtime.title')}</span><Icon name="chevron-right" />
        </button>
        <dl className="runtime-rows">
          <div><dt>{t('runtime.backend')}</dt><dd><span className={cx('status-dot', backendDotClass(probe.backend))} />{t(`backend.${probe.backend}Short`)}</dd></div>
          <div><dt>{t('runtime.thread')}</dt><dd>{t(`runtime.threads.${probe.mode}`)}{probe.mode === 'worker' && probe.parsers > 1 && ` · ${t('runtime.parsers', { count: probe.parsers })}`}</dd></div>
          <div><dt>{t('runtime.vector')}</dt><dd>{t('runtime.dimensions', { count: modelConfig.dimensions })}</dd></div>
          <div><dt>{t('runtime.database')}</dt><dd>{t('engine.databaseValue')}</dd></div>
        </dl>
        {/* Two lines at the bottom: which weights to run, then their download / cache state. */}
        <div ref={modelBoxRef} className="runtime-model">
          <div className="runtime-model-head">
            <span id="runtime-model-label">{t('runtime.model')}</span>
            <ModelSelect model={model} labelledBy="runtime-model-label" boxRef={modelBoxRef} />
          </div>
          {model.weight ? <ModelProgress model={model} weight={model.weight} /> : <div className="model-progress is-idle" aria-hidden="true"><span className="model-track"><span /></span></div>}
        </div>
      </section>
    </aside>
  );
}
