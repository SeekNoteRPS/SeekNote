import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogHeader } from '../../components/Dialog.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { t } from '../../i18n/index.js';

// Create or rename a space (`request` = { mode: 'create' } | { mode: 'rename', space }).
// Validation runs on submit only: re-validating on render once flagged a just-created space as
// its own duplicate during the closing animation. The last request is kept while closing so the
// title doesn't change mid-animation.
export function SpaceDialog({ request, onClose, spaces }) {
  const open = Boolean(request);
  const last = useRef(request);
  if (request) last.current = request;
  const { mode, space } = request ?? last.current ?? { mode: 'create' };
  const renaming = mode === 'rename';
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setName(renaming ? space.name : '');
    setError(null);
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
  }, [open, renaming, space]);

  const unchanged = renaming && name.trim().replace(/\s+/g, ' ') === space.name;

  function submit(event) {
    event.preventDefault();
    if (unchanged) { onClose(); return; }
    const result = renaming ? spaces.rename(space.id, name) : spaces.create(name);
    if (result.ok) {
      onClose(renaming ? { renamed: result.name } : { created: result.space });
      return;
    }
    setError(result.error);
    inputRef.current?.focus();
  }

  return (
    <Dialog open={open} onClose={() => onClose()} titleId="space-title" className="dialog--space">
      <DialogHeader
        id="space-title"
        icon={renaming ? 'edit' : 'folder'}
        title={renaming ? t('spaces.renameTitle') : t('workspace.create')}
        closeLabel={t('common.cancel')}
        onClose={() => onClose()}
      />
      <form className="space-form" onSubmit={submit} noValidate>
        <ScrollArea className="dialog-scroll" viewportClassName="dialog-body">
          <label className="field-label" htmlFor="space-name">{t('workspace.name')}</label>
          <input
            ref={inputRef}
            className="text-field"
            id="space-name"
            value={name}
            onChange={(event) => { setName(event.target.value); setError(null); }}
            placeholder={t('workspace.namePlaceholder')}
            maxLength={spaces.maxName}
            autoComplete="off"
            enterKeyHint="done"
            aria-invalid={Boolean(error)}
            aria-describedby="space-name-hint"
          />
          <p className={error ? 'field-hint field-hint--error' : 'field-hint'} id="space-name-hint" role={error ? 'alert' : undefined}>
            {error ? t(`workspace.nameErrors.${error}`, { max: spaces.maxName }) : t('workspace.nameHint')}
          </p>
        </ScrollArea>
        <div className="dialog-footer">
          <button className="button button--secondary" type="button" onClick={() => onClose()}>{t('common.cancel')}</button>
          <button className="button button--primary" type="submit" disabled={!name.trim() || unchanged}>{renaming ? t('spaces.renameAction') : t('workspace.createAction')}</button>
        </div>
      </form>
    </Dialog>
  );
}
