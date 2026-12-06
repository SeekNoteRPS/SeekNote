import { Dialog, DialogHeader } from '../../components/Dialog.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { Icon } from '../../components/Icon.jsx';
import { SegmentedRadio } from '../../components/Tabs.jsx';
import { t } from '../../i18n/index.js';
import { useAppearance } from './AppearanceProvider.jsx';
import { ACCENTS, originOf } from './appearance-store.js';
import './appearance.css';

const MODES = [
  { value: 'light', icon: 'sun' },
  { value: 'dark', icon: 'moon' },
  { value: 'system', icon: 'monitor' },
];

export function AppearanceDialog({ open, onClose }) {
  const { state, update, reset } = useAppearance();
  const pick = (name) => (event) => update({ [name]: event.currentTarget.value }, originOf(event.currentTarget.closest('label')));

  return (
    <Dialog open={open} onClose={onClose} titleId="appearance-title" className="dialog--appearance">
      <DialogHeader id="appearance-title" icon="palette" title={t('appearance.title')} closeLabel={t('appearance.close')} onClose={onClose} />
      <ScrollArea as="form" className="dialog-scroll" viewportClassName="dialog-body appearance-form" onSubmit={(event) => event.preventDefault()}>
        <fieldset className="setting">
          <legend>{t('appearance.mode')}</legend>
          <div className="mode-options">
            {MODES.map((mode) => (
              <label key={mode.value} className="mode-option">
                <input className="sr-only" type="radio" name="mode" value={mode.value} checked={state.mode === mode.value} onChange={pick('mode')} />
                <span className={`mode-preview mode-preview--${mode.value}`} aria-hidden="true"><i /><i /><i /></span>
                <span className="mode-name"><Icon name={mode.icon} /><span>{t(`appearance.${mode.value}`)}</span></span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="setting">
          <legend>{t('appearance.accent')}</legend>
          <div className="accent-options">
            {ACCENTS.map((accent) => (
              <label key={accent} className="accent-option" style={{ '--swatch': `var(--${accent})` }}>
                <input className="sr-only" type="radio" name="accent" value={accent} checked={state.accent === accent} onChange={pick('accent')} />
                <span className="accent-swatch" aria-hidden="true"><Icon name="check" /></span>
                <span>{t(`appearance.accents.${accent}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="setting">
          <legend>{t('appearance.motion')}</legend>
          <SegmentedRadio
            name="motion"
            value={state.motion}
            onChange={(motion) => update({ motion })}
            options={[
              { value: 'system', label: t('appearance.motionSystem') },
              { value: 'full', label: t('appearance.motionFull') },
              { value: 'reduce', label: t('appearance.motionReduce') },
            ]}
          />
        </fieldset>
      </ScrollArea>
      <div className="dialog-footer">
        <button className="button button--secondary reset-appearance" type="button" onClick={(event) => reset(originOf(event.currentTarget))}>{t('appearance.reset')}</button>
        <button className="button button--primary" type="button" onClick={onClose}>{t('appearance.done')}</button>
      </div>
    </Dialog>
  );
}
