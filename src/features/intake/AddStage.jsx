import { useImperativeHandle, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { Swap } from '../../components/Swap.jsx';
import { useToast } from '../../components/Toast.jsx';
import { t } from '../../i18n/index.js';
import { cx, formatNumber } from '../../lib/format.js';
import { StageHead } from './StageHead.jsx';

// Registered extensions → a few readable groups (full list in each tag's tooltip).
const GROUPS = [
  ['pdf', ['.pdf']], ['word', ['.docx', '.doc']], ['excel', ['.xlsx']], ['ppt', ['.pptx']],
  ['markdown', ['.md', '.markdown']], ['text', ['.txt']], ['notebook', ['.ipynb']],
];
function formatGroups(extensions) {
  const known = new Set(GROUPS.flatMap(([, list]) => list));
  const groups = GROUPS.map(([key, list]) => ({ key, extensions: list.filter((ext) => extensions.includes(ext)) })).filter((group) => group.extensions.length);
  // Well-known languages first, so the short label names ones people recognise.
  const FIRST = ['.py', '.js', '.ts', '.java', '.cpp', '.c', '.go', '.rs'];
  const rank = (ext) => (FIRST.includes(ext) ? FIRST.indexOf(ext) : FIRST.length);
  const code = extensions.filter((ext) => !known.has(ext)).sort((a, b) => rank(a) - rank(b));
  return code.length ? [...groups, { key: 'code', extensions: code }] : groups;
}

// Step 1: choose, drop or paste. Format tags come from the registry; a format whose local
// service is down stays visible but marked, so users know why such files are skipped.
export function AddStage({ ref, state, connectors, dropZoneRef, overZone, onAddFiles }) {
  const notify = useToast();
  const [mode, setMode] = useState('file');
  const [text, setText] = useState('');
  const noteNumber = useRef(0);
  const fileInputRef = useRef(null);
  const chooseRef = useRef(null);
  const textareaRef = useRef(null);

  useImperativeHandle(ref, () => ({
    focusChoose() {
      setMode('file');
      requestAnimationFrame(() => chooseRef.current?.focus({ preventScroll: true }));
    },
  }), []);

  function openPaste() {
    setMode('paste');
    requestAnimationFrame(() => textareaRef.current?.focus());
  }
  function closePaste() {
    setMode('file');
    requestAnimationFrame(() => chooseRef.current?.focus());
  }
  function queuePaste() {
    if (!text.trim()) {
      textareaRef.current?.focus();
      notify(t('import.pasteEmpty'));
      return;
    }
    noteNumber.current += 1;
    onAddFiles([new File([text], t('import.pasteFilename', { number: noteNumber.current }), { type: 'text/plain', lastModified: Date.now() })]);
    setText('');
    closePaste();
  }

  return (
    <li className={cx('intake-stage', 'stage-add', state && `is-${state}`)} aria-current={state === 'current' ? 'step' : undefined}>
      <StageHead index={1} step="add" state={state} />
      <input ref={fileInputRef} type="file" disabled={connectors.loading} accept={connectors.available.join(',')} multiple hidden onChange={(event) => { onAddFiles(event.target.files); event.target.value = ''; }} />
      {/* Choosing files and pasting text take turns in one place and slide (Swap): the paste
          box comes in from the right and, with its focus ring, goes back out to the right. */}
      <Swap className="intake-swap" current={mode} index={mode === 'file' ? 0 : 1}>
        {mode === 'file' ? (
          <div ref={dropZoneRef} className={cx('intake-drop', overZone && 'is-dragover')} onClick={(event) => { if (!event.target.closest('button') && !connectors.loading) fileInputRef.current?.click(); }}>
            <span className="intake-drop-icon" aria-hidden="true"><Icon name="upload" /></span>
            <div className="intake-drop-copy">
              <h3>{t('import.dropTitle')}</h3>
            </div>
            <div className="intake-drop-actions">
              <button ref={chooseRef} className="button button--secondary" type="button" disabled={connectors.loading} onClick={() => fileInputRef.current?.click()} aria-label={t('import.chooseLabel')}><Icon name="plus" /><span>{t('import.choose')}</span></button>
              <button className="text-button" type="button" onClick={openPaste}><Icon name="paste" /><span>{t('import.paste')}</span></button>
            </div>
            <span className="format-tags" aria-label={t('import.formatsLabel')}>
              {formatGroups(connectors.extensions).flatMap((group) => {
                const off = group.extensions.filter((ext) => connectors.unavailable.includes(ext));
                const offClass = cx(off.length === group.extensions.length && 'is-unavailable', off.length > 0 && 'is-partial');
                // Source code: a few real extensions as their own tags, then one "…" tag.
                if (group.key === 'code') {
                  const shown = group.extensions.slice(0, 3).map((ext) => <span key={ext} className={offClass}>{ext.slice(1).toUpperCase()}</span>);
                  return group.extensions.length > 3 ? [...shown, <span key="more" className="is-more" aria-hidden="true">…</span>] : shown;
                }
                return [<span key={group.key} className={offClass}>{t(`import.groups.${group.key}`)}</span>];
              })}
            </span>
          </div>
        ) : (
          <div className="intake-paste">
            <label className="sr-only" htmlFor="paste-input">{t('import.pasteLabel')}</label>
            <ScrollArea as="textarea" className="paste-scroll" viewportRef={textareaRef} id="paste-input" value={text} onChange={(event) => setText(event.target.value)} placeholder={t('import.pastePlaceholder')} onKeyDown={(event) => { if (event.key === 'Escape') closePaste(); }} />
            <div className="intake-paste-footer">
              <span>{t('import.charCount', { count: formatNumber(text.length) })}</span>
              <button className="text-button" type="button" onClick={closePaste}>{t('common.cancel')}</button>
              <button className="button button--tonal" type="button" onClick={queuePaste}><Icon name="plus" /><span>{t('import.addToQueue')}</span></button>
            </div>
          </div>
        )}
      </Swap>
    </li>
  );
}
