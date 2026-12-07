import { useEffect, useRef, useState } from 'react';
import { t } from '../../../i18n/index.js';

// Word preview: docx-preview lays the document out as pages (fonts, tables, headers, page
// breaks) inside the panel, scaled to its width. Matched passages are found in the rendered
// text and their paragraph or table row is highlighted.
// Each needle keeps the index of its passage in `hits`, so a marked block knows which match
// it belongs to (data-hit; the reader's hit counter goes in that order, see useHits).
const needlesOf = (hits = []) => hits.flatMap((hit, at) => (hit.clean ?? '')
  .split(/\n|\s\|\s|(?<=[。！？!?；;])|(?<=[.](?=\s))/u)
  .map((part) => part.replace(/^\|\s*|\s*\|$/g, '').trim())
  .filter((part) => part.length >= 6 && !/^-+(\s*\|\s*-+)*$/.test(part))
  .map((part) => ({ text: part.slice(0, 80), at })));

function markHits(root, hits) {
  const needles = needlesOf(hits);
  if (!needles.length) return null;
  const blocks = [...root.querySelectorAll('p, td, li')];
  let first = null;
  for (const needle of needles) {
    const block = blocks.find((element) => element.textContent.replace(/\s+/g, ' ').includes(needle.text));
    if (!block) continue;
    const target = block.closest('tr') ?? block;
    // A block shared by several passages belongs to the earliest one.
    if (!target.classList.contains('docx-hit')) target.dataset.hit = needle.at;
    target.classList.add('docx-hit');
    first ??= target;
  }
  return first;
}

// docx-preview puts every Word section that follows a section break (cover → contents →
// body) into the same page box as separate <article>s, so one "page" holds several pages of
// content plus the white space left on each, which reads as blank pages in between. Each
// article gets its own page box here, with a copy of the page frame (size, margins, header
// and footer). Articles with no visible content are dropped.
function splitSections(host) {
  for (const section of [...host.querySelectorAll('section.docx')]) {
    const articles = [...section.children].filter((child) => child.tagName === 'ARTICLE');
    if (articles.length < 2) continue;
    const frame = [...section.children].filter((child) => child.tagName !== 'ARTICLE');
    let after = section;
    articles.slice(1).forEach((article) => {
      const visible = article.textContent.trim() || article.querySelector('img, svg, table, canvas');
      if (!visible) { article.remove(); return; }
      const page = section.cloneNode(false);
      // Header first, then the content, then the footer: the same order as the original box.
      frame.filter((child) => child.tagName === 'HEADER').forEach((child) => page.append(child.cloneNode(true)));
      page.append(article);
      frame.filter((child) => child.tagName !== 'HEADER').forEach((child) => page.append(child.cloneNode(true)));
      after.after(page);
      after = page;
    });
  }
}

// docx-preview starts a new page only at explicit or recorded page breaks; a document saved
// without them (generated reports, other editors) becomes pages several page-heights tall.
// Pages that overflow are split at block boundaries (paragraphs, tables, figures) into page
// boxes of the real page height. A single block taller than a page keeps a page of its own.
function newPage(section, article) {
  const page = section.cloneNode(false);
  [...section.children].filter((child) => child.tagName === 'HEADER').forEach((child) => page.append(child.cloneNode(true)));
  const body = article.cloneNode(false);
  page.append(body);
  [...section.children].filter((child) => child.tagName === 'FOOTER').forEach((child) => page.append(child.cloneNode(true)));
  section.after(page);
  return { page, body };
}
const hasContent = (node) => Boolean(node.textContent.trim() || node.querySelector('img, svg, table, canvas'));
// Pages whose content area shows nothing (only blank paragraphs or breaks) are removed.
function dropEmpty(host) {
  const pages = [...host.querySelectorAll('section.docx')];
  for (const page of pages) {
    const articles = [...page.querySelectorAll(':scope > article')];
    if (pages.length > 1 && articles.length && !articles.some(hasContent)) page.remove();
  }
}
function paginate(host) {
  const queue = [...host.querySelectorAll('section.docx')];
  let guard = 0;
  while (queue.length && guard++ < 2000) {
    const section = queue.shift();
    const article = section.querySelector(':scope > article');
    if (!article) continue;
    const style = getComputedStyle(section);
    const limit = parseFloat(style.minHeight) - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    // Slight overflow (font metrics differ from Word's) just lets the page grow a little.
    if (!(limit > 100) || article.offsetHeight <= limit * 1.3) continue;
    const top = article.getBoundingClientRect().top;
    const blocks = [...article.children];
    const cut = blocks.findIndex((block, index) => index > 0 && block.getBoundingClientRect().bottom - top > limit + 2);
    if (cut < 0) continue;
    const { page, body } = newPage(section, article);
    blocks.slice(cut).forEach((block) => body.append(block));
    queue.unshift(page);
  }
}

// Pages are scaled to the reader's column width (up or down), the same width as PDF pages.
function fit(host) {
  const page = host.querySelector('section.docx');
  if (!page || !host.clientWidth) return;
  host.style.setProperty('--docx-zoom', '1');
  host.style.setProperty('--docx-zoom', String(Math.min(1.5, host.clientWidth / page.offsetWidth)));
}
export function DocxViewer({ bytes, hits, onReady }) {
  const hostRef = useRef(null);
  const styleRef = useRef(null);
  const [state, setState] = useState('loading');
  // Layout once per file…
  useEffect(() => {
    let cancelled = false;
    setState('loading');
    (async () => {
      const { renderAsync } = await import('docx-preview');
      const host = hostRef.current;
      if (!host || cancelled) return;
      host.replaceChildren();
      await renderAsync(new Blob([bytes]), host, styleRef.current, {
        className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false,
        renderHeaders: true, renderFooters: true, renderFootnotes: true, useBase64URL: true, experimental: false,
      });
      if (cancelled) return;
      host.style.setProperty('--docx-zoom', '1');
      splitSections(host);
      paginate(host);
      dropEmpty(host);
      // Each rendered page is one navigable page of the reader.
      host.querySelectorAll('section.docx').forEach((section, index) => { section.dataset.page = String(index + 1); });
      fit(host);
      setState('ready');
    })().catch(() => { if (!cancelled) { setState('error'); onReady?.(); } });
    return () => { cancelled = true; };
  }, [bytes]);
  useEffect(() => {
    const host = hostRef.current;
    if (state !== 'ready' || !host) return undefined;
    let width = host.clientWidth;
    const observer = new ResizeObserver(() => { if (host.clientWidth > 0 && Math.abs(host.clientWidth - width) > 1) { width = host.clientWidth; fit(host); } });
    observer.observe(host);
    return () => observer.disconnect();
  }, [state]);
  // …highlights follow the hit without laying the document out again.
  useEffect(() => {
    const host = hostRef.current;
    if (state !== 'ready' || !host) return undefined;
    host.querySelectorAll('.docx-hit').forEach((element) => { element.classList.remove('docx-hit'); delete element.dataset.hit; });
    const first = markHits(host, hits);
    const frame = requestAnimationFrame(() => { first?.scrollIntoView({ block: 'center' }); onReady?.(); });
    return () => cancelAnimationFrame(frame);
  }, [state, hits]);
  return (
    <div className="docx-view">
      <div ref={styleRef} />
      {state === 'loading' && <p className="reader-status is-delayed">{t('reader.loading')}</p>}
      {state === 'error' && <p className="reader-status is-error">{t('reader.previewFailed')}</p>}
      <div ref={hostRef} className="docx-host" />
    </div>
  );
}