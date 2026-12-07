import { useEffect, useMemo, useRef } from 'react';
import hljs from 'highlight.js/lib/common';
import { t } from '../../../i18n/index.js';
import { cx } from '../../../lib/format.js';
import { splitHtmlLines } from '../../../lib/codeLines.js';

// Jupyter notebook, laid out as Jupyter shows it: Markdown cells as text, code cells with their
// execution count, syntax colours and outputs (text, errors, images). Cells with a match are
// marked (matched code lines tinted) and the first one is scrolled into view.
// Nothing from the notebook is inserted as HTML: Markdown is turned into elements here, images
// come from the notebook's own base64 data, links are shown but not followed, and remote images
// are not fetched (their alt text is shown).
const OUTPUT_LINES = 400;
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const imageSrc = ({ mime, data }) => (mime === 'image/svg+xml' ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data)}` : `data:${mime};base64,${data}`);

// ---------- Markdown → elements (the subset notebooks use) ----------
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(!\[[^\]]*\]\([^)\s]*(?:\s+"[^"]*")?\))|(\[[^\]]+\]\([^)]*\))|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(\$[^$\n]+\$)|(<br\s*\/?>)|(<[^>]+>)/g;
function inline(text, attachments, key = 'i') {
  const out = [];
  let at = 0;
  let n = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) out.push(text.slice(at, match.index));
    const [token, code, strong, image, link, em, math, br] = match;
    const k = `${key}${n++}`;
    if (code) out.push(<code key={k}>{code.slice(1, -1)}</code>);
    else if (strong) out.push(<strong key={k}>{inline(strong.slice(2, -2), attachments, k)}</strong>);
    else if (image) {
      const [, alt, target] = /^!\[([^\]]*)\]\(([^)\s]*)/.exec(image);
      const attached = target.startsWith('attachment:') ? attachments?.[decodeURIComponent(target.slice(11))] : null;
      out.push(attached ? <img key={k} className="nb-md-img" src={imageSrc(attached)} alt={alt} /> : <span key={k} className="nb-md-alt">{alt || target}</span>);
    } else if (link) {
      const [, label] = /^\[([^\]]+)\]/.exec(link);
      out.push(<span key={k} className="nb-md-link">{inline(label, attachments, k)}</span>);
    } else if (em) out.push(<em key={k}>{inline(em.slice(1, -1), attachments, k)}</em>);
    else if (math) out.push(<span key={k} className="nb-math">{math}</span>);
    else if (br) out.push(<br key={k} />);
    // other HTML tags: dropped, their text stays
    at = match.index + token.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
// Soft line breaks join with a space, except between CJK characters.
const joinLines = (lines) => lines.reduce((text, line) => (!text ? line : /[\u3000-\u9fff\uff00-\uffef]$/.test(text) && /^[\u3000-\u9fff\uff00-\uffef]/.test(line) ? text + line : `${text} ${line}`), '');
const cellsOf = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());

function Markdown({ source, attachments }) {
  const blocks = [];
  const lines = source.split('\n');
  let i = 0;
  const key = () => `b${blocks.length}`;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const body = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i]);
      i += 1;
      blocks.push(<pre key={key()} className="nb-md-code"><code>{body.join('\n')}</code></pre>);
      continue;
    }
    if (/^\s*\$\$/.test(line)) {
      const body = [line];
      if (!(line.trim().length > 2 && line.trim().endsWith('$$'))) while (++i < lines.length) { body.push(lines[i]); if (lines[i].trim().endsWith('$$')) break; }
      i += 1;
      blocks.push(<div key={key()} className="nb-math nb-math--block">{body.join('\n')}</div>);
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const Tag = `h${Math.min(6, heading[1].length)}`;
      blocks.push(<Tag key={key()}>{inline(heading[2], attachments)}</Tag>);
      i += 1;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { blocks.push(<hr key={key()} />); i += 1; continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) {
      const head = cellsOf(line);
      const rows = [];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cellsOf(lines[i++]));
      blocks.push(
        <div key={key()} className="nb-md-table"><table>
          <thead><tr>{head.map((cell, c) => <th key={c}>{inline(cell, attachments)}</th>)}</tr></thead>
          <tbody>{rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{inline(cell, attachments)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      const ordered = /\d/.test(item[2]);
      const items = [];
      while (i < lines.length) {
        const next = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (next && /\d/.test(next[2]) === ordered) { items.push({ depth: Math.floor(next[1].length / 2), text: [next[3]] }); i += 1; }
        else if (items.length && lines[i].trim() && /^\s{2,}/.test(lines[i])) { items.at(-1).text.push(lines[i].trim()); i += 1; }
        else break;
      }
      const List = ordered ? 'ol' : 'ul';
      blocks.push(<List key={key()}>{items.map((entry, n) => <li key={n} style={entry.depth ? { marginLeft: `${entry.depth * 1.4}em` } : undefined}>{inline(joinLines(entry.text), attachments)}</li>)}</List>);
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push(<blockquote key={key()}>{inline(joinLines(quote), attachments)}</blockquote>);
      continue;
    }
    if (!line.trim()) { i += 1; continue; }
    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !/^\s{0,3}(#{1,6}\s|`{3,}|~{3,}|>|\$\$)|^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) paragraph.push(lines[i++].trim());
    if (!paragraph.length) { paragraph.push(lines[i++].trim()); }
    blocks.push(<p key={key()}>{inline(joinLines(paragraph), attachments)}</p>);
  }
  return <div className="nb-md">{blocks}</div>;
}

// ---------- Cells ----------
function Output({ output }) {
  if (output.kind === 'image') return <img className="nb-image" src={imageSrc(output)} alt="" />;
  const lines = output.text.replace(/\n$/, '').split('\n');
  const shown = lines.length > OUTPUT_LINES ? lines.slice(0, OUTPUT_LINES) : lines;
  return (
    <pre className={cx('nb-text', output.kind === 'error' && 'is-error', output.name === 'stderr' && 'is-stderr')}>
      {shown.join('\n')}
      {shown.length < lines.length && <span className="nb-more">{'\n'}{t('reader.moreLines', { count: lines.length - shown.length })}</span>}
    </pre>
  );
}

function CodeCell({ cell, language, hitLines }) {
  const html = useMemo(() => {
    const lang = hljs.getLanguage(language) ? language : null;
    const text = cell.source;
    return lang ? splitHtmlLines(hljs.highlight(text, { language: lang, ignoreIllegals: true }).value) : text.split('\n').map(escapeHtml);
  }, [cell.source, language]);
  return (
    <>
      <div className="nb-input">
        <span className="nb-prompt" aria-hidden="true">[{cell.count ?? ' '}]</span>
        <pre className="nb-code hljs"><code>{html.map((line, index) => <span key={index} className={cx('nb-line', hitLines?.has(index + 1) && 'is-hit')} dangerouslySetInnerHTML={{ __html: line || ' ' }} />)}</code></pre>
      </div>
      {cell.outputs.length > 0 && (
        <div className="nb-outputs">
          {cell.outputs.map((output, index) => <Output key={index} output={output} />)}
        </div>
      )}
    </>
  );
}

// Which cells (and code lines) the matches are in: the cell each hit came from, plus cells
// whose text contains a sentence of a hit (a passage can run over several cells).
function matchCells(cells, hits = []) {
  const marked = new Map(); // cell index → Set of matched code lines
  const add = (index) => { if (!marked.has(index)) marked.set(index, new Set()); return marked.get(index); };
  for (const hit of hits) {
    const source = hit.source;
    if (source?.cell) {
      const lines = add(source.cell);
      if (source.kind === 'code' && source.line) for (let line = source.line; line <= (source.endLine ?? source.line); line++) lines.add(line);
    }
    const probes = (hit.clean ?? '').split(/(?<=[。！？!?；;])|(?<=[.](?=\s))|\n/u).map((part) => part.trim()).filter((part) => part.length >= 8).map((part) => part.slice(0, 60));
    for (const cell of cells) {
      if (marked.has(cell.index) && source?.cell === cell.index) continue;
      const haystack = cell.type === 'code' ? `${cell.source}\n${cell.outputs.map((output) => output.text ?? '').join('\n')}` : cell.source;
      if (probes.some((probe) => haystack.includes(probe))) add(cell.index);
    }
  }
  return marked;
}

export function NotebookViewer({ notebook, hits, onReady }) {
  const rootRef = useRef(null);
  const cells = notebook?.cells ?? [];
  const marked = useMemo(() => matchCells(cells, hits), [cells, hits]);
  useEffect(() => {
    let cancelled = false;
    const root = rootRef.current;
    const first = root?.querySelector('.nb-cell.is-hit');
    // Pictures above the match take their height once decoded; wait for them so the jump
    // lands on the match (the reader reveals after a limit anyway).
    const above = first ? [...root.querySelectorAll('img')].filter((img) => img.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) : [];
    Promise.all(above.map((img) => img.decode().catch(() => { }))).then(() => requestAnimationFrame(() => {
      if (cancelled) return;
      first?.scrollIntoView({ block: 'center' });
      onReady?.();
    }));
    return () => { cancelled = true; };
  }, [notebook, marked]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={rootRef} className="nb-view">
      {cells.map((cell) => {
        const hit = marked.get(cell.index);
        return (
          <section key={cell.index} className={cx('nb-cell', `is-${cell.type}`, hit && 'is-hit')} data-cell={cell.index}>
            {cell.type === 'code' && <CodeCell cell={cell} language={notebook.language} hitLines={hit} />}
            {cell.type === 'markdown' && <Markdown source={cell.source} attachments={cell.attachments} />}
            {cell.type === 'raw' && cell.source.trim() && <pre className="nb-raw">{cell.source}</pre>}
          </section>
        );
      })}
      {!cells.length && <p className="reader-status">{t('reader.failed')}</p>}
    </div>
  );
}

