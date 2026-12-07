import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from '../../hooks/useLocale.js';
import { Dialog } from '../../components/Dialog.jsx';
import { Icon } from '../../components/Icon.jsx';
import { ScrollArea } from '../../components/ScrollArea.jsx';
import { t } from '../../i18n/index.js';
import { cx, formatSize, badgeExtension } from '../../lib/format.js';
import { highlight } from '../../lib/highlight.js';
import { CODE_LANGUAGES } from '../../config/formats.js';
import { CodeViewer } from './viewers/CodeViewer.jsx';
import { NotebookViewer } from './viewers/NotebookViewer.jsx';
import { DocxViewer } from './viewers/DocxViewer.jsx';
import { SheetViewer } from './viewers/SheetViewer.jsx';
import { SlideViewer } from './viewers/SlideViewer.jsx';
import { PdfViewer } from './viewers/PdfViewer.jsx';
import { usePages } from './usePages.js';
import { useHits } from './useHits.js';
import './viewers/viewers.css';

// Full-screen reader for one document, with a preview that fits the format:
//   PDF             pdf.js page rendering, the stored boxes of the matches drawn on the page
//   Word (.docx)    paginated office layout (docx-preview), matched paragraphs / rows marked
//   Excel (.xlsx)   grid with column letters, row numbers and sheet tabs, matched rows marked
//   PowerPoint      16:9 slides in order, matched slides marked
//   Markdown, TXT,  line-numbered source with syntax colouring, matched lines marked
//   source code
// Only the original is shown. Formats without a rendering (legacy .doc) show their stored text
// laid out as one page.
//   target = { docId, fileName, format, page?, parentId?, hits?: [{ clean, source }] }
// Formats without a rendering (legacy .doc): the extracted text, laid out as pages of about
// one A4 page each (paragraphs never split), with the matched passage highlighted and in
// view. No section labels or page numbers inside the text; pages are navigated from the bar.
const PAGE_UNITS = 1500; // CJK characters per page; Latin letters count about half
const unitsOf = (text) => { let n = 0; for (const ch of text) n += /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/u.test(ch) ? 1 : 0.55; return n + 40; };
// Passages (parents) are kept whole on a page; a page closes before the passage that would
// overflow it. A passage longer than a page gets a page of its own (the sheet grows).
function paginate(outline) {
  const pages = [[]];
  let used = 0;
  for (const parent of outline) {
    const size = unitsOf(parent.content);
    if (used && used + size > PAGE_UNITS) { pages.push([]); used = 0; }
    pages.at(-1).push(parent);
    used += size;
  }
  return pages.filter((page) => page.length);
}
// Highlighted segments of a passage → paragraphs (split at blank lines after highlighting, so
// a match that spans paragraphs is still found).
function paragraphsOf(segments) {
  const out = [[]];
  for (const segment of segments) {
    segment.text.split(/(\n{2,})/).forEach((part, index) => {
      if (index % 2) { out.push([]); return; }
      if (part) out.at(-1).push({ ...segment, text: part });
    });
  }
  return out.filter((paragraph) => paragraph.some((segment) => segment.text.trim()));
}
function TextPages({ outline, target, onReady }) {
  const bodyRef = useRef(null);
  const pages = useMemo(() => paginate(outline), [outline]);
  const hitTexts = target.hits?.map((hit) => hit.clean) ?? [];
  useEffect(() => {
    const frame = requestAnimationFrame(() => { bodyRef.current?.querySelector('mark, .is-target')?.scrollIntoView({ block: 'center' }); onReady?.(); });
    return () => cancelAnimationFrame(frame);
  }, [outline, target]);
  return (
    <div ref={bodyRef} className="text-pages">
      {pages.map((page, index) => (
        <article key={index} className="text-page" data-page={index + 1}>
          {page.map((parent) => {
            const isTarget = (target.parentIds ?? [target.parentId]).includes(parent.id);
            const segments = isTarget ? highlight(parent.content, { hits: hitTexts, terms: target.terms ?? [] }) : [{ text: parent.content, kind: null }];
            return (
              <div key={parent.id} className={cx('text-passage', isTarget && 'is-target')}>
                {paragraphsOf(segments).map((paragraph, at) => (
                  <p key={at}>{paragraph.map((segment, k) => (segment.kind ? <mark key={k} className={`mark-${segment.kind}`}>{segment.text}</mark> : segment.text))}</p>
                ))}
              </div>
            );
          })}
        </article>
      ))}
    </div>
  );
}

// Previous / next and a page field. Typing a number and pressing Enter (or leaving the field)
// jumps there; the field follows the page in view otherwise.
function Pager({ pager, slides }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    const number = Number.parseInt(draft, 10);
    if (Number.isFinite(number)) pager.go(number);
    setDraft(null);
  };
  return (
    <div className="reader-pager" role="group" aria-label={t('reader.pages')}>
      <button className="icon-button icon-button--sm" type="button" onClick={() => pager.go(pager.page - 1)} disabled={pager.page <= 1} aria-label={t('reader.prevPage')} title={t('reader.prevPage')}><Icon name="chevron" className="is-flipped" /></button>
      <input
        className="reader-page-input"
        type="text"
        inputMode="numeric"
        value={draft ?? String(pager.page || 1)}
        aria-label={t('reader.pageInput')}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, '').slice(0, 5))}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit(); event.currentTarget.blur(); } if (event.key === 'Escape') { event.stopPropagation(); setDraft(null); event.currentTarget.blur(); } }}
        onBlur={() => { if (draft !== null) commit(); }}
      />
      <span className="reader-page-total">{t(slides ? 'reader.slideTotal' : 'reader.pageTotal', { pages: pager.pages })}</span>
      <button className="icon-button icon-button--sm" type="button" onClick={() => pager.go(pager.page + 1)} disabled={pager.page >= pager.pages} aria-label={t('reader.nextPage')} title={t('reader.nextPage')}><Icon name="chevron" /></button>
    </div>
  );
}
// Previews made of pages: PDF pages, Word pages, slides.
const REVEAL_LIMIT_MS = 2500;
const SPINNER_DELAY_MS = 250;
const SPINNER_MIN_MS = 1000;
const PAGED = new Set(['pdf', 'docx', 'slides', 'text']);
// Which preview a stored document gets (null: extracted text only, e.g. legacy .doc).
function previewKind(format) {
  if (format === 'doc') return 'text';
  if (format === 'pdf') return 'pdf';
  if (format === 'docx') return 'docx';
  if (format === 'xlsx') return 'sheet';
  if (format === 'pptx') return 'slides';
  if (format === 'ipynb') return 'notebook';
  if (['md', 'markdown', 'txt'].includes(format) || CODE_LANGUAGES[`.${format}`]) return 'code';
  return 'text';
}
const languageOf = (format) => (format === 'md' || format === 'markdown' ? 'markdown' : format === 'txt' ? null : CODE_LANGUAGES[`.${format}`]);
const decode = (bytes) => new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');

// Opened documents (outline + original bytes) stay in memory for quick reopening; document ids
// include the content hash, so an entry never goes stale.
const CACHE_SIZE = 6;
const cache = new Map();
function remember(docId, entry) {
  cache.delete(docId);
  cache.set(docId, entry);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
}

// Memoized: it is rendered with the page (closed most of the time) and re-renders only when
// its own props or the language change.
export const ReaderPanel = memo(function ReaderPanel({ open, target, library, onClose, onAfterClose }) {
  useLocale();
  const docId = target?.docId ?? null;
  const [loaded, setLoaded] = useState({ docId: null });
  const scrollRef = useRef(null);
  const kind = previewKind(target?.format);
  // The document shown: what was loaded for it, else the cache, else still loading. Derived
  // (not set in an effect), so a cached document renders ready in the very first frame.
  const current = loaded.docId === docId ? loaded : cache.has(docId) ? { docId, status: 'ready', ...cache.get(docId) } : { docId, status: 'loading' };
  useEffect(() => {
    if (!open || !docId || cache.has(docId) || loaded.docId === docId) return undefined;
    let cancelled = false;
    // Formats with a rendering need only the original bytes; the rest (legacy .doc) show their
    // stored text as the page.
    // Sheets, slides and notebooks arrive parsed from the engine worker; the other previews
    // render the original bytes.
    const structured = kind === 'sheet' || kind === 'slides' || kind === 'notebook';
    Promise.all([
      kind === 'text' ? library.outline(docId) : null,
      kind !== 'text' && !structured ? library.file(docId) : null,
      structured ? library.previewSections(docId, kind) : null,
    ]).then(([outline, bytes, sections]) => {
      const entry = { outline, bytes: bytes ? new Uint8Array(bytes) : null, sections };
      remember(docId, entry);
      if (!cancelled) setLoaded({ docId, status: 'ready', ...entry });
    }).catch(() => { if (!cancelled) setLoaded({ docId, status: 'error' }); });
    return () => { cancelled = true; };
  }, [open, docId]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = current.status === 'ready';
  const missingFile = ready && !current.bytes && !current.sections && !current.outline;
  const paged = PAGED.has(kind) && ready && !missingFile;
  const pager = usePages(scrollRef, open && paged ? docId : null);
  const meta = target ? [
    target.sectionPath?.slice(0, 2).join(' / '),
    target.meta?.size ? formatSize(target.meta.size) : null,
  ].filter(Boolean) : [];
  const text = useMemo(() => (kind === 'code' && current.bytes ? decode(current.bytes) : ''), [kind, current.bytes]);
  // The document stays invisible while it renders and jumps to the match (pages drawing,
  // Word layout, scrolling), then appears. Shown once per document, so reopening it or moving
  // to another match never hides it again. A slow viewer is revealed after REVEAL_LIMIT_MS.
  // Loading indicator: only when the document isn't there almost at once. Ready within
  // SPINNER_DELAY_MS (most opens, every reopen) → it simply appears; otherwise the spinner
  // shows, for at least SPINNER_MIN_MS so it never blinks, and the document fades in after it.
  const [shownFor, setShownFor] = useState(null);
  const [spinnerFor, setSpinnerFor] = useState(null); // { docId, at }
  const revealed = shownFor === docId;
  // The match it opened at counts as the current one as soon as the document is shown.
  const hitNav = useHits(scrollRef, kind, open && ready && target?.hits?.length ? target : null, revealed);
  const spinner = useRef(null);
  spinner.current = spinnerFor?.docId === docId ? spinnerFor : null;
  const revealTimer = useRef(0);
  const onReady = useCallback(() => {
    if (revealTimer.current) return;
    const wait = spinner.current ? Math.max(0, spinner.current.at + SPINNER_MIN_MS - performance.now()) : 0;
    if (!wait) { setShownFor(docId); return; }
    revealTimer.current = setTimeout(() => { revealTimer.current = 0; setShownFor(docId); }, wait);
  }, [docId]);
  useEffect(() => () => { clearTimeout(revealTimer.current); revealTimer.current = 0; }, [docId]);
  useEffect(() => {
    if (!open || !docId || revealed) return undefined;
    const timer = setTimeout(() => setSpinnerFor({ docId, at: performance.now() }), SPINNER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [open, docId, revealed]);
  useEffect(() => {
    if (!open || !ready || revealed) return undefined;
    const timer = setTimeout(onReady, REVEAL_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [open, ready, revealed, onReady]);
  const loading = Boolean(spinner.current) && !revealed && current.status !== 'error' && !missingFile;
  const preview = ready && !missingFile && target && {
    pdf: <PdfViewer bytes={current.bytes} hits={target.hits} startPage={target.page ?? 1} jump={target} onReady={onReady} />,
    docx: <DocxViewer bytes={current.bytes} hits={target.hits} onReady={onReady} />,
    sheet: <SheetViewer sections={current.sections} hits={target.hits} onReady={onReady} />,
    slides: <SlideViewer sections={current.sections} hits={target.hits} onReady={onReady} />,
    notebook: <NotebookViewer notebook={current.sections} hits={target.hits} onReady={onReady} />,
    text: null,
    code: <CodeViewer text={text} language={languageOf(target.format)} hits={target.hits} terms={target.terms} onReady={onReady} />,
  }[kind];
  // Full-screen reader: one bar (file · page navigation · close) over the rendered original.
  return (
    <Dialog open={open} onClose={onClose} onAfterClose={onAfterClose} titleId="reader-title" className={cx('dialog--reader dialog--source', kind && `is-${kind}`)}>
      <header className="reader-head">
        <span className="reader-badge" aria-hidden="true">{badgeExtension(target?.fileName ?? '') || 'DOC'}</span>
        <div className="reader-title">
          <h2 id="reader-title" title={target?.fileName}>{target?.fileName ?? t('kb.sourceTitle')}</h2>
          {meta.length > 0 && <p className="reader-meta">{meta.map((part) => <span key={part}>{part}</span>)}</p>}
        </div>
        {hitNav.count > 1 && (
          <div className="reader-hits" role="group" aria-label={t('reader.hits')}>
            <span className="reader-hits-count">{t('reader.hitOf', { current: hitNav.index < 0 ? '–' : hitNav.index + 1, total: hitNav.count })}</span>
            <button className="icon-button icon-button--sm" type="button" onClick={hitNav.previous} aria-label={t('reader.prevHit')} title={t('reader.prevHit')}><Icon name="chevron" className="is-flipped" /></button>
            <button className="icon-button icon-button--sm" type="button" onClick={hitNav.next} aria-label={t('reader.nextHit')} title={t('reader.nextHit')}><Icon name="chevron" /></button>
          </div>
        )}
        <div className="reader-nav">{paged && pager.pages > 0 && <Pager pager={pager} slides={kind === 'slides'} />}</div>
        <button className="icon-button" type="button" onClick={onClose} aria-label={t('common.close')} title={t('reader.closeHint')}><Icon name="x" /></button>
      </header>
      <ScrollArea className="source-scroll" viewportClassName="source-body" viewportRef={scrollRef}>
        <div className="reader-stage">
          {loading && <div className="reader-loading" role="status" aria-label={t('reader.loading')}><span className="spinner" /></div>}
          {(current.status === 'error' || missingFile) && <p className="reader-status is-error">{t('reader.failed')}</p>}
          {preview && <div className={cx('reader-pane', revealed ? 'is-shown' : 'is-pending')}>{preview}</div>}
          {ready && target && kind === 'text' && current.outline && <div className={cx('reader-pane', revealed ? 'is-shown' : 'is-pending')}><TextPages outline={current.outline} target={target} onReady={onReady} /></div>}
        </div>
      </ScrollArea>
    </Dialog>
  );
});
