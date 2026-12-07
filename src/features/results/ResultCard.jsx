import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Expandable } from '../../components/Expandable.jsx';
import { Icon } from '../../components/Icon.jsx';
import { t } from '../../i18n/index.js';
import { cx, fileExtension, formatNumber } from '../../lib/format.js';
import { highlight, trimLead } from '../../lib/highlight.js';
import { useLocale } from '../../hooks/useLocale.js';
import { expandDuration } from '../../lib/motion.js';

const LINES = 5;

// One result = one parent paragraph. Child hits inside it are highlighted (several hits of the
// same paragraph share the card); keyword-stage results highlight the query terms. The header
// shows the breadcrumb, a page badge and the relevance label.
// Expand / collapse (Expandable, the same as everywhere): the excerpt opens downward in place,
// and closes with its bottom edge (the button) held where it is. The text inside is laid out
// once; the box only reveals or clips it between LINES lines and the full passage.
// A passage whose first match is far in starts at that sentence (trimLead), so the match is
// visible while collapsed.
export const ResultCard = memo(function ResultCard({ card, rank, terms, onOpen }) {
  useLocale(); // memoized: re-render on a language switch, not only when props change
  const textRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [full, setFull] = useState(0);
  const [line, setLine] = useState(0);
  const segments = useMemo(() => trimLead(highlight(card.content, { hits: card.lexical ? [] : card.hits.map((hit) => hit.clean), terms })), [card, terms]);
  useLayoutEffect(() => {
    if (textRef.current) setLine(parseFloat(getComputedStyle(textRef.current).lineHeight) || 24);
  }, [segments]);

  const collapsedHeight = line * LINES;
  const overflows = full > collapsedHeight + 1;
  const open = expanded || !overflows;
  const toggle = () => setExpanded((value) => !value);

  const crumbs = [card.fileName, ...card.sectionPath.slice(0, 2)];
  return (
    // --excerpt-ms: the box, its edge fade and the chevron share one duration
    <li className={cx('result-card', card.lexical && 'is-lexical')} style={{ '--i': rank, ...(full ? { '--excerpt-ms': `${expandDuration(full - collapsedHeight)}ms` } : null) }}>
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
      <Expandable className={cx('result-excerpt', !open && 'is-clipped')} open={open} collapsed={collapsedHeight} onMeasure={setFull}>
        <p ref={textRef} className="result-excerpt-text">
          {segments.map((segment, index) => (segment.kind ? <mark key={index} className={`mark-${segment.kind}`}>{segment.text}</mark> : segment.text))}
        </p>
      </Expandable>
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
