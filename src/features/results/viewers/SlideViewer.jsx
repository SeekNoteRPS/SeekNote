import { useEffect, useMemo, useRef } from 'react';
import { t } from '../../../i18n/index.js';
import { cx } from '../../../lib/format.js';

// Presentation preview: each slide at its real aspect ratio with its text boxes and pictures
// where the presentation places them (positions as fractions of the slide, fonts in points
// scaled with the slide width). The engine worker extracts this from the stored file
// (core/office.js extractPptxPreview); the page only lays it out. Matched slides are marked
// and the first is scrolled into view.
const FALLBACK = { title: [0.06, 0.05, 0.88, 0.16], body: [0.07, 0.25, 0.86, 0.68] };
const DEFAULT_PT = { title: 32, body: 18 };

// Picture bytes → object URLs, once per preview (previews are cached by the reader).
const urls = new WeakMap();
function pictureUrls(preview) {
  if (!urls.has(preview)) {
    urls.set(preview, preview.slides.map((slide) => slide.pictures.map((picture) => URL.createObjectURL(new Blob([picture.bytes], { type: picture.mime })))));
  }
  return urls.get(preview);
}
const place = ([x, y, w, h]) => ({ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });

function TextBox({ box, title, paragraphs, widthPt }) {
  const frame = box ?? FALLBACK[title ? 'title' : 'body'];
  // 1pt on the slide = (100 / widthPt) % of the slide width (container query unit).
  const size = (pt) => `${((pt ?? DEFAULT_PT[title ? 'title' : 'body']) / widthPt) * 100}cqw`;
  return (
    <div className={cx('slide-text', title && 'is-title')} style={place(frame)}>
      {paragraphs.map((paragraph, index) => (
        <p key={index} style={{ fontSize: size(paragraph.size), paddingLeft: paragraph.level ? `${paragraph.level * 1.4}em` : undefined }}>{paragraph.text}</p>
      ))}
    </div>
  );
}

export function SlideViewer({ sections: preview, hits, onReady }) {
  const rootRef = useRef(null);
  const slides = preview?.slides ?? [];
  const sources = useMemo(() => (preview ? pictureUrls(preview) : []), [preview]);
  const hitSlides = new Set((hits ?? []).map((h) => h.source?.slide).filter(Boolean));
  useEffect(() => {
    const frame = requestAnimationFrame(() => { rootRef.current?.querySelector('.slide.is-hit')?.scrollIntoView({ block: 'center' }); onReady?.(); });
    return () => cancelAnimationFrame(frame);
  }, [preview, hits]);
  if (!slides.length) return <p className="reader-status is-error">{t('reader.previewFailed')}</p>;
  const ratio = `${preview.width} / ${preview.height}`;
  return (
    <div ref={rootRef} className="slide-view">
      {slides.map((slide, index) => (
        <figure key={slide.number} className={cx('slide', hitSlides.has(slide.number) && 'is-hit')} data-page={slide.number}>
          <div className="slide-canvas" style={{ aspectRatio: ratio }}>
            {slide.pictures.map((picture, at) => <img key={`p${at}`} className="slide-picture" src={sources[index]?.[at]} alt={picture.alt} style={place(picture.box)} loading="lazy" decoding="async" />)}
            {slide.texts.map((box, at) => <TextBox key={`t${at}`} {...box} widthPt={preview.widthPt} />)}
          </div>
          <figcaption>{t('reader.slide', { number: slide.number })}</figcaption>
        </figure>
      ))}
    </div>
  );
}
