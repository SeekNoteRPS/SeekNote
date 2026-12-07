import { memo } from 'react';
import { flushSync } from 'react-dom';
import { SegmentedRadio } from '../../components/Tabs.jsx';
import { useLocale } from '../../hooks/useLocale.js';
import { setLocale, t } from '../../i18n/index.js';
import { runThemeTransition } from './appearance-store.js';

// 中 / EN switch. The swap is cross-faded with a View Transition so text doesn't jump.
export const LocaleToggle = memo(function LocaleToggle() {
  const locale = useLocale();
  return (
    <div className="locale-toggle" role="group" aria-label={t('locale.label')}>
      <SegmentedRadio
        name="locale"
        value={locale}
        onChange={(next) => runThemeTransition(() => flushSync(() => setLocale(next)))}
        options={[
          { value: 'zh-CN', label: '中', title: '简体中文', lang: 'zh-CN' },
          { value: 'en', label: 'EN', title: 'English', lang: 'en' },
        ]}
      />
    </div>
  );
});
