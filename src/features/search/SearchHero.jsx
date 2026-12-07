import { memo, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../hooks/useLocale.js';
import { Icon } from '../../components/Icon.jsx';
import { Phrases } from '../../components/Phrases.jsx';
import { useMediaQuery } from '../../hooks/useMediaQuery.js';
import { useSearchQuery } from '../../hooks/useSearch.js';
import { t } from '../../i18n/index.js';
import { cx, prefersReducedMotion } from '../../lib/format.js';
import { BASE, EASE, FAST, SLOW } from '../../lib/motion.js';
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
const isLoading = (query) => query?.state === 'loading';
const NO_SUGGESTIONS = [];

// Refresh: the old chips fade out, the new set fades in (chips keyed by round), and the button
// turns once meanwhile. The label and the button keep their place; only the chips change.
const LEAVE_MS = FAST;
const REFRESH_MS = FAST + BASE;

function SuggestionRow({ suggestions, round, onRefresh, onPick }) {
  const [phase, setPhase] = useState('idle'); // idle → leaving → loading → idle
  const timers = useRef([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  function refresh() {
    if (phase !== 'idle') return;
    if (prefersReducedMotion()) { onRefresh(); return; }
    setPhase('leaving');
    timers.current = [
      setTimeout(() => { onRefresh(); setPhase('loading'); }, LEAVE_MS),
      setTimeout(() => setPhase('idle'), REFRESH_MS),
    ];
  }
  const busy = phase !== 'idle';
  return (
    <div className="search-suggest">
      <span className="search-suggest-label">{t(suggestions.every((item) => item.source === 'history') ? 'search.recentLabel' : 'search.suggestedLabel')}</span>
      {/* Right after the label, so the chips can use the rest of the row */}
      {onRefresh && (
        <button className={cx('icon-button icon-button--sm suggest-refresh', busy && 'is-loading')} type="button" onClick={refresh} aria-busy={busy} aria-label={t('search.refreshSuggestions')} title={t('search.refreshSuggestions')}><Icon name="retry" /></button>
      )}
      <div className={cx('suggest-set no-scrollbar', phase === 'leaving' && 'is-leaving')} style={{ '--n': suggestions.length }}>
        {suggestions.map((item, index) => (
          <button key={`${round}:${item.source}:${item.text}`} style={{ '--i': index }} className="chip suggest-chip" type="button" title={item.text} onClick={() => onPick(item.text)}>
            <Icon name={item.source === 'history' ? 'clock' : 'file'} />
            <span>{item.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// Memoized: during an import the page re-renders often; the hero only when its own props or the
// language change.
export const SearchHero = memo(function SearchHero({ onSearch, onType, probe, onOpenEngine, search, suggestions = NO_SUGGESTIONS, suggestionRound = 0, onRefreshSuggestions = null }) {
  useLocale();
  const searching = useSearchQuery(search, isLoading);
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
          { duration: SLOW, easing: EASE },
        );
      }
      return;
    }
    onSearch(query);
  }

  return (
    <section className="hero reveal" style={{ '--i': 1 }} aria-labelledby="page-title">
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
        <input ref={inputRef} id="search-input" type="search" value={value} onChange={(event) => { setValue(event.target.value); onType?.(event.target.value); }} placeholder={t(compact ? 'search.placeholderShort' : 'search.placeholder')} autoComplete="off" enterKeyHint="search" />
        <span className="kbd search-kbd" aria-hidden="true">/</span>
        <button className={cx('button button--primary', searching && 'is-searching')} type="submit" aria-label={t('search.action')} aria-busy={searching}><span>{t(searching ? 'search.searching' : 'search.action')}</span><Icon name="arrow" /></button>
      </form>

      {/* Suggestions come only from the user's own material (recent searches, indexed
          headings). With nothing to suggest, a short usage hint takes the row instead. */}
      {suggestions.length > 0 ? (
        <SuggestionRow suggestions={suggestions} round={suggestionRound} onRefresh={onRefreshSuggestions} onPick={(text) => { setValue(text); onSearch(text); }} />
      ) : (
        <p className="search-hint"><span className="kbd" aria-hidden="true">/</span><span>{t('search.hintKey')}</span></p>
      )}
    </section>
  );
});
