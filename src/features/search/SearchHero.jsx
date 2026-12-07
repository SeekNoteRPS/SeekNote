import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Phrases } from '../../components/Phrases.jsx';
import { useMediaQuery } from '../../hooks/useMediaQuery.js';
import { t } from '../../i18n/index.js';
import { cx, prefersReducedMotion } from '../../lib/format.js';
import { backendDotClass } from '../engine/BackendStatus.jsx';
import './search.css';

const isTyping = (target) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

function greetingKey(hour) {
  if (hour < 5) return 'greeting.night';
  if (hour < 11) return 'greeting.morning';
  if (hour < 13) return 'greeting.noon';
  if (hour < 18) return 'greeting.afternoon';
  return 'greeting.evening';
}

// Centred search hero on the open canvas (no card). The status chip states where inference
// runs (local) and which backend this device uses — WebGPU, or the WASM fallback.
export function SearchHero({ onSearch, probe, onOpenEngine, suggestions = [] }) {
  const [value, setValue] = useState('');
  // The full hint doesn't fit a phone-width field; use a shorter one rather than cutting it off.
  const compact = useMediaQuery('(max-width: 640px)');
  const inputRef = useRef(null);
  const formRef = useRef(null);
  const [hour] = useState(() => new Date().getHours());

  // "/" or Ctrl/⌘+K focuses search from anywhere outside a text field or dialog.
  useEffect(() => {
    const onKey = (event) => {
      if (document.querySelector('dialog[open]')) return;
      const slash = event.key === '/' && !isTyping(event.target);
      const combo = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey);
      if (!slash && !combo) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function submit(event) {
    event.preventDefault();
    const query = value.trim();
    if (!query) {
      inputRef.current?.focus();
      if (!prefersReducedMotion()) {
        formRef.current?.animate(
          [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(-6px,0,0)' }, { transform: 'translate3d(6px,0,0)' }, { transform: 'translate3d(-3px,0,0)' }, { transform: 'translate3d(0,0,0)' }],
          { duration: 360, easing: 'cubic-bezier(.2, 0, 0, 1)' },
        );
      }
      return;
    }
    onSearch(query);
  }

  return (
    <section className="hero reveal" style={{ '--i': 0 }} aria-labelledby="page-title">
      <div className="hero-chips">
        <span className="hero-chip hero-chip--accent"><Icon name="sparkle" /><span>{t(greetingKey(hour))}</span></span>
        <button className="hero-chip hero-chip--status" type="button" onClick={onOpenEngine} aria-label={t('engine.open')}>
          <Icon name="shield" /><span>{t('workspace.privacy')}</span>
          <span className="hero-chip-sep" aria-hidden="true" />
          <span className={cx('status-dot', backendDotClass(probe.backend))} /><span>{t(`backend.${probe.backend}Short`)}</span>
        </button>
      </div>
      <h1 id="page-title">{t('workspace.heroTitle')}</h1>
      <p className="hero-sub"><Phrases text={t('workspace.heroDescription')} /></p>

      <form ref={formRef} className="search-form" role="search" aria-label={t('search.label')} onSubmit={submit}>
        <Icon name="search" />
        <label className="sr-only" htmlFor="search-input">{t('search.label')}</label>
        <input ref={inputRef} id="search-input" type="search" value={value} onChange={(event) => setValue(event.target.value)} placeholder={t(compact ? 'search.placeholderShort' : 'search.placeholder')} autoComplete="off" enterKeyHint="search" />
        <span className="kbd search-kbd" aria-hidden="true">/</span>
        <button className="button button--primary" type="submit" aria-label={t('search.action')}><span>{t('search.action')}</span><Icon name="arrow" /></button>
      </form>

      {/* Suggestions come only from the user's own material (recent searches, indexed
          headings). With nothing to suggest, a short usage hint takes the row instead. */}
      {suggestions.length > 0 ? (
        <div className="search-suggest no-scrollbar">
          <span className="search-suggest-label">{t(suggestions.every((item) => item.source === 'history') ? 'search.recentLabel' : 'search.suggestedLabel')}</span>
          {suggestions.map((item) => (
            <button key={`${item.source}:${item.text}`} className="chip" type="button" onClick={() => { setValue(item.text); onSearch(item.text); }}>
              <Icon name={item.source === 'history' ? 'clock' : 'file'} />
              <span>{item.text}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="search-hint"><span className="kbd" aria-hidden="true">/</span><span>{t('search.hintKey')}</span></p>
      )}
    </section>
  );
}
