import { memo } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { useLocale } from '../../hooks/useLocale.js';
import { t } from '../../i18n/index.js';
import { useAppearance } from './AppearanceProvider.jsx';
import { originOf } from './appearance-store.js';

// Memoized (page re-renders during an import don't reach it); re-renders on theme or language.
export const ThemeToggle = memo(function ThemeToggle() {
  useLocale();
  const { resolved, update } = useAppearance();
  const dark = resolved.theme === 'dark';
  return (
    <button
      className="icon-button theme-toggle"
      type="button"
      aria-label={t('appearance.toggle')}
      title={t('appearance.toggle')}
      aria-pressed={dark}
      onClick={(event) => update({ mode: dark ? 'light' : 'dark' }, originOf(event.currentTarget))}
    >
      <Icon name="sun" className="icon-sun" />
      <Icon name="moon" className="icon-moon" />
    </button>
  );
});
