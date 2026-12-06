import { useEffect, useMemo, useRef } from 'react';
import hljs from 'highlight.js/lib/common';
import { cx } from '../../../lib/format.js';
import { hitLines, splitHtmlLines } from '../../../lib/codeLines.js';

// Source view with line numbers and syntax colouring (Markdown, plain text, code). Matched
// lines are tinted and the first one is scrolled into view.
const HIGHLIGHT_LIMIT = 400 * 1024;
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function CodeViewer({ text, language, hits, terms = [], onReady }) {
  const rootRef = useRef(null);
  const plain = useMemo(() => text.split(/\r?\n/), [text]);
  const html = useMemo(() => {
    const lang = language && hljs.getLanguage(language) ? language : null;
    if (!lang || text.length > HIGHLIGHT_LIMIT) return plain.map(escapeHtml);
    return splitHtmlLines(hljs.highlight(text.replace(/\r\n/g, '\n'), { language: lang, ignoreIllegals: true }).value);
  }, [text, language, plain]);
  const marked = useMemo(() => hitLines(plain, hits), [plain, hits]);
  // Lines of the matched blocks that contain a search term (all matched lines if none do).
  const termLines = useMemo(() => {
    const needles = terms.filter((term) => term.length >= 2).map((term) => term.toLowerCase());
    const lines = [...marked].filter((line) => needles.some((needle) => plain[line - 1]?.toLowerCase().includes(needle)));
    return new Set(lines.length ? lines : marked);
  }, [marked, terms, plain]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => { rootRef.current?.querySelector('.is-term, .is-hit')?.scrollIntoView({ block: 'center' }); onReady?.(); });
    return () => cancelAnimationFrame(frame);
  }, [html, termLines]);
  const width = String(plain.length).length;
  return (
    <div ref={rootRef} className="code-view hljs" style={{ '--gutter': `${width + 1}ch` }}>
      <ol>
        {html.map((line, index) => (
          <li key={index} className={cx(marked.has(index + 1) && 'is-hit', termLines.has(index + 1) && 'is-term')}>
            <span className="code-ln" aria-hidden="true">{index + 1}</span>
            <code dangerouslySetInnerHTML={{ __html: line || ' ' }} />
          </li>
        ))}
      </ol>
    </div>
  );
}
