import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
// Pages docx-preview produces for a Word file, with the ones that have no visible content
// (no text, picture or table). Renders with the reader's own options (DocxViewer).
//   node ai-tests/docx-pages.mjs file.docx …
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173');
for (const file of process.argv.slice(2)) {
  const bytes = [...await readFile(file)];
  const out = await page.evaluate(async ({ bytes, options }) => {
    const { renderAsync } = await import('/node_modules/.vite/deps/docx-preview.js').catch(() => import('docx-preview'));
    const host = document.createElement('div');
    const style = document.createElement('div');
    document.body.append(style, host);
    await renderAsync(new Blob([new Uint8Array(bytes)]), host, style, options);
    const sections = [...host.querySelectorAll('section.docx')];
    const empty = sections.map((s, i) => [i + 1, (s.querySelector('article') ?? s).textContent.trim().length, s.querySelectorAll('img, svg, table').length]).filter(([, text, media]) => !text && !media).map(([n]) => n);
    const detail = sections.map((s) => ({ style: s.getAttribute('style'), kids: [...s.children].map((k) => k.tagName + ' h=' + Math.round(k.getBoundingClientRect().height) + ' n=' + k.children.length) }));
    host.remove(); style.remove();
    return { pages: sections.length, empty, detail };
  }, { bytes, options: { className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false, renderHeaders: true, renderFooters: true, renderFootnotes: true, useBase64URL: true, experimental: false } });
  console.log(file.split(/[\\/]/).at(-1), JSON.stringify(out, null, 1));
}
await browser.close();
