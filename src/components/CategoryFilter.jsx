import { t } from '../i18n/index.js';
import { cx } from '../lib/format.js';

// "全部 · 文档 · 表格 · 演示 · 文本 · 代码" with counts; only categories that occur are listed.
// Used by the library and by the search results. Hidden when there is only one category.
export function CategoryFilter({ counts, value, onChange, total, label }) {
  if (counts.length < 2) return null;
  return (
    <div className="category-filter no-scrollbar" role="group" aria-label={label}>
      <button type="button" className={cx('category-option', value === 'all' && 'is-on')} aria-pressed={value === 'all'} onClick={() => onChange('all')}>
        {t('categories.all')}<span className="category-count">{total}</span>
      </button>
      {counts.map(([key, count]) => (
        <button key={key} type="button" className={cx('category-option', value === key && 'is-on')} aria-pressed={value === key} onClick={() => onChange(key)}>
          {t(`categories.${key}`)}<span className="category-count">{count}</span>
        </button>
      ))}
    </div>
  );
}
