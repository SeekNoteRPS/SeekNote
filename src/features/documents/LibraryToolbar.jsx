import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/format.js';
import { categoryCounts, categoryOf } from '../../lib/categories.js';
import { CategoryFilter } from '../../components/CategoryFilter.jsx';
import { Select } from '../../components/Select.jsx';

// Library at scale (hundreds of documents): find by name, narrow by format, sort, and select
// several to delete at once. Pure view state; the list itself is DocumentList.
export const SORTS = {
  recent: (a, b) => b.addedAt - a.addedAt,
  name: (a, b) => a.fileName.localeCompare(b.fileName),
  size: (a, b) => (b.size ?? 0) - (a.size ?? 0),
};
export function useLibraryView(documents) {
  const [text, setText] = useState('');
  const [format, setFormat] = useState('all');
  const [sort, setSort] = useState('recent');
  const [selected, setSelected] = useState(() => new Set());
  const formats = useMemo(() => categoryCounts(documents, (doc) => doc.fileName), [documents]);
  const shown = useMemo(() => {
    const needle = text.trim().toLowerCase();
    return documents
      .filter((doc) => (format === 'all' || categoryOf(doc.fileName) === format) && (!needle || doc.fileName.toLowerCase().includes(needle)))
      .sort(SORTS[sort]);
  }, [documents, text, format, sort]);
  // Selection only keeps documents that still exist.
  const live = useMemo(() => new Set([...selected].filter((id) => documents.some((doc) => doc.id === id))), [selected, documents]);
  return {
    text, setText, format, setFormat, sort, setSort, formats, shown,
    selected: live,
    toggle: (id) => setSelected((old) => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; }),
    selectShown: () => setSelected(new Set(shown.map((doc) => doc.id))),
    clearSelection: () => setSelected(new Set()),
  };
}

// Two rows, so no language or number of categories can crowd them:
//   [ 🔍 find by name ………………………… ] [ sort ▾ ]
//   [☐] [ 全部 · 文档 · 表格 · … ]                 (scrolls sideways when long)
// While documents are selected the second row becomes the selection bar:
//   [☑] 已选 n 份                       [ 删除 ] [ 取消 ]
export function LibraryToolbar({ view, total, onDeleteSelected }) {
  const [armed, setArmed] = useState(false);
  const count = view.selected.size;
  const picked = view.shown.filter((doc) => view.selected.has(doc.id)).length;
  const all = view.shown.length > 0 && picked === view.shown.length;
  const checkRef = useRef(null);
  useEffect(() => { if (checkRef.current) checkRef.current.indeterminate = count > 0 && !all; }, [count, all]);
  useEffect(() => { if (!count) setArmed(false); }, [count]);
  const categories = view.formats.length > 1;
  return (
    <div className="library-toolbar">
      <div className="library-row">
        <label className="library-search">
          <Icon name="search" />
          <input type="search" value={view.text} onChange={(event) => view.setText(event.target.value)} placeholder={t('library.filterPlaceholder')} aria-label={t('library.filterLabel')} />
        </label>
        <Select className="library-sort" value={view.sort} onChange={view.setSort} label={t('library.sortLabel')} options={Object.keys(SORTS).map((key) => ({ value: key, label: t(`library.sort.${key}`) }))} />
      </div>
      <div className={cx('library-row', 'library-row--second', count > 0 && 'is-selecting')}>
        <label className="library-check" title={t(all ? 'library.selectNone' : 'library.selectAll')}>
          <input ref={checkRef} type="checkbox" checked={all} disabled={!view.shown.length} onChange={all ? view.clearSelection : view.selectShown} aria-label={t(all ? 'library.selectNone' : 'library.selectAll')} />
          <span className="library-check-box" aria-hidden="true"><Icon name="check" /></span>
          {!count && !categories && <span className="library-check-text" aria-hidden="true">{t('library.selectAll')}</span>}
        </label>
        {count > 0 ? (
          <div className="library-selection" key="selection">
            <span className="library-selected" aria-live="polite">{t('library.selectedCount', { count })}</span>
            <button
              className={cx('text-button', 'library-delete', armed && 'is-armed')}
              type="button"
              onClick={() => { if (!armed) { setArmed(true); return; } setArmed(false); onDeleteSelected([...view.selected]); view.clearSelection(); }}
              onBlur={() => setArmed(false)}
            >
              <Icon name="trash" /><span>{t(armed ? 'library.confirmDelete' : 'library.deleteSelected')}</span>
            </button>
            <button className="text-button library-cancel" type="button" onClick={view.clearSelection}>{t('library.cancelSelection')}</button>
          </div>
        ) : categories ? (
          <div className="library-formats" key="formats">
            <CategoryFilter counts={view.formats} value={view.format} onChange={view.setFormat} total={total} label={t('library.formatsLabel')} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
