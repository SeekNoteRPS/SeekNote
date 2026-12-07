import { useEffect, useRef, useState } from 'react';
import { t } from '../../../i18n/index.js';
import { scrollToNode } from '../usePages.js';

// PDF preview: every page stacked and scrolled vertically. Pages render only when they come
// near the viewport (and are freed again far away), so long files stay light. The reader opens
// at the hit page; stored boxes of the matches are drawn on their pages. Pages carry data-page
// for the reader's page navigation.
let pdfjs = null;
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  pdfjs = lib;
  return lib;
}

function Page({ doc, number, ratio, width, boxes, onRendered }) {
  const holderRef = useRef(null);
  const canvasRef = useRef(null);
  // Rendered once when first near the viewport and kept: scrolling back or switching views never blanks a page.
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return undefined;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } }, { rootMargin: '150% 0px' });
    observer.observe(holder);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !width) return undefined;
    let cancelled = false;
    let task = null;
    (async () => {
      const page = await doc.getPage(number);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width / base.width) * (window.devicePixelRatio || 1) });
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      await task.promise.catch(() => { });
      if (!cancelled) onRendered?.();
    })().catch(() => { });
    return () => { cancelled = true; task?.cancel(); };
  }, [visible, width, doc, number]);
  return (
    <div ref={holderRef} className="reader-page" data-page={number} style={{ height: width * ratio }}>
      <canvas ref={canvasRef} style={{ width, height: width * ratio }} />
      {boxes.map(({ box, hit }, index) => (
        <span key={index} className="reader-box" data-hit={hit} style={{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${(box[2] - box[0]) * 100}%`, height: `${(box[3] - box[1]) * 100}%` }} />
      ))}
      <span className="reader-page-no">{number}</span>
    </div>
  );
}

export function PdfViewer({ bytes, hits, startPage = 1, jump, onReady }) {
  const shown = useRef({ jumped: false, drawn: false });
  const check = () => { if (shown.current.jumped && shown.current.drawn) onReady?.(); };
  const rootRef = useRef(null);
  const [doc, setDoc] = useState(null);
  const [ratios, setRatios] = useState([]);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let task = null;
    (async () => {
      const lib = await loadPdfjs();
      task = lib.getDocument({ data: bytes.slice(), isEvalSupported: false });
      const loaded = await task.promise;
      // Page proportions first, so the full scroll height is right before anything renders.
      const sizes = [];
      for (let n = 1; n <= loaded.numPages; n++) {
        const view = (await loaded.getPage(n)).getViewport({ scale: 1 });
        sizes.push(view.height / view.width);
      }
      if (cancelled) return;
      setRatios(sizes);
      setDoc(loaded);
    })().catch(() => { });
    return () => { cancelled = true; task?.destroy(); };
  }, [bytes]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    // A hidden pane measures 0: keep the last width so pages don't unmount while hidden.
    const measure = () => { if (root.clientWidth > 0) setWidth((old) => { const next = Math.min(root.clientWidth, 900); return Math.abs(next - old) > 1 ? next : old; }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  // Open at the opened match (again whenever another hit of this document is opened): its
  // first box sits a third down the window, or lower when that would scroll above its page's
  // top; without boxes, at the top of the hit page. Measured with the real layout positions,
  // after the page heights are in place.
  useEffect(() => {
    if (!doc || !width) return undefined;
    const frame = requestAnimationFrame(() => {
      const root = rootRef.current;
      const scroller = root?.closest('.source-body');
      const pageNode = root?.querySelector(`[data-page="${startPage}"]`);
      scrollToNode(scroller, pageNode);
      const box = pageNode?.querySelector('.reader-box[data-hit="0"]');
      if (scroller && box) scroller.scrollTop += Math.max(0, box.getBoundingClientRect().top - pageNode.getBoundingClientRect().top - scroller.clientHeight / 3);
      shown.current.jumped = true;
      check();
    });
    return () => cancelAnimationFrame(frame);
  }, [doc, width > 0, jump]); // eslint-disable-line react-hooks/exhaustive-deps
  // Boxes of each matched passage on a page, tagged with the passage index (one match each).
  const boxesOf = (number) => (hits ?? []).flatMap((hit, at) => (hit.source?.page === number ? (hit.source.boxes ?? (hit.source.bbox ? [hit.source.bbox] : [])).map((box) => ({ box, hit: at })) : []));
  return (
    <div ref={rootRef} className="pdf-view">
      {!doc && <p className="reader-status">{t('reader.loading')}</p>}
      {doc && width > 0 && ratios.map((ratio, index) => (
        <Page key={index} doc={doc} number={index + 1} ratio={ratio} width={width} boxes={boxesOf(index + 1)} onRendered={index + 1 === startPage ? () => { shown.current.drawn = true; check(); } : undefined} />
      ))}
    </div>
  );
}
