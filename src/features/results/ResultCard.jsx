import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { cx, fileExtension, formatNumber } from '../../lib/format.js';
import { highlight, trimLead } from '../../lib/highlight.js';
import { useLocale } from '../../hooks/useLocale.js';

const LINES = 5;
// The height change takes longer the farther it goes, so a long passage doesn't cover a
// thousand pixels in a few frames: 240 ms + 0.3 ms per px, at most 560 ms.
const durationFor = (distance) => Math.round(Math.min(560, 240 + distance * 0.3));

// While an excerpt opens or closes, the list scrolls along so the motion stays in view:
//   opening  the card would end below the visible part of the list: scroll down by what is
//            needed, never past the card's head (like scrollIntoView 'nearest');
//   closing  the card's head is above the visible part (the user read down to the button):
//            scroll up so the button stays under the pointer and the head comes back.
// Otherwise nothing scrolls. The scroll follows the box's real height every frame, so it runs
// on the same curve as the CSS transition, also when reversed half way. Wheel, touch, keys or
// a click stop it (the user takes over).
const EDGE = 20; // clear of the list's edge fade
const STOP_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
const NOOP = () => { };
function followInView({ card, box, to }) {
  const pane = card?.closest('.scroll-viewport');
  if (!pane || !box) return NOOP;
  const from = box.getBoundingClientRect().height;
  const change = to - from;
  if (Math.abs(change) < 1) return NOOP;
  // The visible band: the list, within the page column (below its top bar) and the window.
  const list = pane.getBoundingClientRect();
  const page = pane.closest('.content-viewport')?.getBoundingClientRect();
  const topbar = page ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-height')) || 0 : 0;
  const top = Math.max(list.top, page ? page.top + topbar : 0, 0) + EDGE;
  const bottom = Math.min(list.bottom, page ? page.bottom : innerHeight, innerHeight) - EDGE;
  const head = card.getBoundingClientRect();
  let distance = 0;
  // Opening: down by the part that would end below the band, at most until the head reaches
  // the top. Closing with the head above the band: up by as much as the box shrinks (the
  // button stays put), at most until the head is back at the top.
  if (change > 0) distance = Math.max(0, Math.min(head.bottom + change - bottom, head.top - top));
  else if (head.top < top) distance = -Math.min(-change, top - head.top);
  if (Math.abs(distance) < 1) return NOOP;
  const start = pane.scrollTop;
  const began = performance.now();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of STOP_EVENTS) pane.removeEventListener(type, stop);
  };
  const step = () => {
    const progress = Math.min(1, Math.max(0, (box.getBoundingClientRect().height - from) / change));
    pane.scrollTop = start + distance * progress;
    if (progress < 0.999 && performance.now() - began < 1000) frame = requestAnimationFrame(step);
    else stop();
  };
  for (const type of STOP_EVENTS) pane.addEventListener(type, stop, { passive: true });
  frame = requestAnimationFrame(step);
  return stop;
}

// One result = one parent paragraph. Child hits inside it are highlighted (several hits of the
// same paragraph share the card); keyword-stage results highlight the query terms. The header
// shows the breadcrumb, a page badge and the relevance label.
// Expand / collapse moves only the excerpt box: the text inside is laid out once and never
// moves; the box's height eases between LINES lines and the full passage, clipping the rest.
// A passage whose first match is far in starts at that sentence (trimLead), so the match is
// visible while collapsed.
export const ResultCard = memo(function ResultCard({ card, rank, terms, onOpen }) {
  useLocale(); // memoized: re-render on a language switch, not only when props change
  const cardRef = useRef(null);
  const boxRef = useRef(null);
  const textRef = useRef(null);
  const following = useRef(NOOP);
  useEffect(() => () => following.current(), []);
  const [expanded, setExpanded] = useState(false);
  const [box, setBox] = useState({ full: 0, line: 0 });
  const segments = useMemo(() => trimLead(highlight(card.content, { hits: card.lexical ? [] : card.hits.map((hit) => hit.clean), terms })), [card, terms]);

  useLayoutEffect(() => {
    const text = textRef.current;
    if (!text) return undefined;
    const measure = () => {
      const full = text.offsetHeight;
      const line = parseFloat(getComputedStyle(text).lineHeight) || 24;
      setBox((old) => (old.full === full && old.line === line ? old : { full, line }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    return () => observer.disconnect();
  }, [segments]);

  const collapsedHeight = box.line * LINES;
  const overflows = box.full > collapsedHeight + 1;
  const open = expanded || !overflows;
  const height = open ? box.full : collapsedHeight;
  const toggle = () => {
    const next = !expanded;
    following.current();
    following.current = followInView({ card: cardRef.current, box: boxRef.current, to: next ? box.full : collapsedHeight });
    setExpanded(next);
  };

  const crumbs = [card.fileName, ...card.sectionPath.slice(0, 2)];
  return (
    // --excerpt-ms: the box, its edge fade and the chevron share one duration
    <li ref={cardRef} className={cx('result-card', card.lexical && 'is-lexical')} style={{ '--i': rank, ...(box.full ? { '--excerpt-ms': `${durationFor(box.full - collapsedHeight)}ms` } : null) }}>
      <div className="result-head">
        <span className="result-rank" aria-hidden="true">{rank}</span>
        <nav className="result-crumbs" aria-label={t('results.breadcrumb')}>
          <span className="result-ext">{fileExtension(card.fileName)}</span>
          {crumbs.map((crumb, index) => <span key={index} className={cx(index === 0 && 'is-file')} title={crumb}>{crumb}</span>)}
        </nav>
        {card.page && <span className="page-badge" title={t('results.pageTitle', { page: card.page })}>P.{card.page}</span>}
        <span className={cx('relevance', `is-${card.label}`)} title={card.relevance !== undefined ? t('results.relevanceHint', { score: formatNumber(card.relevance, { maximumFractionDigits: 2 }) }) : undefined}>
          {t(`results.labels.${card.label}`)}
        </span>
      </div>
      <div ref={boxRef} className={cx('result-excerpt', !open && 'is-clipped')} style={box.full ? { height } : undefined}>
        <p ref={textRef} className="result-excerpt-text">
          {segments.map((segment, index) => (segment.kind ? <mark key={index} className={`mark-${segment.kind}`}>{segment.text}</mark> : segment.text))}
        </p>
      </div>
      <div className="result-actions">
        <button className="text-button" type="button" onClick={() => onOpen(card)}><Icon name="file" /><span>{t('results.openSource')}</span></button>
        {(overflows || expanded) && (
          <button className="text-button" type="button" aria-expanded={expanded} onClick={toggle}>
            <Icon name="chevron" className={cx(expanded && 'is-flipped')} /><span>{t(expanded ? 'kb.collapse' : 'kb.expand')}</span>
          </button>
        )}
        {card.hits.length > 1 && <span className="result-hitcount">{t('results.hitCount', { count: card.hits.length })}</span>}
      </div>
    </li>
  );
});
